// The live API sleeps when nobody visits and can take a minute to wake up.
const TIMEOUT_MS = 90_000;

/** The API answered, but not with success. */
export class ApiError extends Error {
  readonly status: number;
  /** Why, in a sentence that can be shown, if the API gave one. */
  readonly reason: string | null;
  /** What is wrong with single fields, in the API's own words. */
  readonly mistakes: string[];

  constructor(
    status: number,
    reason: string | null = null,
    mistakes: string[] = [],
  ) {
    super(`The API answered ${status}.`);
    this.status = status;
    this.reason = reason;
    this.mistakes = mistakes;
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
    throw await readError(response);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function readError(response: Response): Promise<ApiError> {
  const { status } = response;
  try {
    const { message } = (await response.json()) as { message?: unknown };
    // A list of messages is about single fields.
    if (Array.isArray(message)) {
      return new ApiError(status, null, message.map(String));
    }
    return new ApiError(status, typeof message === 'string' ? message : null);
  } catch {
    return new ApiError(status);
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
