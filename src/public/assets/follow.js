// A chat follows its newest post until somebody scrolls away from there.

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
let handAt = -Infinity, held = false; // The last time a hand could have scrolled, and whether the mouse is still down on a scroll bar.
const hand = () => { handAt = performance.now(); };
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { if (SCROLL_KEYS.has(e.key) && !e.target.matches?.('input, textarea')) hand(); }, true);
  for (const kind of ['pointerup', 'pointercancel', 'pointermove']) window.addEventListener(kind, (e) => { if (!e.buttons) held = false; }, { capture: true, passive: true });
}

/** `behind()`: posts have arrived below the view, so its end is not where somebody reads. */
export function createFollower(pane, behind = () => false) {
  let end = -9, box = '', tall = 0, following = false;
  for (const kind of ['wheel', 'touchmove']) pane.addEventListener(kind, hand, { passive: true });
  pane.addEventListener('pointerdown', () => { hand(); held = true; }, { passive: true });
  const endNow = () => pane.scrollHeight - pane.clientHeight;
  const boxNow = () => `${pane.clientWidth} ${pane.clientHeight}`;
  const remember = () => { end = endNow(); box = boxNow(); tall = pane.scrollHeight; };
  const atEnd = () => endNow() - pane.scrollTop <= 2;
  const mark = (on) => { following = on; pane.classList.toggle('is-following', on); };

  // Asked before a change, or after one that has not been settled yet.
  function follows() {
    if (atEnd()) return true;
    if (behind()) return false;
    // A line that goes away for a moment lets the browser move the view up. That is nobody scrolling back.
    return Math.abs(end - pane.scrollTop) <= 2 || (following && pane.scrollHeight !== tall && boxNow() === box && !held && performance.now() - handAt > 300);
  }
  function settle(follow) {
    if (!pane.clientHeight) return; // Behind another view a room still gets posts, but has no size.
    mark(follow);
    remember();
    if (follow) pane.scrollTop = end;
  }
  /** After a scroll event. True at the end. */
  function scrolled() {
    if (atEnd()) { remember(); mark(true); if (!held) handAt = -Infinity; return true; }
    if (follows()) { settle(true); return true; }
    mark(false);
    return false;
  }
  return { follows, settle, scrolled };
}
