import { EventEmitter } from 'events';
import type { IPCCommand } from './types.js';
/**
 * Configuration options for the bridge
 */
export interface BridgeOptions {
    /** Path to the C# executable */
    executablePath?: string;
    /** Enable debug logging */
    debug?: boolean;
    /** Timeout for ready event (ms) */
    readyTimeout?: number;
    /** Auto-restart on crash */
    autoRestart?: boolean;
    /** Maximum restart attempts */
    maxRestarts?: number;
}
/**
 * IPC Bridge for communicating with the C# toast backend
 */
export declare class Bridge extends EventEmitter {
    private process;
    private options;
    private messageQueue;
    private isReady;
    private restartCount;
    private buffer;
    private readyDeferred;
    constructor(options?: BridgeOptions);
    /**
     * Find the C# executable in common locations
     */
    private findExecutable;
    /**
     * Start the C# backend process
     */
    start(): Promise<void>;
    /**
     * Handle incoming data from C# process
     */
    private handleData;
    /**
     * Handle parsed IPC event from C#
     */
    private handleEvent;
    /**
     * Handle process close
     */
    private handleClose;
    /**
     * Send a message to the C# process
     */
    send(cmd: IPCCommand, id?: string, payload?: unknown): void;
    /**
     * Send a message immediately (bypasses queue)
     */
    private sendImmediate;
    /**
     * Flush queued messages
     */
    private flushQueue;
    /**
     * Stop the C# process
     */
    stop(): void;
    /**
     * Check if bridge is ready
     */
    get ready(): boolean;
    /**
     * Wait for bridge to be ready
     */
    waitForReady(): Promise<void>;
    /**
     * Log debug message
     */
    private log;
    /**
     * Enable or disable debug mode
     */
    setDebug(enabled: boolean): void;
    /**
     * Update bridge options (only effective before the bridge has started)
     */
    updateOptions(options: BridgeOptions): void;
}
/**
 * Get the shared bridge instance
 */
export declare function getBridge(options?: BridgeOptions): Bridge;
/**
 * Reset the bridge instance (for testing)
 */
export declare function resetBridge(): void;
//# sourceMappingURL=bridge.d.ts.map