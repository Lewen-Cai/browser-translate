/**
 * Finding the control bar of a player we have no adapter for.
 *
 * Players name their bars every which way, but nearly all of them have a
 * fullscreen control, and nearly all of them say so somewhere a page can read
 * — a class, an `aria-label`, a title — because screen readers and their own
 * stylesheets need it to. That control sits in the bar, at the bottom of the
 * picture; the row it sits in is where our button belongs, right beside it,
 * which is where the known players get it too.
 *
 * Everything here is a guess that has to prove itself: the control must sit
 * on the bottom part of the picture, and in the flow of its row, or it is not
 * used and the button goes in the corner of the picture as before.
 */

/** "Fullscreen" as classes and labels write it, in the interface languages. */
const FULLSCREEN =
  /full[\s_-]?screen|全屏|全螢幕|全畫面|全画面|plein[\s-]écran|vollbild|pantalla completa|tela cheia|schermo intero|полноэкранн|전체\s?화면|layar penuh|tam ekran|toàn màn hình/i;

/** How far above the video to look for the player that holds the controls. */
const MAX_DEPTH = 6;

/** A bar drawn just under the picture rather than over it still counts. */
const BELOW_PICTURE_PX = 64;

export interface FoundControls {
  /** The player's fullscreen control. Ours goes immediately before it. */
  fullscreen: HTMLElement;
  /** The row the fullscreen control sits in. */
  row: HTMLElement;
  /**
   * The nearest positioned element holding both the video and the controls,
   * or null when there is none close by. Positioned, because the overlay is
   * placed against it and giving a static element a position would move
   * whatever the page had placed against something further out.
   */
  player: HTMLElement | null;
}

export function findControls(video: HTMLVideoElement): FoundControls | null {
  const picture = video.getBoundingClientRect();
  if (picture.width === 0 || picture.height === 0) return null;
  let scope = video.parentElement;
  for (let depth = 0; scope && scope !== document.body && depth < MAX_DEPTH; depth++) {
    for (const el of scope.querySelectorAll<HTMLElement>('button, [role="button"]')) {
      if (!namesFullscreen(el) || !sitsOnPicture(el, picture) || !inFlow(el)) continue;
      const row = el.parentElement;
      if (!row) continue;
      return { fullscreen: el, row, player: positionedHolder(video, el) };
    }
    scope = scope.parentElement;
  }
  return null;
}

function namesFullscreen(el: HTMLElement): boolean {
  const said = [
    typeof el.className === 'string' ? el.className : '',
    el.id,
    el.title,
    el.getAttribute('aria-label'),
    el.getAttribute('data-title'),
    el.getAttribute('data-tooltip'),
    el.getAttribute('data-plyr'),
  ].join(' ');
  return FULLSCREEN.test(said);
}

/**
 * On the lower half of this video, or just under it. A page with two videos
 * often has two fullscreen controls; this keeps us to the one that belongs to
 * the video being translated.
 */
function sitsOnPicture(el: HTMLElement, picture: DOMRect): boolean {
  const box = el.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return x >= picture.left && x <= picture.right
    && y >= picture.top + picture.height / 2 && y <= picture.bottom + BELOW_PICTURE_PX;
}

/**
 * Laid out in its row rather than placed on top of it. A control positioned on
 * its own would leave ours to land wherever the row's flow puts it — in the
 * middle of the bar, as on one player whose right-hand group is laid out that
 * way.
 */
function inFlow(el: HTMLElement): boolean {
  const position = getComputedStyle(el).position;
  return position !== 'absolute' && position !== 'fixed';
}

function positionedHolder(video: HTMLElement, control: HTMLElement): HTMLElement | null {
  for (let el = video.parentElement, depth = 0; el && el !== document.body && depth < MAX_DEPTH; el = el.parentElement, depth++) {
    if (el.contains(control) && getComputedStyle(el).position !== 'static') return el;
  }
  return null;
}
