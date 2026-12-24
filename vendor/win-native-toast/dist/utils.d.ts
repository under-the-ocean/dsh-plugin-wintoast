import type { ToastOptions, ToastDuration } from './types.js';
/**
 * Check if the current OS is Windows
 */
export declare function isWindows(): boolean;
/**
 * Throws an error if the current OS is not Windows
 */
export declare function assertWindows(): void;
/**
 * Default group name for toasts without explicit group
 */
export declare const DEFAULT_GROUP = "default";
/**
 * Default toast duration
 */
export declare const DEFAULT_DURATION: ToastDuration;
/**
 * Generate a unique toast ID
 */
export declare function generateId(): string;
/**
 * Ensure a toast has an ID
 */
export declare function ensureId(options: ToastOptions): ToastOptions & {
    id: string;
};
/**
 * Apply default values to toast options
 */
export declare function applyDefaults(options: ToastOptions): ToastOptions;
/**
 * Resolve an image path to an absolute path
 */
export declare function resolveImagePath(imagePath: string | undefined, basePath?: string): string | undefined;
/**
 * Resolve all image paths in toast options
 */
export declare function resolveImagePaths(options: ToastOptions, basePath?: string): ToastOptions;
/**
 * Clamp a value between 0 and 1
 */
export declare function clampProgress(value: number): number;
/**
 * Format progress value as percentage string
 */
export declare function formatProgressPercent(value: number): string;
/**
 * Validate toast options
 */
export declare function validateOptions(options: ToastOptions): void;
/**
 * Deep merge two objects
 */
export declare function deepMerge<T extends Record<string, unknown>>(target: T, source: Partial<T>): T;
/**
 * Create a deferred promise
 */
export declare function createDeferred<T>(): {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: Error) => void;
};
/**
 * Sleep for a given number of milliseconds
 */
export declare function sleep(ms: number): Promise<void>;
/**
 * Serialize date for IPC
 */
export declare function serializeDate(date: Date | string | undefined): string | undefined;
//# sourceMappingURL=utils.d.ts.map