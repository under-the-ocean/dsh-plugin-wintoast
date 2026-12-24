import { EventEmitter } from 'events';
import { BridgeOptions } from './bridge.js';
import { ProgressAPI } from './progress.js';
import type { ToastOptions, ToastUpdateOptions, ChannelOptions, ScheduleOptions, ToastMiddleware, ActionEventPayload, ClickEventPayload, DismissedEventPayload, FailedEventPayload, DialogResultEventPayload } from './types.js';
/**
 * Toast initialization options
 */
export interface ToastInitOptions extends BridgeOptions {
    /** Application User Model ID (required for action callbacks) */
    appId?: string;
    /** Base path for resolving relative image paths */
    basePath?: string;
}
/**
 * Main Toast notification manager
 */
export declare class Toast extends EventEmitter {
    private bridge;
    private _progress;
    private middlewares;
    private channels;
    private defaultAppId?;
    private basePath?;
    private initialized;
    constructor(options?: ToastInitOptions);
    /**
     * Progress notification API
     */
    get progress(): ProgressAPI;
    /**
     * Initialize the toast system
     * Call this before showing notifications for guaranteed readiness
     */
    init(): Promise<void>;
    /**
     * Show a toast notification
     * @param options Toast options
     * @returns The notification ID
     */
    show(options: ToastOptions): Promise<string>;
    /**
     * Update an existing toast notification
     * @param id Notification ID
     * @param options Update options
     */
    update(id: string, options: ToastUpdateOptions): Promise<void>;
    /**
     * Dismiss a toast notification
     * @param id Notification ID
     */
    dismiss(id: string): Promise<void>;
    /**
     * Dismiss all toast notifications
     */
    dismissAll(): Promise<void>;
    /**
     * Dismiss all toasts in a group
     * @param group Group identifier
     */
    dismissGroup(group: string): Promise<void>;
    /**
     * Create a notification channel
     * @param options Channel configuration
     */
    createChannel(options: ChannelOptions): Promise<void>;
    /**
     * Schedule a notification for later
     * @param options Schedule options including the `at` timestamp
     * @returns The notification ID
     */
    schedule(options: ScheduleOptions): Promise<string>;
    /**
     * Cancel a scheduled notification
     * @param id Notification ID
     */
    cancelSchedule(id: string): Promise<void>;
    /**
     * Add a middleware function
     * @param fn Middleware function
     */
    use(fn: ToastMiddleware): void;
    /**
     * Create a toast instance bound to a specific appId
     * @param appId Application User Model ID
     */
    withApp(appId: string): BoundToast;
    /**
     * Enable debug mode
     * @param enabled Whether to enable debug logging
     */
    debug(enabled: boolean): void;
    /**
     * Shut down the toast system
     */
    shutdown(): void;
    /**
     * Check if toast system is ready
     */
    get isReady(): boolean;
    /**
     * Ensure bridge is ready
     */
    private ensureReady;
    /**
     * Set up event forwarding from bridge
     */
    private setupEventForwarding;
}
/**
 * Toast instance bound to a specific appId
 */
declare class BoundToast {
    private toast;
    private appId;
    constructor(toast: Toast, appId: string);
    show(options: ToastOptions): Promise<string>;
    update(id: string, options: ToastUpdateOptions): Promise<void>;
    dismiss(id: string): Promise<void>;
    get progress(): ProgressAPI;
}
export type { ActionEventPayload, ClickEventPayload, DismissedEventPayload, FailedEventPayload, DialogResultEventPayload, };
//# sourceMappingURL=toast.d.ts.map