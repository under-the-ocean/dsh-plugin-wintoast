# dsh-wintoast

DSH 插件:在**任务完成**和**需要你操作**时,弹出 **Windows 原生 Toast 通知**,并支持**直接在 toast 上完成提问/授权**。

> 任务完成 → 成功通知;任务出错 → 错误通知;等你指示(blocked)→ 需要输入通知;工具请求授权(approval)→ 带「允许/拒绝」按钮的通知;模型提问(ask_user_question)→ 带选项按钮的通知。

## 特性

- **纯原生 Toast**:优先走 `win-native-toast`(内置 C# 桥接进程,直连 Windows 通知中心);桥接不可用时自动降级到 `powershell.exe` WinRT 原生脚本。两种都是 Windows 10/11 原生通知,非模拟。
- **任务完成通知**:监听 `turn/end` 的 `completed` 原因,通知带会话标题(取自 `session/title` 或首条用户消息)。
- **出错通知**:`turn/end` 的 `error` 原因,附错误摘要。
- **需要操作通知**:
  - `blocked`(循环等你指示);
  - `approval/asked`(某工具调用需要你授权,附工具名与原因)。
- **提问直接回传(瀑布)**:监听 agent-scoped 瀑布 `user-questions/request`,把问题选项变成 toast 按钮(最多 5 个),**点按钮即回答**;同时 **GUI 提问弹窗照常显示**,两边任选其一,先到先得。**单问题/单选才走 toast 按钮**:一次请求含**多个问题**或问题是**多选(multiSelect)** 时,toast 无法表达,整体交给 GUI 逐题作答(避免把第一个问题的答案错误地复用到所有问题)。
- **授权直接回传(瀑布)**:监听 agent-scoped 瀑布 `approval/request`,弹「允许 / 拒绝」按钮 toast,**点按钮即完成授权决策**(返回 `allowed-once` / `rejected`);同时 **GUI 授权面板照常显示**,两边任选其一,先到先得。
- **GUI 保留**:toast 与 GUI 并行呈现——GUI 先答则用 GUI 答案并收起 toast;toast 先答则用 toast 答案(GUI 面板可能短暂残留,下次交互即被顶替);toast 超时/被划掉则回落 GUI;GUI 不可用时回落 toast,两者皆无则 fail closed。
- **授权通知按策略区分**:approval policy 为 `ask` 且桥接可用时,授权走按钮 toast + GUI(不再弹纯通知,避免一 ask 双 toast);policy 为 `never` 或桥接不可用时仍弹纯通知提醒。
- **防骚扰**:同一会话 60 秒内重复的"完成"通知自动跳过(多轮任务/Goal 连续轮次不刷屏);失败、授权、阻塞类通知不节流。
- **跨平台安全**:非 Windows 平台自动禁用,只记日志,不报错。

## 安装

从 npm 安装(装进需要的 profile):

```bash
dsh plugin --profile web add dsh-wintoast
```

本地源码安装:

```bash
dsh plugin --profile web add link:<本地路径>/DSH-plugin-wintoast
```

装完**重启 DSH** 生效。卸载:

```bash
dsh plugin --profile web remove dsh-wintoast
```

> 依赖说明:插件内 `vendor/win-native-toast` 是 `win-native-toast@1.0.5`(MIT)的 vendored 拷贝,含其自带的 `bin/win-native-toast.exe`(93MB 自包含 .NET 桥接,无 postinstall 脚本,不会触发 pnpm `ERR_PNPM_IGNORED_BUILDS`)。

## 工作原理

```
DSH session 事件 (turn/end, approval/asked)
        │
        ▼
dsh-wintoast (cordis 插件, lib/index.js)
        │  按事件类型组通知文案 + 会话标题
        ▼
win-native-toast 桥接 (vendor/win-native-toast/bin/win-native-toast.exe)
        │  spawn, JSON IPC
        ▼
Windows 通知中心 (ToastGeneric 原生通知)
```

## 通知内容

| 场景 | 事件 | 标题 | 正文 | 交互 |
|---|---|---|---|---|
| 任务完成 | `turn/end` `reason.kind=completed` | 任务完成 | `<会话标题> —— DSH 任务已完成` | — |
| 任务出错 | `turn/end` `reason.kind=error` | 任务出错 | `<会话标题> —— <错误摘要>` | — |
| 等你指示 | `turn/end` `reason.kind=blocked` | 需要你的输入 | `<会话标题> —— DSH 正在等你指示` | — |
| 需要授权 | `approval/request` 瀑布 | 需要你的授权 | `<工具名> —— <原因>` | 允许 / 拒绝 按钮,点击即回传 |
| 模型提问 | `user-questions/request` 瀑布 | 需要你的回答 | `<问题文本>` | 选项按钮(≤5),点击即回传 |

> 注意:授权与提问的交互按钮走 **win-native-toast 桥接**;若桥接不可用(降级到 powershell 文本通知),则无按钮,授权/提问回落到 DSH 的 GUI 弹窗处理。

## 配置

暂无运行时配置(默认全开)。节流窗口写死为 60 秒;如需可配置化,改 `lib/index.js` 里 `lastCompleted` 判断处的 `60_000`。

## 文件结构

```
DSH-plugin-wintoast/
├── package.json          # 插件包声明 (dsh.bundle.patch → cordis.patch.yml)
├── cordis.patch.yml      # 挂载声明(insert 插件条目)
├── lib/index.js          # 事件监听 → toast 核心
└── vendor/win-native-toast/   # vendored win-native-toast@1.0.5 (MIT)
    ├── dist/             # ESM/CJS/类型
    └── bin/win-native-toast.exe  # 自包含 .NET 桥接
```

## 环境要求

- Windows 10 / 11
- DSH(web profile,cordis 插件)
- 无需 .NET 运行时(桥接 exe 自包含)
- 非 Windows:自动禁用

## 许可证

MIT。vendored `win-native-toast` © Bour Bilal, MIT。
