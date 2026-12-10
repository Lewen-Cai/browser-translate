import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mountSubsButton } from './button';

const YT_BUTTON = {
  container: '.ytp-right-controls',
  className: 'ytp-button',
  place: 'start' as const,
  idleColor: '#fff',
  activeColor: '#3ea6ff',
  width: '48px',
};

beforeEach(() => { document.body.innerHTML = ''; });

describe('mountSubsButton', () => {
  it('inserts a button into the right-controls and toggles on click', () => {
    document.body.innerHTML = '<div class="ytp-right-controls"></div>';
    const onToggle = vi.fn();
    const handle = mountSubsButton(YT_BUTTON, {
      titleOff: 'Translate subtitles',
      titleOn: 'Turn off',
      onToggle,
    });
    const btn = document.querySelector<HTMLButtonElement>('.bt-subs-button');
    expect(btn).not.toBeNull();
    btn!.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
    handle.setActive(true);
    expect(btn!.title).toBe('Turn off');
    expect(btn!.getAttribute('aria-pressed')).toBe('true');
  });

  it('does nothing and reports false when controls are absent', () => {
    const handle = mountSubsButton(YT_BUTTON, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() });
    expect(handle.mounted).toBe(false);
  });

  it('rebinds onToggle when remounted on the same persisted button', () => {
    document.body.innerHTML = '<div class="ytp-right-controls"></div>';
    const first = vi.fn();
    const second = vi.fn();
    mountSubsButton(YT_BUTTON, { titleOff: 'a', titleOn: 'b', onToggle: first });
    // Remount (e.g. SPA nav) with a different handler; button element persists.
    mountSubsButton(YT_BUTTON, { titleOff: 'a', titleOn: 'b', onToggle: second });
    const btns = document.querySelectorAll('.bt-subs-button');
    expect(btns).toHaveLength(1); // still idempotent, no duplicate
    (btns[0] as HTMLButtonElement).click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('the corner fallback', () => {
  const GENERIC = {
    container: '.vjs-control-bar',
    fallback: 'player-corner' as const,
    place: 'end' as const,
    width: '40px',
  };

  it('sits in the corner of the picture when there is no control bar to join', () => {
    // Without this there is no way into the menu at all on a player we do not
    // recognise, which is most of them.
    document.body.innerHTML = '<div class="player"><video></video></div>';
    const handle = mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' });
    expect(handle.mounted).toBe(true);
    const btn = document.querySelector<HTMLElement>('.player > .bt-subs-button');
    expect(btn).not.toBeNull();
    expect(btn!.style.position).toBe('absolute');
    // Over the picture it must carry its own background, or a white glyph on a
    // white frame is invisible.
    expect(btn!.style.background).not.toBe('');
  });

  it('takes presses itself even inside a player that switches pointer events off', () => {
    document.body.innerHTML = '<div class="player" style="pointer-events:none"><video></video></div>';
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' });
    expect(document.querySelector<HTMLElement>('.bt-subs-button')!.style.pointerEvents).toBe('auto');
  });

  it('fades out with the controls in spite of its own inline style', () => {
    // The button sets opacity and pointer events inline, which an ordinary
    // rule cannot override.
    document.body.innerHTML = '<div class="player"><video></video></div>';
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player', autohideClass: 'idle' });
    const rule = document.getElementById('bt-subs-corner-fade')!.textContent!;
    expect(rule).toContain('.player.idle .bt-subs-button { opacity: 0 !important; pointer-events: none !important; }');
  });

  it('still prefers a real control bar when the page has one', () => {
    document.body.innerHTML = '<div class="player"><div class="vjs-control-bar"></div></div>';
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' });
    expect(document.querySelector('.vjs-control-bar > .bt-subs-button')).not.toBeNull();
    expect(document.querySelector('.player > .bt-subs-button')).toBeNull();
  });

  it('reports false when neither the bar nor the player is there', () => {
    expect(mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' }).mounted)
      .toBe(false);
  });
});

describe('a player whose bar is not the one the adapter names', () => {
  const GENERIC = {
    container: '.vjs-control-bar',
    before: '.vjs-fullscreen-control',
    fallback: 'player-corner' as const,
    place: 'end' as const,
    width: '40px',
  };

  function place(el: Element, left: number, top: number, width: number, height: number): void {
    (el as HTMLElement).getBoundingClientRect = () =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
  }

  beforeEach(() => {
    // A redesigned player: the bar is there, under a name we do not know.
    document.body.innerHTML =
      '<div class="player" style="position:relative"><video></video>' +
      '<div class="controls"><button class="btn btn--play"></button>' +
      '<button class="btn btn--fullscreen" style="color:rgb(200, 200, 200);margin:0px 4px"></button></div></div>';
    place(document.querySelector('video')!, 0, 0, 800, 450);
    place(document.querySelector('.btn--play')!, 10, 410, 36, 36);
    place(document.querySelector('.btn--fullscreen')!, 750, 410, 36, 36);
  });

  it('joins the bar beside its fullscreen control instead of the corner', () => {
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' }, document.querySelector('video'));
    const btn = document.querySelector<HTMLElement>('.bt-subs-button')!;
    expect(btn.parentElement!.className).toBe('controls');
    expect(btn.nextElementSibling!.className).toBe('btn btn--fullscreen');
  });

  it('measures itself from that control rather than borrowing its classes', () => {
    // Its classes carry its own icon; its box and colour are what make ours
    // look like one of the row.
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' }, document.querySelector('video'));
    const btn = document.querySelector<HTMLElement>('.bt-subs-button')!;
    expect(btn.className).toBe('bt-subs-button');
    expect(btn.style.width).toBe('36px');
    expect(btn.style.height).toBe('36px');
    expect(btn.style.margin).toBe('0px 4px');
    expect(btn.style.color).toBe('rgb(200, 200, 200)');
  });

  it('falls back to the corner when no fullscreen control can be found', () => {
    document.querySelector('.btn--fullscreen')!.remove();
    mountSubsButton(GENERIC, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' }, document.querySelector('video'));
    expect(document.querySelector('.player > .bt-subs-button')).not.toBeNull();
  });

  it('leaves a site without a fallback to wait for its own bar', () => {
    // YouTube's bar is certain; guessing at another would only misplace it.
    const handle = mountSubsButton(YT_BUTTON, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.player' }, document.querySelector('video'));
    expect(handle.mounted).toBe(false);
  });
});

describe('a site with no bar to join', () => {
  const CORNER = { fallback: 'player-corner' as const, width: '40px' };

  it('goes straight to the corner without looking for a control bar', () => {
    // Zoom has a bar, but one whose right-hand group sits out of the flow, so
    // an appended control lands in the middle of it.
    document.body.innerHTML = '<div class="video-js"><div class="vjs-control-bar"></div></div>';
    mountSubsButton(CORNER, { titleOff: 'x', titleOn: 'y', onToggle: vi.fn() }, { player: '.video-js', autohideClass: 'vjs-user-inactive' });
    expect(document.querySelector('.vjs-control-bar > .bt-subs-button')).toBeNull();
    expect(document.querySelector('.video-js > .bt-subs-button')).not.toBeNull();
  });
});
