/**
 * Firebase Realtime Database authoritative host adapter exports.
 * Actual Firebase SDK calls live in ./firebase/index.ts so student bundles stay lightweight
 * and non-Firebase builds do not eagerly initialize Firebase.
 */
export {
  isFirebaseConfigured,
  readFirebaseConfig,
  type FirebaseWebConfig,
} from './firebase/config.js';
export {
  detectTransportMode,
  getApiBase,
  getWsUrl,
  transportModeLabel,
  type TransportMode,
} from './backendMode.js';
