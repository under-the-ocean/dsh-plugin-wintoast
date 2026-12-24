import type { Bridge } from './bridge.js';
import type { ProgressStartOptions, ProgressCompleteOptions, ProgressState } from './types.js';
/**
 * Progress API for managing progress notifications
 */
export declare class ProgressAPI {
    private bridge;
    private states;
    constructor(bridge: Bridge);
    /**
     * Start a new progress notification.
     *
     * By default, clicking Pause/Resume/Cancel buttons is handled automatically.
     * Set autoHandlePauseResume: false to handle them yourself via the 'action' event.
     *
     * @example
     * const id = toast.progress.start({
     *   title: 'Downloading Update',
     *   message: 'Connecting...',
     *   pausedMessage: 'Download paused',
     *   appId: 'dz.gpro.delivery',
     * });
     */
    start(id: string, options: ProgressStartOptions): string;
    start(options: ProgressStartOptions): string;
    /**
     * Update progress value and/or status text
     */
    update(id: string, value: number): void;
    update(id: string, update: {
        value?: number;
        status?: string;
        valueStringOverride?: string;
    }): void;
    /**
     * Pause a progress notification.
     * Re-shows it with pausedMessage and paused buttons (Resume + Cancel).
     */
    pause(id: string): void;
    /**
     * Resume a paused progress notification.
     * Re-shows it with original message and active buttons (Pause + Cancel).
     */
    resume(id: string): void;
    /**
     * Mark progress as complete
     */
    complete(id: string, options?: ProgressCompleteOptions): void;
    /**
     * Cancel a progress notification
     */
    cancel(id: string): void;
    /**
     * Re-open a progress notification that was dismissed (by user swipe, timeout,
     * or programmatically). Restores the toast in its exact previous state —
     * paused or active — with the correct buttons and progress value.
     *
     * This is the correct method to call from a `dialog-result` resume action,
     * because the toast was swiped away (status stays 'active'), not paused via
     * pause() which is the only thing that sets status to 'paused'.
     */
    reOpen(id: string): number;
    getStatus(id: string): ProgressState['status'];
    has(id: string): boolean;
    getActiveIds(): string[];
    /**
     * Called automatically by Toast when any action button is clicked.
     * Handles pause/resume/cancel automatically unless autoHandlePauseResume is false.
     */
    handleAction(id: string, action: string): boolean;
    /**
     * Called automatically by Toast when a notification is dismissed.
     * Does NOT delete the state — user might still call update/resume/complete.
     */
    handleDismissed(id: string): void;
    clear(): void;
    private getState;
}
//# sourceMappingURL=progress.d.ts.map