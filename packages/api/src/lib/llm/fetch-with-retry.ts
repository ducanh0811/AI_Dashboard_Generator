const RETRYABLE_STATUS = new Set([429, 529]);
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;

/** Sleep for `ms` milliseconds. Resolves early if abort signal fires. */
export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        r();
      },
      { once: true },
    );
  });

/**
 * Fetch with retry: retries on 429/529 and network-level errors with exponential backoff.
 * Respects Retry-After header when present.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  logTag: string,
): Promise<Response> {
  let lastRes: Response | undefined;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, init);
      if (!RETRYABLE_STATUS.has(res.status)) return res;
      lastRes = res;
      if (attempt === MAX_RETRIES) break;
      await res.text().catch(() => {});
      const retryAfter = res.headers.get('retry-after');
      const rawDelay = retryAfter ? parseFloat(retryAfter) * 1000 : BASE_DELAY_MS * 2 ** attempt;
      const delay = Math.min(Number.isNaN(rawDelay) ? BASE_DELAY_MS : rawDelay, MAX_RETRY_DELAY_MS);
      console.warn(`[${logTag}] Rate limited, retrying attempt ${attempt}, delay ${delay}ms`);
      await sleep(delay, init.signal as AbortSignal | undefined);
    } catch (err) {
      lastErr = err;
      if (attempt === MAX_RETRIES) break;
      const delay = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_RETRY_DELAY_MS);
      console.warn(`[${logTag}] Network error, retrying attempt ${attempt}, delay ${delay}ms`);
      await sleep(delay, init.signal as AbortSignal | undefined);
    }
  }
  if (lastErr && !lastRes) throw lastErr;
  return lastRes!;
}
