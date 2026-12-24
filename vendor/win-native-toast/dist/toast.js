import { EventEmitter } from 'events';
import { getBridge } from './bridge.js';
import { ProgressAPI } from './progress.js';
import { applyDefaults, resolveImagePaths, validateOptions, serializeDate, } from './utils.js';
/**
 * Main Toast notification manager
 */
export class Toast extends EventEmitter {
    constructor(options = {}) {
        super();
        this.middlewares = [];
        this.channels = new Map();
        this.initialized = false;
        this.bridge = getBridge(options);
        this._progress = new ProgressAPI(this.bridge);
        this.defaultAppId = options.appId;
        this.basePath = options.basePath;
        this.setupEventForwarding();
    }
    /**
     * Progress notification API
     */
    get progress() {
        return this._progress;
    }
    /**
     * Initialize the toast system
     * Call this before showing notifications for guaranteed readiness
     */
    async init() {
        if (this.initialized)
            return;
        await this.bridge.start();
        this.initialized = true;
    }
    /**
     * Show a toast notification
     * @param options Toast options
     * @returns The notification ID
     */
    async show(options) {
        // Ensure bridge is started
        await this.ensureReady();
        // Apply middleware
        let processed = { ...options };
        for (const middleware of this.middlewares) {
            const result = middleware(processed);
            if (result)
                processed = result;
        }
        // Apply defaults
        processed = applyDefaults(processed);
        // Resolve image paths
        processed = resolveImagePaths(processed, this.basePath);
        // Apply default appId
        if (!processed.appId && this.defaultAppId) {
            processed.appId = this.defaultAppId;
        }
        // Serialize dates
        if (processed.timestamp) {
            processed.timestamp = serializeDate(processed.timestamp);
        }
        // Validate
        validateOptions(processed);
        // Send to bridge
        this.bridge.send('show', processed.id, processed);
        return processed.id;
    }
    /**
     * Update an existing toast notification
     * @param id Notification ID
     * @param options Update options
     */
    async update(id, options) {
        await this.ensureReady();
        this.bridge.send('update', id, options);
    }
    /**
     * Dismiss a toast notification
     * @param id Notification ID
     */
    async dismiss(id) {
        await this.ensureReady();
        // Also cancel progress if exists
        if (this._progress.has(id)) {
            this._progress.cancel(id);
        }
        this.bridge.send('dismiss', id);
    }
    /**
     * Dismiss all toast notifications
     */
    async dismissAll() {
        await this.ensureReady();
        this._progress.clear();
        this.bridge.send('dismiss-all');
    }
    /**
     * Dismiss all toasts in a group
     * @param group Group identifier
     */
    async dismissGroup(group) {
        await this.ensureReady();
        this.bridge.send('dismiss-group', undefined, { group });
    }
    /**
     * Create a notification channel
     * @param options Channel configuration
     */
    async createChannel(options) {
        await this.ensureReady();
        this.channels.set(options.id, options);
        this.bridge.send('create-channel', options.id, options);
    }
    /**
     * Schedule a notification for later
     * @param options Schedule options including the `at` timestamp
     * @returns The notification ID
     */
    async schedule(options) {
        await this.ensureReady();
        const processed = applyDefaults(options);
        // Convert Date to timestamp
        const at = options.at instanceof Date ? options.at.getTime() : options.at;
        this.bridge.send('schedule', processed.id, {
            ...processed,
            at,
        });
        return processed.id;
    }
    /**
     * Cancel a scheduled notification
     * @param id Notification ID
     */
    async cancelSchedule(id) {
        await this.ensureReady();
        this.bridge.send('cancel-schedule', id);
    }
    /**
     * Add a middleware function
     * @param fn Middleware function
     */
    use(fn) {
        this.middlewares.push(fn);
    }
    /**
     * Create a toast instance bound to a specific appId
     * @param appId Application User Model ID
     */
    withApp(appId) {
        return new BoundToast(this, appId);
    }
    /**
     * Enable debug mode
     * @param enabled Whether to enable debug logging
     */
    debug(enabled) {
        this.bridge.setDebug(enabled);
    }
    /**
     * Shut down the toast system
     */
    shutdown() {
        this.bridge.stop();
        this._progress.clear();
        this.initialized = false;
    }
    /**
     * Check if toast system is ready
     */
    get isReady() {
        return this.bridge.ready;
    }
    /**
     * Ensure bridge is ready
     */
    async ensureReady() {
        if (!this.initialized) {
            await this.init();
        }
    }
    /**
     * Set up event forwarding from bridge
     */
    setupEventForwarding() {
        this.bridge.on('action', (payload) => {
            // Check if this is a progress button
            if (this._progress.handleAction(payload.id, payload.action)) {
                // Still emit the event for user tracking
            }
            this.emit('action', payload);
        });
        this.bridge.on('click', (payload) => {
            this.emit('click', payload);
        });
        this.bridge.on('dismissed', (payload) => {
            // Don't cancel progress — user might call resume/update after dismissing
            // Progress state is only cleaned up on explicit cancel() or complete()
            if (this._progress.has(payload.id)) {
                this._progress.handleDismissed(payload.id);
            }
            this.emit('dismissed', payload);
        });
        this.bridge.on('dialog-result', (payload) => {
            // Handle cancel confirmation dialog result.
            // The user dismissed the toast and then chose an action from the dialog.
            if (this._progress.has(payload.id)) {
                if (payload.action === 'resume') {
                    // If status is 'paused', the user wants to resume the download.
                    // If status is 'active', just reopen the toast in its current state.
                    const status = this._progress.getStatus(payload.id);
                    if (status === 'paused') {
                        this._progress.resume(payload.id);
                    }
                    else {
                        this._progress.reOpen(payload.id);
                    }
                }
                else if (payload.action === 'cancel') {
                    this._progress.cancel(payload.id);
                }
            }
            this.emit('dialog-result', payload);
        });
        this.bridge.on('failed', (payload) => {
            this.emit('failed', payload);
        });
        this.bridge.on('ready', () => {
            this.emit('ready');
        });
        this.bridge.on('error', (error) => {
            this.emit('error', error);
        });
    }
}
/**
 * Toast instance bound to a specific appId
 */
class BoundToast {
    constructor(toast, appId) {
        this.toast = toast;
        this.appId = appId;
    }
    async show(options) {
        return this.toast.show({ ...options, appId: this.appId });
    }
    async update(id, options) {
        return this.toast.update(id, options);
    }
    async dismiss(id) {
        return this.toast.dismiss(id);
    }
    get progress() {
        return this.toast.progress;
    }
}
//# sourceMappingURL=toast.js.map