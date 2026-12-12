import type { StorageClient } from './client';
import type { CacheEntry } from './schema';

/**
 * How much the cache may hold: around 11,000 paragraphs, and half of the 10 MB
 * the browser gives an extension, so settings always have room. Trimming goes
 * a step below the limit, which makes it an occasional job instead of one for
 * every write after the cache first fills up.
 */
export const CACHE_MAX_BYTES = 5 * 1024 * 1024;
export const CACHE_TRIM_BYTES = 4 * 1024 * 1024;

/** How much may be written between two looks at the total, which some browsers
 *  can only answer by reading everything. */
const CHECK_EVERY_BYTES = 256 * 1024;

// The worker creates a store per request; they share one trim and one count.
// The first write of a worker's life always looks.
let trimming: Promise<void> | null = null;
let unchecked = Infinity;

/**
 * Finished translations, one storage key each and nothing that lists them: a
 * list has to be rewritten whole for every translation stored, which took
 * longer the more there was and lost entries when two requests wrote at once.
 */
export class CacheStore {
  constructor(private readonly client: StorageClient) {}

  async get(key: string): Promise<string | undefined> {
    return (await this.client.getCacheEntry(key))?.translated;
  }

  /** Never throws: a translation that could not be kept is still a translation. */
  async set(key: string, translated: string): Promise<void> {
    try {
      await this.client.setCacheEntry(key, { translated, at: Date.now() });
      unchecked += key.length + translated.length * 3; // UTF-8, at most
      if (unchecked < CHECK_EVERY_BYTES) return;
      unchecked = 0;
      if (await this.client.bytesInUse() <= CACHE_MAX_BYTES) return;
    } catch {
      // Storage is full. Make room for the next one.
    }
    trimming ??= this.trim().catch(() => {}).finally(() => { trimming = null; });
    await trimming;
  }

  /** Drop the oldest entries until what is stored fits again. */
  private async trim(): Promise<void> {
    const entries = await this.client.loadCacheEntries();
    let excess = await this.client.bytesInUse() - CACHE_TRIM_BYTES;
    // What older versions left carries no time, and goes first. That includes
    // their index, an array: its `at` is a method, hence the type check.
    const time = ({ at }: CacheEntry) => (typeof at === 'number' ? at : 0);
    entries.sort((a, b) => time(a.entry) - time(b.entry));
    const oldest: string[] = [];
    for (const { storageKey, bytes } of entries) {
      if (excess <= 0) break;
      oldest.push(storageKey);
      excess -= bytes;
    }
    if (oldest.length) await this.client.deleteCacheEntries(oldest);
  }
}
