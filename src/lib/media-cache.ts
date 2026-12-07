const CACHE_NAME = "shelf-media-v1";
const pending = new Map<string, Promise<string | undefined>>();
const blobUrls = new Map<string, string>();
const MAX_BLOB_URLS = 96;

const cacheable = (src: string) => src.startsWith("https://") || src.startsWith("http://");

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

/** The blob URL already in memory, for a first render without a source swap. */
export const memoryMediaSource = (src: string): string | undefined => blobUrls.get(src);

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
  }).catch(() => undefined)
    // only in-flight work is shared: a settled URL may be evicted and revoked later
    .finally(() => pending.delete(src));
  pending.set(src, task);
  return task;
}

/** Persist an image after the browser has already displayed it. */
export function persistMediaSource(src: string) {
  if (!cacheable(src) || typeof caches === "undefined" || pending.has(src)) return;
  void cachedMediaSource(src);
}
