import { useSyncExternalStore } from 'react';
import { ApiError, callApi, postJson } from '../api/client.ts';

/** "unknown" until the API has said whether an earlier login still counts. */
type LoginState = 'unknown' | 'in' | 'out';

// The access token lives only in this page's memory, where a script on another
// page can never find it. The cookie that renews it is out of reach of scripts.
let accessToken: string | null = null;
let state: LoginState = 'unknown';
let renewing: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setLogin(token: string | null, newState: LoginState): void {
  accessToken = token;
  state = newState;
  for (const listener of listeners) listener();
}

export function useLoginState(): LoginState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Back to how the page starts, for tests. */
export function forgetLogin(): void {
  setLogin(null, 'unknown');
}

export async function logIn(login: {
  email: string;
  password: string;
}): Promise<void> {
  const answer = await postJson<{ accessToken: string }>(
    '/admin/auth/login',
    login,
  );
  setLogin(answer.accessToken, 'in');
}

/** Ends this login on the server first, so it really is over. */
export async function logOut(): Promise<void> {
  try {
    await sendToAdmin('POST', '/admin/auth/logout');
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
  setLogin(null, 'out');
}

/** Gets a new access token. Requests that need one together share it. */
export function renewLogin(): Promise<void> {
  renewing ??= askForToken().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function askForToken(): Promise<void> {
  try {
    const answer = await callApi<{ accessToken: string }>(
      '/admin/auth/refresh',
      { method: 'POST' },
    );
    setLogin(answer.accessToken, 'in');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      setLogin(null, 'out');
    }
    throw error;
  }
}

/** Calls the API as the owner. The dashboard asks for the login if it ended. */
export async function callAdmin<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const call = () => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    return callApi<T>(path, { ...init, headers });
  };
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
  // It was refused before it did anything, so it is safe to send again.
  await renewLogin();
  return call();
}

export function sendToAdmin<T>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return callAdmin<T>(path, {
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
}
