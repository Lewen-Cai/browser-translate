import { describe, it, expect, beforeEach } from 'vitest';
import { findControls } from './controlBar';

/** jsdom lays nothing out; give an element the box a browser would. */
function place(el: Element, left: number, top: number, width: number, height: number): void {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
}

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/**
 * A player of no known make: the video, and a bar along the bottom of the
 * picture whose last control is fullscreen.
 */
function player(fullscreen: string, barStyle = ''): void {
  document.body.innerHTML =
    '<div class="stage" style="position:relative">' +
    '<div class="media"><video></video></div>' +
    `<div class="bar" style="${barStyle}"><button class="play"></button>${fullscreen}</div>` +
    '</div>';
  place($('video'), 0, 0, 800, 450);
  place($('.bar'), 0, 410, 800, 40);
  for (const [i, button] of [...document.querySelectorAll('.bar > *')].entries()) {
    place(button, 10 + i * 750, 410, 40, 40);
  }
}

describe('findControls', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('finds the bar by a fullscreen control named in its class', () => {
    player('<button class="ctl ctl--fullscreen"></button>');
    const found = findControls($('video'));
    expect(found?.fullscreen).toBe($('.ctl--fullscreen'));
    expect(found?.row).toBe($('.bar'));
  });

  it('finds it by a label, in the languages players are written in', () => {
    player('<div role="button" aria-label="全屏"></div>');
    expect(findControls($('video'))?.fullscreen).toBe($('[aria-label="全屏"]'));
    player('<button title="Full screen"></button>');
    expect(findControls($('video'))?.fullscreen).toBe($('[title="Full screen"]'));
  });

  it('gives the positioned element holding both the video and the bar', () => {
    // The overlay goes there, so it can measure the bar it has to stay clear of.
    player('<button class="fullscreen"></button>');
    expect(findControls($('video'))?.player).toBe($('.stage'));
  });

  it('gives no holder rather than one it would have to position itself', () => {
    player('<button class="fullscreen"></button>');
    $('.stage').style.position = 'static';
    const found = findControls($('video'));
    expect(found?.fullscreen).toBe($('.fullscreen'));
    expect(found?.player).toBeNull();
  });

  it('ignores a fullscreen control that belongs to another video', () => {
    // Two videos side by side, each with its own bar.
    player('<button class="fullscreen"></button>');
    place($('.fullscreen'), 1200, 410, 40, 40);
    expect(findControls($('video'))).toBeNull();
  });

  it('ignores a fullscreen control placed over the bar rather than in it', () => {
    // A row laid out that way would put ours wherever its flow lands.
    player('<button class="fullscreen" style="position:absolute"></button>');
    expect(findControls($('video'))).toBeNull();
  });

  it('ignores one that is not laid out, such as an item in a closed menu', () => {
    player('<button class="fullscreen"></button>');
    place($('.fullscreen'), 0, 0, 0, 0);
    expect(findControls($('video'))).toBeNull();
  });

  it('finds nothing on a player without a fullscreen control', () => {
    player('<button class="volume"></button>');
    expect(findControls($('video'))).toBeNull();
  });
});
