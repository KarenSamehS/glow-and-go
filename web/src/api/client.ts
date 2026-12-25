// The live API sleeps when nobody visits and can take a minute to wake up.
const TIMEOUT_MS = 90_000;

/** The API answered, but not with success. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`The API answered ${status}.`);
    this.status = status;
  }
}

/** Calls the API. Throws an ApiError, or another error if there is no answer. */
export async function callApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  if (!response.ok) throw new ApiError(response.status);
  return (await response.json()) as T;
}

export function postJson<T>(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  return callApi<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}
