const STORAGE_PREFIX = 'lbg_session_v1_';

export interface SavedStudentSession {
  roomCode: string;
  playerId: string;
  playerName: string;
  pin: string;
  savedAt: number;
}

export interface SavedHostSession {
  roomCode: string;
  hostToken: string;
  savedAt: number;
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    try {
      return window.sessionStorage.getItem(STORAGE_PREFIX + key);
    } catch {
      return null;
    }
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, value);
  } catch {
    try {
      window.sessionStorage.setItem(STORAGE_PREFIX + key, value);
    } catch {
      // Storage unavailable (e.g., private browsing restriction)
    }
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // ignore
  }
}

export function saveStudentSession(session: SavedStudentSession): void {
  safeSet('student', JSON.stringify(session));
}

export function loadStudentSession(): SavedStudentSession | null {
  const raw = safeGet('student');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SavedStudentSession;
    if (Date.now() - parsed.savedAt > 1000 * 60 * 60 * 6) {
      safeRemove('student');
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearStudentSession(): void {
  safeRemove('student');
}

export function saveHostSession(session: SavedHostSession): void {
  safeSet('host', JSON.stringify(session));
}

export function loadHostSession(): SavedHostSession | null {
  const raw = safeGet('host');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SavedHostSession;
    if (Date.now() - parsed.savedAt > 1000 * 60 * 60 * 6) {
      safeRemove('host');
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearHostSession(): void {
  safeRemove('host');
}
