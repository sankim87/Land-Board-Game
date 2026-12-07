/**
 * Optional Firebase Realtime Database authoritative host adapter configuration.
 * Primary runtime uses the local/cloud Node Express + WebSocket authoritative server
 * so strict server-side view projection (PublicBoardView vs StudentPrivateView) is
 * enforced before bytes ever reach a browser. When deployed as a static host with
 * Firebase RTDB, this adapter reads VITE_FIREBASE_DATABASE_URL and syncs room trees
 * under /rooms/{code}/public and /rooms/{code}/private/{playerId}.
 */
export interface FirebaseBridgeConfig {
  databaseURL: string;
  apiKey?: string;
  projectId?: string;
}

export function getFirebaseBridgeConfig(): FirebaseBridgeConfig | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const databaseURL = env?.VITE_FIREBASE_DATABASE_URL;
  if (!databaseURL) return null;
  return {
    databaseURL: databaseURL.replace(/\/$/, ''),
    apiKey: env?.VITE_FIREBASE_API_KEY,
    projectId: env?.VITE_FIREBASE_PROJECT_ID,
  };
}

export async function pushPublicSnapshotToFirebase(
  roomCode: string,
  publicSnapshot: unknown,
): Promise<boolean> {
  const cfg = getFirebaseBridgeConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.databaseURL}/rooms/${roomCode}/public.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(publicSnapshot),
    });
    return res.ok;
  } catch {
    return false;
  }
}
