interface PoolEntry {
  active: number;
  queue: Array<() => void>;
}

/**
 * Generic least-connections key pool.
 * Pass any string keys (API keys, tokens, identifiers) and a per-key concurrency limit.
 * acquireKey() picks the least-loaded key with a free slot, or queues until one opens.
 */
export function createKeyPool(keys: string[], maxConcurrent: number) {
  if (keys.length === 0) throw new Error('createKeyPool: keys must not be empty');

  const entries = new Map<string, PoolEntry>(keys.map((k) => [k, { active: 0, queue: [] }]));

  function releaseKey(key: string): void {
    const e = entries.get(key);
    if (!e) return;
    if (e.active > 0) e.active--;
    e.queue.shift()?.();
  }

  function acquireKey(signal?: AbortSignal): Promise<{ key: string; release: () => void }> {
    let best: { key: string; entry: PoolEntry } | null = null;
    for (const [key, entry] of entries) {
      if (entry.active < maxConcurrent) {
        if (!best || entry.active < best.entry.active) best = { key, entry };
      }
    }

    if (best) {
      best.entry.active++;
      const key = best.key;
      return Promise.resolve({ key, release: () => releaseKey(key) });
    }

    let leastQueued: { key: string; entry: PoolEntry } | null = null;
    for (const [key, entry] of entries) {
      if (!leastQueued || entry.queue.length < leastQueued.entry.queue.length)
        leastQueued = { key, entry };
    }

    const { key: waitKey, entry: waitEntry } = leastQueued!;
    return new Promise((resolve, reject) => {
      const waiter = () => {
        if (signal?.aborted) {
          reject(signal.reason ?? new Error('Aborted'));
          return;
        }
        waitEntry.active++;
        resolve({ key: waitKey, release: () => releaseKey(waitKey) });
      };
      waitEntry.queue.push(waiter);

      signal?.addEventListener(
        'abort',
        () => {
          const idx = waitEntry.queue.indexOf(waiter);
          if (idx !== -1) waitEntry.queue.splice(idx, 1);
          reject(signal.reason ?? new Error('Aborted'));
        },
        { once: true },
      );
    });
  }

  return { acquireKey };
}
