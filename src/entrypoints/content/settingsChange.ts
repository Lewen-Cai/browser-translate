import type { AppData } from '~/storage/schema';

/** Dragging/restyling subtitles must not close a card or restart translation. */
export function onlySubtitleAppearanceChanged(before: AppData | undefined, after: AppData): boolean {
  if (!before) return false;
  const blank = { subtitlePosition: null, subtitleStyle: null };
  return JSON.stringify({ ...before, settings: { ...before.settings, ...blank } })
    === JSON.stringify({ ...after, settings: { ...after.settings, ...blank } });
}
