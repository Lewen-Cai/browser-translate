/**
 * Content scripts outlive their extension.
 *
 * When the extension is reloaded or updated, the scripts already running in
 * open tabs are left behind, cut off from it: every `chrome.*` call they make
 * throws "Extension context invalidated", and nothing will run them again until
 * the page is reloaded. Their page listeners still fire, though — a YouTube
 * navigation, say — and a task started from one of those then fails with
 * nobody to catch it.
 */

/** Whether this script still belongs to a running extension. */
export function extensionAlive(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

/**
 * Run a task nobody waits for. A failure is still reported — unless the
 * script has been cut off, when every call fails the same way and there is
 * nobody left to tell.
 */
export function detached(task: Promise<unknown>): void {
  task.catch((err: unknown) => {
    if (extensionAlive()) console.error('[BrowserTranslate]', err);
  });
}
