/**
 * dsh-wintoast
 *
 * DSH plugin: Windows native toast notifications when a task completes or the
 * user's action is needed (approval / blocked).
 *
 * ## Event model (from @deepseek-ai/dsh-session)
 *
 * - `turn/end` with `reason.kind === 'completed'` → task finished → success toast.
 * - `turn/end` with `reason.kind === 'error'`    → task failed → error toast
 *   (message carries the structured failure).
 * - `turn/end` with `reason.kind === 'blocked'`  → the loop is waiting on the
 *   user → "waiting for your input" toast.
 * - `approval/asked` (session/event)             → a tool call asked for user
 *   approval. When the bridge is ready AND the session policy is `ask`, the
 *   interactive path is taken over by the `approval/request` waterfall below
 *   (button toast + GUI), so this branch stays silent; otherwise (policy
 *   `never`, or powershell-only bridge) it fires a plain notice.
 *
 * ## Waterfall answering (toast + GUI, first answer wins)
 *
 * Two agent-scoped cordis waterfalls are intercepted with `{ global: true }`
 * (same mechanism the GUI answerers use, but on the host side). For each one
 * the plugin shows a toast with action buttons AND simultaneously delegates to
 * the GUI answerer via `next()`, so BOTH the native toast and the GUI dialog
 * are presented. Whichever the user answers first wins:
 *
 * - GUI answered first → the GUI answer is used and the toast is dismissed.
 * - Toast button clicked first → the toast answer is used; the GUI panel may
 *   briefly remain on screen until the user interacts again or the next
 *   interaction replaces it (there is no host-side channel to force-close the
 *   GUI panel once it is open).
 * - Toast timed out / dismissed → falls back to the GUI answerer.
 * - GUI unavailable (no answerer) → falls back to the toast, then fails
 *   closed (`'unavailable'` / empty answer) if both are gone.
 *
 * ## Toast backends, in order of preference
 *
 *   1. `win-native-toast` (vendored C# bridge) — **only when buttons are needed**
 *      (approval / ask_user_question). It is the only backend that can carry
 *      action buttons. On Windows 11 build 26100 its COM activator registration
 *      fails ("Failed to register notification activator") and every toast is
 *      dropped by the OS, so the plugin treats it as optional and falls through.
 *   2. `powershell.exe` WinRT script — the text-only workhorse. Verified to
 *      reach ToastNotificationManager.Show() on this box (notifier setting
 *      `Enabled`). The generated script MUST be written with a UTF-8 BOM:
 *      Windows PowerShell 5.1 reads .ps1 as ANSI without one and every Chinese
 *      title turns into a parser error.
 *   3. `snoretoast-x64.exe` (vendored, MIT) — secondary text-only backend; it
 *      self-registers under its own AUMID instead of a path-derived one.
 *   4. No-op with a log line (non-Windows, or every backend failed).
 *
 * Throttling: repeated "completed" toasts for the same session within
 * `throttleMs` are skipped (multi-turn / goal-round runs would otherwise
 * spam). Failure / blocked / approval toasts are never throttled.
 */

import { spawn } from 'node:child_process'
import { writeFile, unlink, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

/**
 * A writable temp directory. `os.tmpdir()` follows TEMP/TMP, and under a
 * sanitized environment (some runtimes strip them) it degenerates into the
 * relative path "undefined\\temp" — which then fails on write. Fall back to the
 * per-user temp dir and finally to the current directory.
 */
function resolveTempDir() {
  const candidates = [tmpdir(), process.env.TEMP, process.env.TMP]
  for (const c of candidates) {
    if (typeof c !== 'string' || !c || /^(undefined|null)\\?/i.test(c)) continue
    const abs = resolve(c)
    if (!/^(undefined|null)/i.test(abs)) return abs
  }
  return process.cwd()
}

export const name = 'dsh-wintoast'
export const inject = []

// ---------------------------------------------------------------------------
// Windows toast backend (win-native-toast bridge)
// ---------------------------------------------------------------------------

let ToastImpl = null
let bridgeReady = false
let bridgeWarned = false

/**
 * Windows 11 build 26100 rejects win-native-toast's COM activator registration
 * ("Failed to register notification activator"), and the OS then drops the
 * toast without any error surfacing on our side. Once we have seen that, stop
 * asking the bridge for anything for a while — every attempt costs a child
 * process and a couple of seconds for nothing.
 */
const BRIDGE_BLACKLIST_MS = 10 * 60_000
/** How long to wait for the bridge's verdict before trusting `show()`. */
const FAILED_EVENT_GRACE_MS = 1500
let bridgeDisabledUntil = 0

/** True when the bridge may be used right now. */
function bridgeUsable() {
  return Date.now() >= bridgeDisabledUntil
}

/**
 * Lazily import the vendored win-native-toast ESM singleton.
 * Returns null when the platform is not Windows or the bridge binary is absent.
 */
async function getToast() {
  if (process.platform !== 'win32') return null
  if (ToastImpl) return ToastImpl
  try {
    const mod = await import('../vendor/win-native-toast/dist/index.js')
    const instance = mod.default ?? mod.toast
    if (!instance || typeof instance.show !== 'function') throw new Error('no show() on import')
    ToastImpl = instance
    bridgeReady = true
  } catch (error) {
    if (!bridgeWarned) {
      bridgeWarned = true
      console.warn(`[dsh-wintoast] win-native-toast unavailable (${error?.message ?? error}); will fall back to powershell.exe`)
    }
    return null
  }
  return ToastImpl
}

/**
 * Show a toast via the win-native-toast bridge.
 * @param {string} title
 * @param {string} message
 * @param {object} [opts] group/duration/silent/buttons
 * @returns {Promise<{ok: boolean, id?: string, dismiss?: () => void}>}
 */
async function showBridgeToast(title, message, opts = {}) {
  if (!bridgeUsable()) return { ok: false }
  const toast = await getToast()
  if (!toast) return { ok: false }
  try {
    const payload = {
      title,
      message,
      group: opts.group ?? 'dsh-wintoast',
      duration: opts.duration ?? 'short',
      ...(opts.silent ? { silent: true } : {}),
      ...(Array.isArray(opts.buttons) && opts.buttons.length > 0 ? { buttons: opts.buttons.slice(0, 5) } : {}),
    }
    // `show()` only queues the command: the bridge answers asynchronously with
    // { event: 'failed' } when Windows refuses the toast (activator
    // registration). Race the verdict against `show()` so a refused toast is
    // reported as a failure instead of a silent no-op. The bridge emits one
    // `failed` per refused toast and toasts are rare here, so any `failed`
    // arriving inside the grace window is treated as this toast's verdict.
    const verdict = new Promise((resolve) => {
      let done = false
      const settle = (v) => { if (!done) { done = true; resolve(v) } }
      const onEvent = (e) => {
        if (e?.event !== 'failed') return
        bridgeDisabledUntil = Date.now() + BRIDGE_BLACKLIST_MS
        console.warn(
          `[dsh-wintoast] bridge refused the toast (${e.error}); disabling the bridge for ` +
          `${BRIDGE_BLACKLIST_MS / 60000} min and falling back`,
        )
        settle({ failed: e.error ?? 'unknown' })
      }
      toast.on('failed', onEvent)
      const timer = setTimeout(() => {
        toast.off?.('failed', onEvent)
        settle(null)
      }, FAILED_EVENT_GRACE_MS)
      if (typeof timer.unref === 'function') timer.unref()
    })
    const id = await toast.show(payload)
    const outcome = await verdict
    if (outcome?.failed || !id) return { ok: false }

    return {
      ok: true,
      id,
      dismiss: () => { try { toast.dismiss?.(id) } catch { /* ignore */ } },
    }
  } catch (error) {
    console.warn(`[dsh-wintoast] bridge toast failed (${error?.message ?? error}); falling back`)
    return { ok: false }
  }
}

// ---------------------------------------------------------------------------
// Windows toast backend (snoretoast — reliable text-only delivery)
// ---------------------------------------------------------------------------

const SNORETOAST_X64 = join(HERE, '..', 'vendor', 'snoretoast', 'snoretoast-x64.exe')
let snoreWarned = false

/**
 * Show a text-only toast through the vendored snoretoast binary.
 *
 * This is the workhorse backend: unlike the win-native-toast bridge it does not
 * need a COM activator, so it is not affected by the "Failed to register
 * notification activator" failure that kills the bridge on Windows 11 26100.
 *
 * @returns {Promise<boolean>} true when the binary ran and exited 0.
 */
async function showSnoreToast(title, message, opts = {}) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return false
  try {
    await access(SNORETOAST_X64)
  } catch {
    if (!snoreWarned) {
      snoreWarned = true
      console.warn(`[dsh-wintoast] snoretoast binary missing at ${SNORETOAST_X64}`)
    }
    return false
  }
  const args = ['-t', String(title), '-m', String(message)]
  if (opts.silent) args.push('-s')
  return new Promise((resolve) => {
    const child = spawn(SNORETOAST_X64, args, { windowsHide: true, stdio: 'ignore' })
    child.on('error', () => resolve(false))
    // snoretoast reports 0xFFFFFFFF even on the happy path, so its exit code
    // says nothing useful; treat "the binary ran" as success.
    child.on('close', () => resolve(true))
  })
}

// ---------------------------------------------------------------------------
// Windows toast backend (powershell.exe WinRT fallback)
// ---------------------------------------------------------------------------

/** Escape a value for safe embedding inside a PowerShell single-quoted string. */
function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

let fallbackWarned = false

/**
 * Show a toast by generating a temporary PowerShell script and running it with
 * Windows PowerShell 5.1 (the only shell with working WinRT type projection).
 * @returns {Promise<boolean>} true when the script ran and exited 0.
 */
async function showPowerShellToast(title, message, opts = {}) {
  if (process.platform !== 'win32') return false
  const script = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$title = ${psQuote(title)}
$body  = ${psQuote(message)}
$xml = '<toast><visual><binding template="ToastGeneric">' +
  '<text>' + [System.Security.SecurityElement]::Escape($title) + '</text>' +
  '<text>' + [System.Security.SecurityElement]::Escape($body) + '</text>' +
  '</binding></visual></toast>'
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xml)
$toast = New-Object Windows.UI.Notifications.ToastNotification -ArgumentList $doc
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
`
  const tmpFile = join(resolveTempDir(), `dsh-wintoast-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`)
  try {
    // Windows PowerShell 5.1 reads .ps1 as ANSI unless the file carries a
    // UTF-8 BOM; without it every non-ASCII title/message (all of ours are
    // Chinese) is mojibake and the script dies with a parser error.
    await writeFile(tmpFile, '\uFEFF' + script, 'utf8')
    const code = await new Promise((resolve) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpFile], {
        windowsHide: true,
        stdio: 'ignore',
      })
      child.on('error', () => resolve(-1))
      child.on('close', (c) => resolve(c ?? -1))
    })
    return code === 0
  } catch (error) {
    if (!fallbackWarned) {
      fallbackWarned = true
      console.warn(`[dsh-wintoast] powershell toast failed (${error?.message ?? error})`)
    }
    return false
  } finally {
    unlink(tmpFile).catch(() => {})
  }
}

// ---------------------------------------------------------------------------
// Orchestration + throttling
// ---------------------------------------------------------------------------

const lastCompleted = new Map() // sessionId -> timestamp (ms)

/**
 * Fire one toast through both backends; log when nothing worked.
 * @returns {Promise<{ok: boolean, id?: string, dismiss?: () => void}>}
 */
async function notify(title, message, opts = {}) {
  if (process.platform !== 'win32') {
    console.info(`[dsh-wintoast] (non-Windows, skipped) ${title}: ${message}`)
    return { ok: false }
  }

  const wantsButtons = Array.isArray(opts.buttons) && opts.buttons.length > 0

  // Only the bridge can render action buttons, so it is used exclusively for
  // that. A plain notice never needs it — and the bridge is exactly the backend
  // Windows 11 26100 refuses, so keeping it off the common path avoids paying
  // a child process plus a 1.5s verdict wait for every notification.
  if (wantsButtons && bridgeUsable()) {
    const res = await showBridgeToast(title, message, opts)
    // An interactive toast is only useful if the bridge really showed it;
    // otherwise the caller must fall through to the GUI answerer.
    if (res.ok) return res
    // Buttons were wanted but the bridge could not deliver them: still say
    // something (text-only), then report failure so the GUI answerer takes over.
    await showPowerShellToast(title, message, opts)
    return { ok: false }
  }

  // Plain notice: WinRT straight from PowerShell 5.1 is the one path verified to
  // reach ToastNotificationManager.Show() on this machine, so it leads.
  if (await showPowerShellToast(title, message, opts)) return { ok: true, textOnly: true }
  if (await showSnoreToast(title, message, opts)) return { ok: true, textOnly: true }
  return { ok: false }
}

/**
 * Resolve the latest session title from its log (session/title events), or the
 * first user message, or fall back to the session id.
 */
function sessionLabel(session) {
  try {
    if (session && typeof session.snapshotEvents === 'function') {
      const events = session.snapshotEvents()
      if (Array.isArray(events)) {
        const titles = events.filter((e) => e.type === 'session/title' && e.data && typeof e.data.title === 'string')
        const last = titles[titles.length - 1]
        if (last) return last.data.title
        const user = events.find((e) => e.type === 'user/message')
        const text = user?.data?.content ?? user?.data?.message
        if (typeof text === 'string') {
          const oneLine = text.replace(/\s+/g, ' ').trim()
          return oneLine.length > 40 ? `${oneLine.slice(0, 40)}…` : oneLine
        }
      }
    }
  } catch { /* keep fallback */ }
  return session?.id ? `会话 ${session.id.slice(0, 8)}` : undefined
}

/**
 * The session's effective approval policy: the last `approval/policy` event in
 * its log, defaulting to `'ask'` (the DSH default).
 */
function sessionApprovalPolicy(session) {
  try {
    if (session && typeof session.snapshotEvents === 'function') {
      const events = session.snapshotEvents()
      if (Array.isArray(events)) {
        for (let i = events.length - 1; i >= 0; i -= 1) {
          const e = events[i]
          if (e?.type === 'approval/policy' && typeof e.data?.policy === 'string') return e.data.policy
        }
      }
    }
  } catch { /* keep default */ }
  return 'ask'
}

/**
 * Race a toast-button promise against a GUI-answerer promise. A GUI result is
 * only accepted as the winner when it is a real answer (`valid`); a GUI
 * "unavailable / null" fallback (no answerer) means the GUI did not answer, so
 * we keep waiting on the toast.
 *
 * Resolution contract:
 * - `{ source: 'toast', value }` — a toast button was clicked.
 * - `{ source: 'timeout' }`      — the toast was dismissed / timed out.
 * - `{ source: 'gui', value }`   — the GUI answerer produced a valid answer.
 * - `{ source: 'gui-wait', promise }` — toast timed out; the GUI is still
 *   waiting on the user, await `promise` for the final GUI answer.
 *
 * @param {Promise<{source: 'toast', value?: unknown}|{source: 'timeout'}>} toastDone
 * @param {Promise<unknown>} guiPromise
 * @param {(answer: unknown) => boolean} isGuiValid
 * @returns {Promise<{source: string, value?: unknown, promise?: Promise<unknown>}>}
 */
async function raceToastGui(toastDone, guiPromise, isGuiValid) {
  const guiTagged = guiPromise.then((answer) => ({ __gui: true, answer }))
  const first = await Promise.race([toastDone, guiTagged])
  if (first.__gui) {
    if (isGuiValid(first.answer)) return { source: 'gui', value: first.answer }
    // GUI present but did not answer (no answerer) → keep waiting on the toast.
    const second = await toastDone
    return second.source === 'toast'
      ? { source: 'toast', value: second.value }
      : { source: 'timeout' }
  }
  // first is a toastDone event: button click or timeout.
  if (first.source === 'toast') return { source: 'toast', value: first.value }
  // Toast timed out while the GUI answerer is still waiting → defer to the GUI.
  return { source: 'gui-wait', promise: guiPromise }
}

export function apply(ctx) {
  if (process.platform !== 'win32') {
    console.info('[dsh-wintoast] disabled: requires Windows (win-native-toast only supports win32)')
    return
  }

  // Warm up the bridge so `bridgeReady` is set before the first approval ask.
  void getToast()

  ctx.on('session/event', async (session, event) => {
    if (!event || typeof event.type !== 'string') return

    // turn/end carries only {turn, reason}; the session is the callback arg.
    if (event.type === 'turn/end') {
      const reason = event.data?.reason
      const kind = reason?.kind
      if (!kind) return
      const label = sessionLabel(session)

      switch (kind) {
        case 'completed': {
          const now = Date.now()
          const key = session?.id ?? '?'
          const last = lastCompleted.get(key) ?? 0
          if (now - last < 60_000) return // throttle repeated completions
          lastCompleted.set(key, now)
          await notify(
            '任务完成',
            label ? `${label} —— DSH 任务已完成` : 'DSH 任务已完成',
            { group: 'dsh-wintoast', duration: 'short' },
          )
          break
        }
        case 'error': {
          const err = reason?.error
          const detail = err && typeof err === 'object'
            ? (err.message || err.code || '')
            : String(err ?? '')
          await notify(
            '任务出错',
            label
              ? `${label} —— ${detail || '任务执行失败'}`
              : (detail || '任务执行失败'),
            { group: 'dsh-wintoast', duration: 'long' },
          )
          break
        }
        case 'blocked': {
          await notify(
            '需要你的输入',
            label ? `${label} —— DSH 正在等你指示` : 'DSH 正在等你指示',
            { group: 'dsh-wintoast', duration: 'long' },
          )
          break
        }
        default:
          break
      }
      return
    }

    // approval/asked is a log-only audit event. Under `ask` + ready bridge the
    // interactive answer is handled by the approval/request waterfall (button
    // toast + GUI) so this branch stays silent; under `never` or a text-only
    // bridge it fires a plain notice (the user still deserves to know their
    // approval was needed/rejected).
    if (event.type === 'approval/asked') {
      const policy = sessionApprovalPolicy(session)
      if (bridgeReady && policy === 'ask') return
      const data = event.data || {}
      const toolName = typeof data.toolName === 'string' && data.toolName ? data.toolName : '工具'
      const reason = typeof data.reason === 'string' && data.reason ? data.reason : '需要你的授权'
      const label = sessionLabel(session)
      void notify(
        '需要你的授权',
        label ? `${label} —— ${toolName}:${reason}` : `${toolName} —— ${reason}`,
        { group: 'dsh-wintoast', duration: 'long' },
      )
    }
  })

  // -------------------------------------------------------------------------
  // ask_user_question → user-questions/request waterfall (agent-scoped).
  //
  // Toast (option buttons) AND the GUI question dialog are presented together;
  // whichever the user answers first wins (see raceToastGui).
  // -------------------------------------------------------------------------
  const pendingQuestionToasts = new Map() // toastId -> { settle(value), delegate() }
  const QUESTION_WAIT_MS = 15_000

  ctx.on('user-questions/request', async (request, next) => {
    const questions = request?.questions ?? []

    // A toast only carries up to 5 buttons, enough for ONE question's options.
    // When the request contains multiple questions, a single button click
    // cannot be meaningfully mapped to every question, so delegate the whole
    // ask to the GUI answerer (which presents and answers each question in
    // turn). Reaching here with >1 questions would otherwise repeat the first
    // question's answer for all of them.
    if (questions.length > 1) return next()

    const first = questions[0]
    const text = first?.question || 'DSH 正在向你提问'
    const options = first?.options ?? []
    const buttons = options.slice(0, 5).map((option) => ({
      id: `opt-${option.label}`,
      text: option.label,
    }))

    // Questions with multi_select are answered per-question in the GUI too
    // (a toast button click is inherently single-choice).
    if (first?.multiSelect) return next()

    const res = await notify('需要你的回答', text, {
      group: 'dsh-wintoast',
      duration: 'long',
      buttons,
    })
    // No interactive toast (no bridge, no buttons) → pure GUI.
    if (!res.ok || !res.id || buttons.length === 0) return next()

    let toastResolve
    const toastDone = new Promise((resolve) => { toastResolve = resolve })
    const settleToast = (value) => toastResolve({ source: 'toast', value })
    const delegateToast = () => toastResolve({ source: 'timeout' })

    const pending = {
      settle: settleToast,
      delegate: delegateToast,
    }
    pendingQuestionToasts.set(res.id, pending)

    const timer = setTimeout(() => {
      pendingQuestionToasts.delete(res.id)
      delegateToast()
    }, QUESTION_WAIT_MS)

    try {
      // Start the GUI answerer alongside the toast.
      const guiPromise = Promise.resolve().then(() => next()).catch(() => null)
      const winner = await raceToastGui(toastDone, guiPromise, (answer) => answer !== null && answer !== undefined)
      if (winner.source === 'gui') {
        // GUI answered first — drop the toast.
        res.dismiss?.()
        return winner.value
      }
      if (winner.source === 'gui-wait') {
        // Toast timed out — the GUI is still waiting on the user.
        return await winner.promise
      }
      if (winner.source === 'timeout') {
        // Neither answered — fail closed with an empty answer.
        return { answers: questions.map((q) => ({ id: q.id, selected: [] })) }
      }
      // Toast button clicked — answer immediately.
      return {
        answers: questions.map((q) => ({ id: q.id, selected: [String(winner.value)] })),
      }
    } finally {
      clearTimeout(timer)
      pendingQuestionToasts.delete(res.id)
    }
  }, { global: true })

  // -------------------------------------------------------------------------
  // approval/request → approval waterfall (agent-scoped).
  //
  // Toast (允许 / 拒绝 buttons) AND the GUI approval panel are presented
  // together; whichever the user answers first wins.
  // -------------------------------------------------------------------------
  const pendingApprovalToasts = new Map() // toastId -> { settle(value), delegate() }
  const APPROVAL_WAIT_MS = 30_000

  ctx.on('approval/request', async (request, next) => {
    const toolName = typeof request?.toolName === 'string' && request.toolName ? request.toolName : '工具'
    const reason = typeof request?.reason === 'string' && request.reason ? request.reason : '此操作需要你的授权'

    const res = await notify('需要你的授权', `${toolName} —— ${reason}`, {
      group: 'dsh-wintoast',
      duration: 'long',
      buttons: [
        { id: 'approve', text: '允许' },
        { id: 'reject', text: '拒绝' },
      ],
    })
    // No interactive toast → pure GUI answerer.
    if (!res.ok || !res.id) return next()

    let toastResolve
    const toastDone = new Promise((resolve) => { toastResolve = resolve })
    const settleToast = (value) => toastResolve({ source: 'toast', value })
    const delegateToast = () => toastResolve({ source: 'timeout' })

    const pending = {
      settle: settleToast,
      delegate: delegateToast,
    }
    pendingApprovalToasts.set(res.id, pending)

    const timer = setTimeout(() => {
      pendingApprovalToasts.delete(res.id)
      delegateToast()
    }, APPROVAL_WAIT_MS)

    try {
      // Start the GUI answerer alongside the toast.
      const guiPromise = Promise.resolve().then(() => next()).catch(() => 'unavailable')
      const winner = await raceToastGui(
        toastDone,
        guiPromise,
        (answer) => answer === 'allowed-once' || answer === 'rejected' || answer === 'cancelled',
      )
      if (winner.source === 'gui') {
        res.dismiss?.()
        return winner.value
      }
      if (winner.source === 'gui-wait') {
        return await winner.promise
      }
      if (winner.source === 'timeout') {
        return 'unavailable' // fail closed
      }
      return winner.value // 'allowed-once' | 'rejected'
    } finally {
      clearTimeout(timer)
      pendingApprovalToasts.delete(res.id)
    }
  }, { global: true })

  // -------------------------------------------------------------------------
  // Route toast button clicks / dismissals to the pending waterfalls.
  // -------------------------------------------------------------------------
  const bindAction = async () => {
    const toast = await getToast()
    if (!toast || typeof toast.on !== 'function') return
    toast.on('action', (e) => {
      const q = pendingQuestionToasts.get(e.id)
      if (q) {
        pendingQuestionToasts.delete(e.id)
        const label = typeof e.action === 'string' && e.action.startsWith('opt-')
          ? e.action.slice(4)
          : String(e.action ?? '')
        if (label) q.settle(label)
        return
      }
      const a = pendingApprovalToasts.get(e.id)
      if (a) {
        pendingApprovalToasts.delete(e.id)
        a.settle(e.action === 'approve' ? 'allowed-once' : 'rejected')
      }
    })
    // A dismissed toast (swiped away / timed out by the OS) means the user is
    // not answering here — fall back to the GUI answerer right away instead of
    // waiting out the full hold window.
    toast.on('dismissed', (e) => {
      const q = pendingQuestionToasts.get(e.id)
      if (q) {
        pendingQuestionToasts.delete(e.id)
        q.delegate()
      }
      const a = pendingApprovalToasts.get(e.id)
      if (a) {
        pendingApprovalToasts.delete(e.id)
        a.delegate()
      }
    })
  }
  void bindAction()
}
