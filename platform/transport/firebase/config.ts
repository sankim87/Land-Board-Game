// ============================================================================
// Firebase 설정값 (GitHub Actions 시크릿 → Vite 환경 변수). SDK를 불러오지 않는 가벼운 파일이다.
// ============================================================================
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain?: string;
  databaseURL: string;
  projectId?: string;
  appId?: string;
}

function env(name: string): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (metaEnv?.[name] ?? '').trim();
}

export function readFirebaseConfig(): FirebaseWebConfig | null {
  const apiKey = env('VITE_FIREBASE_API_KEY');
  const databaseURL = env('VITE_FIREBASE_DATABASE_URL');
  if (!apiKey || !databaseURL) return null;
  return {
    apiKey,
    databaseURL: databaseURL.replace(/\/$/, ''),
    authDomain: env('VITE_FIREBASE_AUTH_DOMAIN') || undefined,
    projectId: env('VITE_FIREBASE_PROJECT_ID') || undefined,
    appId: env('VITE_FIREBASE_APP_ID') || undefined,
  };
}

export function isFirebaseConfigured(): boolean {
  return readFirebaseConfig() !== null;
}
