import { describe, it, expect, beforeEach } from 'vitest';
import { subtitleSiteFor, SITES } from './index';
import { createGenericSite } from './generic';

function loc(url: string) {
  const u = new URL(url);
  return { hostname: u.hostname, pathname: u.pathname, search: u.search };
}

describe('subtitleSiteFor', () => {
  it('hands a YouTube watch page to its own adapter', () => {
    expect(subtitleSiteFor(loc('https://www.youtube.com/watch?v=abc'))?.id).toBe('youtube');
  });

  it('does not claim YouTube pages that are not watching anything', () => {
    // The bridge only captures caption requests the player makes, so a channel
    // or search page has nothing for the YouTube adapter to work with.
    expect(subtitleSiteFor(loc('https://www.youtube.com/feed/subscriptions'))?.id).toBe('generic');
  });

  it('hands a Zoom recording to its own adapter, on any regional host', () => {
    expect(subtitleSiteFor(loc('https://zoom.us/rec/play/xyz'))?.id).toBe('zoom');
    expect(subtitleSiteFor(loc('https://us02web.zoom.us/rec/share/abc'))?.id).toBe('zoom');
  });

  it('leaves the rest of Zoom alone — a meeting is not a recording', () => {
    expect(subtitleSiteFor(loc('https://zoom.us/j/1234567890'))?.id).toBe('generic');
  });

  it('falls through to the generic adapter everywhere else', () => {
    expect(subtitleSiteFor(loc('https://example.edu/lecture/3'))?.id).toBe('generic');
    expect(subtitleSiteFor(loc('https://vimeo.com/12345'))?.id).toBe('generic');
  });

  it('keeps the catch-all last, or it would swallow every site above it', () => {
    expect(SITES[SITES.length - 1]!.matches(loc('https://www.youtube.com/watch?v=a'))).toBe(true);
    expect(SITES.slice(0, -1).some((s) => s.matches(loc('https://example.edu/x')))).toBe(false);
  });
});

describe('the generic adapter', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('has nothing to offer on a page with no video', async () => {
    expect(await createGenericSite().probe()).toEqual({ kind: 'none' });
  });

  it('says so plainly when a video ships no captions at all', async () => {
    document.body.innerHTML = '<video></video>';
    expect(await createGenericSite().probe()).toEqual({ kind: 'none' });
  });

  it('withholds judgement while a declared track has yet to load', async () => {
    // Tracks are declared in the markup but their cues load lazily, so an empty
    // list this early is not proof that there is nothing to translate.
    document.body.innerHTML = '<video><track kind="subtitles" src="c.vtt"></video>';
    expect(await createGenericSite().probe()).toEqual({ kind: 'unknown' });
  });

  it('marks the player wrapper so the overlay can find it', async () => {
    document.body.innerHTML = '<div class="video-js"><video></video></div>';
    await createGenericSite().probe();
    expect(document.querySelector('.video-js')!.hasAttribute('data-bt-player')).toBe(true);
  });

  it('marks only one wrapper, so a second video does not leave two', async () => {
    document.body.innerHTML =
      '<div class="video-js" data-bt-player><video></video></div>' +
      '<div class="plyr"><video></video></div>';
    const site = createGenericSite();
    // The second video is the bigger one in the eyes of jsdom only if we say so;
    // what matters here is that marking is exclusive.
    await site.probe();
    expect(document.querySelectorAll('[data-bt-player]')).toHaveLength(1);
  });

  it('attaches the overlay where it can see the bar of a player it does not know', async () => {
    // The video sits a layer down from the bar; the overlay goes on the
    // element holding both, so it can measure the bar and stay clear of it.
    document.body.innerHTML =
      '<div class="stage" style="position:relative">' +
      '<div class="media" style="position:absolute"><video><track kind="captions"></video></div>' +
      '<div class="bar"><button aria-label="Fullscreen"></button></div></div>';
    const box = (left: number, top: number, width: number, height: number) => () =>
      ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    document.querySelector('video')!.getBoundingClientRect = box(0, 0, 800, 450);
    document.querySelector('button')!.getBoundingClientRect = box(750, 410, 40, 40);
    await createGenericSite().probe();
    expect(document.querySelector('[data-bt-player]')!.className).toBe('stage');
    expect(document.querySelector('[data-bt-controls]')!.className).toBe('bar');
  });

  it('puts the subtitles on the video with captions, not the biggest one', () => {
    // A talk shown as a speaker video beside a slides video: the reader may
    // make the slides the bigger of the two, and they have no captions.
    document.body.innerHTML =
      '<div class="speaker"><video><track kind="captions" src="c.vtt"></video></div>' +
      '<div class="slides"><video></video></div>';
    const [speaker, slides] = [...document.querySelectorAll('video')];
    Object.defineProperty(speaker, 'clientWidth', { value: 320 });
    Object.defineProperty(speaker, 'clientHeight', { value: 180 });
    Object.defineProperty(slides, 'clientWidth', { value: 960 });
    Object.defineProperty(slides, 'clientHeight', { value: 540 });
    expect(createGenericSite().findVideo()).toBe(speaker);
  });

  it('still takes the biggest video when none has captions yet', () => {
    document.body.innerHTML = '<video></video><video></video>';
    const [small, big] = [...document.querySelectorAll('video')];
    Object.defineProperty(small, 'clientWidth', { value: 320 });
    Object.defineProperty(small, 'clientHeight', { value: 180 });
    Object.defineProperty(big, 'clientWidth', { value: 960 });
    Object.defineProperty(big, 'clientHeight', { value: 540 });
    expect(createGenericSite().findVideo()).toBe(big);
  });

  it('treats one page as one recording', () => {
    // Every player this adapter is meant for shows a single video per page; a
    // site that swaps media in place needs an adapter that can say so.
    const site = createGenericSite();
    expect(site.mediaKey()).toBe(location.pathname + location.search);
  });
});
