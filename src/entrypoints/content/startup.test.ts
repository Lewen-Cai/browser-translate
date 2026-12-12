import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDefaultAppData } from '~/storage/defaults';
import { StorageClient } from '~/storage/client';
import type { PageControlRequest, PageStateResponse } from '~/messaging/types';
import * as selection from './selectionWatcher';
import * as page from './pageTranslate';
import * as video from './videoSubs';

vi.mock('~/ui/theme.css?inline', () => ({ default: '' }));

let start: () => Promise<void>;
let message: (msg: PageControlRequest, sender: object, reply: (state: PageStateResponse) => void) => void;
let changed: (changes: object, area: string) => void;

beforeEach(() => {
  const data = createDefaultAppData();
  data.settings.uiLanguage = 'ja';
  data.settings.theme = 'dark';
  vi.spyOn(StorageClient.prototype, 'loadAppData').mockResolvedValue(data);
  vi.stubGlobal('defineContentScript', (script: { main: typeof start }) => { start = script.main; });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
  vi.stubGlobal('chrome', {
    runtime: { id: 'fixture', onMessage: { addListener: (fn: typeof message) => { message = fn; } } },
    storage: { onChanged: { addListener: (fn: typeof changed) => { changed = fn; } } },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.getElementById('browsertranslate-host')?.remove();
  document.body.replaceChildren();
});

it('waits for a selection or page toggle before creating the corresponding UI', async () => {
  const watcher = vi.spyOn(selection, 'createSelectionWatcher').mockReturnValue({ start() {}, stop() {} });
  const translator = vi.spyOn(page, 'createPageTranslator');
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  await import('../content');
  await start();
  const reply = vi.fn();
  message({ type: 'page:query' }, {}, reply);
  expect(reply).toHaveBeenCalledWith({ translated: false });
  expect(translator).not.toHaveBeenCalled();
  expect(document.getElementById('browsertranslate-host')).toBeNull();

  watcher.mock.calls[0]![0]({ text: 'hello', formulas: [], rect: new DOMRect(10, 10, 50, 20) });
  const shadow = document.getElementById('browsertranslate-host')?.shadowRoot;
  expect(shadow?.querySelector('#bt-root.dark[lang="ja"] button')).toBeTruthy();
  message({ type: 'page:toggle' }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith({ translated: true });
  message({ type: 'page:toggle' }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith({ translated: false });
}, 30_000); // the first import compiles the whole content script

it('skips control-bar scans on empty pages and only attaches the latest poll to a late player', async () => {
  vi.useFakeTimers();
  const attachButton = vi.fn(async () => {});
  vi.spyOn(video, 'createVideoSubTranslator').mockImplementation(() => ({
    attachButton, disable() {}, teardown() {}, isOn: () => false,
  }));
  await import('../subtitles.content');
  const query = vi.spyOn(document, 'querySelector');
  await start();
  await vi.advanceTimersByTimeAsync(2000);
  expect(query).not.toHaveBeenCalledWith(expect.stringContaining('vjs-control-bar'));
  changed({ 'app:data': { newValue: createDefaultAppData() } }, 'local');
  await vi.advanceTimersByTimeAsync(500);
  document.body.innerHTML = '<video><track kind="captions"></video><div class="vjs-control-bar"></div>';
  await vi.advanceTimersByTimeAsync(500);
  expect(attachButton).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(20000);
  expect(attachButton).toHaveBeenCalledTimes(1);
});
