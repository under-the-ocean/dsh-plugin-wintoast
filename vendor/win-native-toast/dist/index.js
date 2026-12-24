/**
 * win-native-toast
 * Production-grade Windows toast notifications for Node.js
 *
 * @packageDocumentation
 */
import { Toast } from './toast.js';
// Create singleton instance
const toast = new Toast();
// Export singleton as default
export default toast;
// Named export for explicit imports
export { toast };
// Export Toast class for custom instances
export { Toast } from './toast.js';
// Export Progress API
export { ProgressAPI } from './progress.js';
// Export Bridge for advanced usage
export { Bridge, getBridge, resetBridge } from './bridge.js';
// Export protocol version
export { PROTOCOL_VERSION } from './types.js';
// Export utilities
export { generateId, applyDefaults, resolveImagePath, resolveImagePaths, clampProgress, validateOptions, isWindows, } from './utils.js';
//# sourceMappingURL=index.js.map