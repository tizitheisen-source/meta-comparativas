import { CorporateRole, UserSession } from '../types';

let inMemoryAuthToken: string | null = null;

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'meta-app',
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  return headers;
}

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export async function loginWithEmailAndRole(
  email: string,
  role: CorporateRole
): Promise<UserSession> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'meta-app',
    },
    body: JSON.stringify({ email, role }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    session?: UserSession;
    token?: string;
  };

  if (!res.ok || !data.session) {
    throw new Error(data.error || 'No se pudo iniciar sesión.');
  }

  inMemoryAuthToken = typeof data.token === 'string' ? data.token : null;
  return data.session;
}

export async function fetchCurrentSession(): Promise<UserSession | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as {
      session?: UserSession | null;
      token?: string;
    };
    if (typeof data.token === 'string') {
      inMemoryAuthToken = data.token;
    }
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function logoutSession(): Promise<void> {
  inMemoryAuthToken = null;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'meta-app',
      },
    });
  } catch {
    // ignore network errors on sign-out
  }
}
