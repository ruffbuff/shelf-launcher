const CACHE_NAME = "shelf-media-v1";
const pending = new Map<string, Promise<string | undefined>>();
const blobUrls = new Map<string, string>();
const MAX_BLOB_URLS = 96;
const warmQueue: string[] = [];
const warming = new Set<string>();
const WARM_CONCURRENCY = 3;
let activeWarmers = 0;

const cacheable = (src: string) => src.startsWith("https://") || src.startsWith("http://");

/** The in-memory blob URL already available for an immediate first render. */
export const memoryMediaSource = (src: string): string | undefined => blobUrls.get(src);

function remember(src: string, url: string) {
  const old = blobUrls.get(src);
  if (old) URL.revokeObjectURL(old);
  blobUrls.delete(src);
  blobUrls.set(src, url);
  while (blobUrls.size > MAX_BLOB_URLS) {
    const first = blobUrls.keys().next().value as string | undefined;
    if (!first) break;
    const evicted = blobUrls.get(first);
    if (evicted) URL.revokeObjectURL(evicted);
    blobUrls.delete(first);
  }
}

/** Read an existing persistent entry without starting a network request. */
export async function cachedMediaHit(src: string): Promise<string | undefined> {
  if (!cacheable(src) || typeof caches === "undefined") return undefined;
  const inMemory = blobUrls.get(src);
  if (inMemory) {
    blobUrls.delete(src);
    blobUrls.set(src, inMemory);
    return inMemory;
  }
  try {
    const hit = await (await caches.open(CACHE_NAME)).match(src);
    if (!hit) return undefined;
    remember(src, URL.createObjectURL(await hit.blob()));
    return blobUrls.get(src);
  } catch {
    return undefined;
  }
}

/**
 * Returns a persistent cached blob URL when one already exists. On a miss,
 * the original image is left alone and is copied into Cache Storage in the
 * background, so the first render never waits on the cache.
 */
export function cachedMediaSource(src: string): Promise<string | undefined> {
  if (!cacheable(src) || typeof caches === "undefined") return Promise.resolve(undefined);
  const inMemory = blobUrls.get(src);
  if (inMemory) {
    blobUrls.delete(src);
    blobUrls.set(src, inMemory);
    return Promise.resolve(inMemory);
  }
  const existing = pending.get(src);
  if (existing) return existing;

  const task = caches.open(CACHE_NAME).then(async (cache) => {
    const hit = await cache.match(src);
    if (hit) {
      remember(src, URL.createObjectURL(await hit.blob()));
      return blobUrls.get(src);
    }
    try {
      const response = await fetch(src, { cache: "force-cache" });
      if (response.ok) await cache.put(src, response.clone());
    } catch {
      // The normal <img> request remains the source of truth.
    }
    return undefined;
  }).catch(() => undefined);
  pending.set(src, task);
  // `pending` is an in-flight guard, not a permanent failure cache. Keeping
  // settled promises here used to prevent a later onLoad from persisting the
  // image and made recovery from transient network errors impossible.
  void task.finally(() => {
    if (pending.get(src) === task) pending.delete(src);
  });
  return task;
}

function drainWarmQueue() {
  while (activeWarmers < WARM_CONCURRENCY && warmQueue.length > 0) {
    const src = warmQueue.shift();
    if (!src) continue;
    activeWarmers += 1;
    void cachedMediaSource(src).finally(() => {
      activeWarmers -= 1;
      warming.delete(src);
      drainWarmQueue();
    });
  }
}

/** Warm a small, deduplicated set of likely-next images without a burst. */
export function warmMediaSources(sources: string[]) {
  if (typeof caches === "undefined") return;
  for (const src of sources) {
    if (!cacheable(src) || warming.has(src) || blobUrls.has(src)) continue;
    warming.add(src);
    warmQueue.push(src);
  }
  drainWarmQueue();
}

/** Persist an image after the browser has already displayed it. */
export function persistMediaSource(src: string) {
  if (!cacheable(src) || typeof caches === "undefined") return;
  void cachedMediaSource(src);
}
