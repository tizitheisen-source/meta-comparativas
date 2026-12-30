import { CorporateRole, UserSession } from '../types';

let inMemoryAuthToken: string | null = null;

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'meta-app');
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export async function loginWithRoleAndPassword(
  role: CorporateRole,
  password: string
): Promise<UserSession> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'meta-app',
    },
    body: JSON.stringify({ role, password }),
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
    const res = await authFetch('/api/auth/me', { method: 'GET' });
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
