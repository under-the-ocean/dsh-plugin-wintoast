/**
 * win-native-toast
 * Production-grade Windows toast notifications for Node.js
 *
 * @packageDocumentation
 */
import { Toast } from './toast.js';
declare const toast: Toast;
export default toast;
export { toast };
export { Toast } from './toast.js';
export type { ToastInitOptions } from './toast.js';
export { ProgressAPI } from './progress.js';
export { Bridge, getBridge, resetBridge } from './bridge.js';
export type { BridgeOptions } from './bridge.js';
export type { ToastOptions, ToastUpdateOptions, ToastButton, ToastInput, ToastDuration, ButtonStyle, InputType, SelectionOption, ProgressOptions, ProgressStartOptions, ProgressCompleteOptions, ProgressState, ChannelOptions, ScheduleOptions, ActionEventPayload, ClickEventPayload, DismissedEventPayload, FailedEventPayload, DismissReason, BaseEventPayload, ToastEvents, IPCCommand, IPCMessage, IPCEvent, IPCEventType, IPCShowMessage, IPCUpdateMessage, IPCDismissMessage, IPCProgressMessage, IPCActionEvent, IPCClickEvent, IPCDismissedEvent, IPCFailedEvent, IPCReadyEvent, IPCErrorEvent, ToastMiddleware, } from './types.js';
export { PROTOCOL_VERSION } from './types.js';
export { generateId, applyDefaults, resolveImagePath, resolveImagePaths, clampProgress, validateOptions, isWindows, } from './utils.js';
//# sourceMappingURL=index.d.ts.map