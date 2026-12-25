// The live API sleeps when nobody visits and can take a minute to wake up.
const TIMEOUT_MS = 90_000;

/** The API answered, but not with success. */
export class ApiError extends Error {
  readonly status: number;
  /** Why, in a sentence that can be shown, if the API gave one. */
  readonly reason: string | null;

  constructor(status: number, reason: string | null = null) {
    super(`The API answered ${status}.`);
    this.status = status;
    this.reason = reason;
  }
}

type StandIn = (path: string, init: RequestInit) => unknown;
let standIn: StandIn | null = null;

/** Answers every call in the browser instead, so none can leave this page. */
export function answerInstead(answer: StandIn | null): void {
  standIn = answer;
}

/** Calls the API. Throws an ApiError, or another error if there is no answer. */
export async function callApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (standIn) return standIn(path, init) as T;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  if (!response.ok) {
    throw new ApiError(response.status, await readReason(response));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Lists of messages are about single fields, in the API's own words. */
async function readReason(response: Response): Promise<string | null> {
  try {
    const { message } = (await response.json()) as { message?: unknown };
    return typeof message === 'string' ? message : null;
  } catch {
    return null;
  }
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
