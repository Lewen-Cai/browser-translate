import { createDefaultAppData } from './defaults';
import { migrateAppData } from './migrations';
import type { AppData, CacheEntry, GlobalSettings, UpdateState } from './schema';

const KEY_APP = 'app:data';
const KEY_UPDATE = 'update:state';
const CACHE_PREFIX = 'cache:';

export class StorageClient {
  private get local() {
    return chrome.storage.local;
  }

  async loadAppData(): Promise<AppData> {
    const result = await this.local.get(KEY_APP);
    const existing = result[KEY_APP] as AppData | undefined;
    if (!existing) {
      const fresh = createDefaultAppData();
      await this.saveAppData(fresh);
      return fresh;
    }
    const migrated = migrateAppData(existing);
    if (migrated !== existing) await this.saveAppData(migrated);
    return migrated;
  }

  async saveAppData(data: AppData): Promise<void> {
    await this.local.set({ [KEY_APP]: data });
  }

  /** Call `listener` with the stored data whenever any page writes it. */
  watchAppData(listener: (data: AppData) => void): void {
    chrome.storage?.onChanged?.addListener((changes, area) => {
      const next = area === 'local' ? (changes[KEY_APP]?.newValue as AppData | undefined) : undefined;
      if (next) listener(migrateAppData(next));
    });
  }

  /**
   * Merge a settings patch into stored data. Re-reads first, so a write from a
   * content script (which holds no store) can't clobber a setting changed in
   * the popup since that script last loaded.
   */
  async patchSettings(patch: Partial<GlobalSettings>): Promise<void> {
    const data = await this.loadAppData();
    await this.saveAppData({ ...data, settings: { ...data.settings, ...patch } });
  }

  /**
   * What the last update check found. Its own key, alongside the cache rather
   * than inside `app:data`: content scripts watch that one and rebuild
   * themselves when it changes, and a background check has no business closing
   * somebody's open card.
   */
  async loadUpdateState(): Promise<UpdateState> {
    const result = await this.local.get(KEY_UPDATE);
    const stored = result[KEY_UPDATE] as Partial<UpdateState> | undefined;
    return {
      lastCheckedAt: typeof stored?.lastCheckedAt === 'number' ? stored.lastCheckedAt : 0,
      latestTag: typeof stored?.latestTag === 'string' ? stored.latestTag : null,
      releaseUrl: typeof stored?.releaseUrl === 'string' ? stored.releaseUrl : null,
      downloadUrl: typeof stored?.downloadUrl === 'string' ? stored.downloadUrl : null,
    };
  }

  async saveUpdateState(state: UpdateState): Promise<void> {
    await this.local.set({ [KEY_UPDATE]: state });
  }

  async getCacheEntry(key: string): Promise<CacheEntry | undefined> {
    const storageKey = CACHE_PREFIX + key;
    const result = await this.local.get(storageKey);
    return result[storageKey] as CacheEntry | undefined;
  }

  async setCacheEntry(key: string, entry: CacheEntry): Promise<void> {
    await this.local.set({ [CACHE_PREFIX + key]: entry });
  }

  /** Every cache entry, with the room it takes as the browser counts it. */
  async loadCacheEntries(): Promise<{ storageKey: string; entry: CacheEntry; bytes: number }[]> {
    const encoder = new TextEncoder();
    return Object.entries(await this.local.get(null))
      .filter(([storageKey]) => storageKey.startsWith(CACHE_PREFIX))
      .map(([storageKey, entry]) => ({
        storageKey,
        entry: entry as CacheEntry,
        bytes: storageKey.length + encoder.encode(JSON.stringify(entry)).length,
      }));
  }

  async deleteCacheEntries(storageKeys: string[]): Promise<void> {
    await this.local.remove(storageKeys);
  }

  /** Everything the extension has stored, settings included. */
  async bytesInUse(): Promise<number> {
    if (typeof this.local.getBytesInUse === 'function') return this.local.getBytesInUse(null);
    // Firefox before 144 cannot say. The cache is all but a sliver of it.
    return (await this.loadCacheEntries()).reduce((sum, { bytes }) => sum + bytes, 0);
  }
}
