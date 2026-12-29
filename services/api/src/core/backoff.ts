export interface BackoffOptions {
  attempt: number;
  baseMs: number;
  maxMs: number;
  retryAfterHeader?: string | null;
  rng?: () => number;
}

/**
 * Computes retry delay using AWS "Full Jitter" exponential backoff:
 *   delay = rand(0, min(maxMs, baseMs * 2^(attempt - 1)))
 * Honors HTTP Retry-After headers when a downstream endpoint returns 429/503.
 */
export function computeRetryDelayMs(options: BackoffOptions): number {
  const { attempt, baseMs, maxMs, retryAfterHeader } = options;
  const rng = options.rng ?? Math.random;

  if (retryAfterHeader) {
    const asSeconds = Number(retryAfterHeader);
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      return Math.min(maxMs, Math.round(asSeconds * 1000));
    }
    const asDate = Date.parse(retryAfterHeader);
    if (Number.isFinite(asDate)) {
      const delta = asDate - Date.now();
      if (delta > 0) {
        return Math.min(maxMs, delta);
      }
    }
  }

  const exponent = Math.max(0, attempt - 1);
  const exponentialCap = Math.min(maxMs, baseMs * Math.pow(2, exponent));
  // Keep a small floor (25% of base) so retries don't fire instantaneously in 0ms
  const floor = Math.min(exponentialCap, Math.round(baseMs * 0.25));
  return Math.round(floor + rng() * (exponentialCap - floor));
}
