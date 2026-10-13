/** Distinguish transport/service outages from validation and authorization errors. */
export function isNetworkFailure(error: unknown): boolean {
  if (error instanceof NetworkUnavailableError) return true;
  if (!error || typeof error !== 'object') return false;
  const value = error as { name?: string; message?: string; code?: string; status?: number };
  if (typeof value.status === 'number') return [0, 502, 503, 504].includes(value.status);
  if (value.name === 'AbortError' || value.name === 'TimeoutError') return true;
  return !value.code && /failed to fetch|fetch failed|networkerror|network request failed|load failed|connection refused/i.test(value.message || '');
}

export class NetworkUnavailableError extends Error {
  constructor(message = 'The server is unreachable. The change needs synchronization.') {
    super(message);
    this.name = 'NetworkUnavailableError';
  }
}
