import { describe, it, expect, vi, afterEach } from 'vitest';
import { detached, extensionAlive } from './extensionContext';

/** What a content script sees: its extension, or what is left once it is gone. */
function runtime(id: string | undefined): void {
  vi.stubGlobal('chrome', { runtime: id === undefined ? {} : { id } });
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('extensionContext', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('tells a live extension from one that was reloaded', () => {
    runtime('abc');
    expect(extensionAlive()).toBe(true);
    runtime(undefined);
    expect(extensionAlive()).toBe(false);
  });

  it('counts a runtime that throws on access as gone', () => {
    vi.stubGlobal('chrome', {
      get runtime(): never {
        throw new Error('Extension context invalidated.');
      },
    });
    expect(extensionAlive()).toBe(false);
  });

  it('still reports a failure while the extension is there', async () => {
    runtime('abc');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    detached(Promise.reject(new Error('boom')));
    await settle();
    expect(error).toHaveBeenCalled();
  });

  it('swallows a failure once the extension is gone, instead of leaving it uncaught', async () => {
    runtime(undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    detached(Promise.reject(new Error('Extension context invalidated.')));
    await settle();
    process.off('unhandledRejection', unhandled);
    expect(error).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
