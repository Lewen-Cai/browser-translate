import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CACHE_MAX_BYTES, CACHE_TRIM_BYTES, CacheStore } from './cacheStore';
import { StorageClient } from './client';

/** chrome.storage.local, counting bytes and refusing writes past 10 MB as it does. */
function fakeChrome() {
  const data: Record<string, unknown> = {};
  const bytes = (items: Record<string, unknown>) => Object.entries(items)
    .reduce((sum, [k, v]) => sum + k.length + new TextEncoder().encode(JSON.stringify(v)).length, 0);
  const local = {
    get: async (keys: string | null) =>
      structuredClone(keys === null ? data : keys in data ? { [keys]: data[keys] } : {}),
    set: async (items: Record<string, unknown>) => {
      if (bytes({ ...data, ...items }) > 10 * 1024 * 1024) throw new Error('kQuotaBytes quota exceeded');
      Object.assign(data, structuredClone(items));
    },
    remove: async (keys: string[]) => { for (const k of keys) delete data[k]; },
    getBytesInUse: async () => bytes(data),
  };
  vi.stubGlobal('chrome', { storage: { local } });
  return { data, size: () => bytes(data) };
}

const MB = 1024 * 1024;
const cacheKeys = (data: object) => Object.keys(data).filter((k) => k.startsWith('cache:'));

describe('CacheStore', () => {
  let store: CacheStore;
  let fake: ReturnType<typeof fakeChrome>;

  beforeEach(() => {
    vi.useFakeTimers();
    fake = fakeChrome();
    store = new CacheStore(new StorageClient());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns what was stored, and undefined for anything else', async () => {
    expect(await store.get('k1')).toBeUndefined();
    await store.set('k1', '你好');
    expect(await store.get('k1')).toBe('你好');
  });

  it('touches only the one entry on a read and on a write', async () => {
    const get = vi.spyOn(chrome.storage.local, 'get');
    const set = vi.spyOn(chrome.storage.local, 'set');
    await store.set('k1', 'x');
    await store.get('k1');
    expect(set).toHaveBeenCalledExactlyOnceWith({ 'cache:k1': { translated: 'x', at: Date.now() } });
    expect(get).toHaveBeenCalledExactlyOnceWith('cache:k1');
  });

  it('drops the oldest entries past the limit, and leaves everything else', async () => {
    fake.data['app:data'] = { keep: true };
    for (let i = 0; i < 11; i++) {
      vi.setSystemTime(1000 + i);
      await store.set(`k${i}`, 'x'.repeat(MB / 2));
    }
    expect(fake.size()).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    expect(await store.get('k0')).toBeUndefined();
    expect(await store.get('k10')).toBeDefined();
    expect(fake.data['app:data']).toEqual({ keep: true });
  });

  it('clears entries from older versions first', async () => {
    fake.data['cache:index'] = [{ key: 'legacy', createdAt: 5, hitCount: 2 }];
    fake.data['cache:legacy'] = { translated: 'y'.repeat(MB + 2000) };
    expect(await store.get('legacy')).toBeDefined();
    await store.set('a', 'x'.repeat(2 * MB));
    await store.set('b', 'x'.repeat(2 * MB - 1000));
    expect(cacheKeys(fake.data)).toEqual(['cache:a', 'cache:b']);
  });

  it('clears the index of older versions before anything new, whatever the order', async () => {
    // It is an array, and an array has an `at` of its own: a method.
    for (let i = 0; i < 4; i++) fake.data[`cache:k${i}`] = { translated: 'x'.repeat(MB), at: 1000 + i };
    fake.data['cache:index'] = [{ key: 'q'.repeat(MB) }];
    await store.set('new', 'x'.repeat(MB / 2));
    expect(cacheKeys(fake.data)).not.toContain('cache:index');
    expect(await store.get('new')).toBeDefined();
    expect(await store.get('k3')).toBeDefined();
  });

  it('makes room in a full storage instead of failing the translation', async () => {
    for (let i = 0; i < 99; i++) fake.data[`cache:old${i}`] = { translated: 'x'.repeat(MB / 10) };
    await expect(store.set('new', 'x'.repeat(MB / 2))).resolves.toBeUndefined();
    expect(fake.size()).toBeLessThanOrEqual(CACHE_TRIM_BYTES);
    await store.set('new', 'kept');
    expect(await store.get('new')).toBe('kept');
  });

  it('looks at the total now and then, not on every write', async () => {
    await store.set('big', 'x'.repeat(MB));
    const look = vi.spyOn(chrome.storage.local, 'getBytesInUse');
    for (let i = 0; i < 50; i++) await store.set(`k${i}`, 'x'.repeat(100));
    expect(look).not.toHaveBeenCalled();
    await store.set('big2', 'x'.repeat(MB));
    expect(look).toHaveBeenCalledTimes(1);
  });

  it('keeps to the limit where the browser cannot report the total', async () => {
    Reflect.deleteProperty(chrome.storage.local, 'getBytesInUse'); // Firefox before 144
    for (let i = 0; i < 11; i++) {
      vi.setSystemTime(1000 + i);
      await store.set(`k${i}`, 'x'.repeat(MB / 2));
    }
    expect(fake.size()).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    expect(await store.get('k0')).toBeUndefined();
    expect(await store.get('k10')).toBeDefined();
  });

  it('trims once for requests that write at the same time', async () => {
    fake.data['cache:old'] = { translated: 'x'.repeat(CACHE_MAX_BYTES) };
    const remove = vi.spyOn(chrome.storage.local, 'remove');
    const other = new CacheStore(new StorageClient());
    await Promise.all([store.set('a', 'a'.repeat(MB)), other.set('b', 'b'.repeat(MB))]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(await store.get('a')).toBeDefined();
    expect(await store.get('b')).toBeDefined();
  });

  it('survives storage that refuses everything', async () => {
    vi.spyOn(chrome.storage.local, 'set').mockRejectedValue(new Error('broken'));
    vi.spyOn(chrome.storage.local, 'get').mockRejectedValue(new Error('broken'));
    await expect(store.set('a', 'x')).resolves.toBeUndefined();
  });
});
