// A chat follows its newest post until somebody scrolls away from there.

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
let keyAt = -Infinity;
window.addEventListener('keydown', (e) => { if (SCROLL_KEYS.has(e.key) && !e.target.matches?.('input, textarea')) keyAt = performance.now(); }, true);

/** `behind()`: posts have arrived below the view, so its end is not where somebody reads. */
export function createFollower(pane, behind = () => false) {
  let end = -9, size = '', following = false, handAt = -Infinity;
  for (const kind of ['wheel', 'touchmove', 'pointerdown']) pane.addEventListener(kind, () => { handAt = performance.now(); }, { passive: true });
  const endNow = () => pane.scrollHeight - pane.clientHeight;
  const sizeNow = () => `${pane.clientWidth} ${pane.clientHeight} ${pane.scrollHeight}`;
  const atEnd = () => endNow() - pane.scrollTop <= 2;
  const mark = (on) => { following = on; pane.classList.toggle('is-following', on); };

  // Asked before a change, or after one that has not been settled yet.
  function follows() {
    if (atEnd()) return true;
    if (behind()) return false;
    // A line that goes away for a moment lets the browser move the view up. That is nobody scrolling back.
    return Math.abs(end - pane.scrollTop) <= 2 || (following && sizeNow() !== size && performance.now() - Math.max(handAt, keyAt) > 300);
  }
  function settle(follow) {
    if (!pane.clientHeight) return; // Behind another view a room still gets posts, but has no size.
    mark(follow);
    size = sizeNow();
    end = endNow();
    if (follow) pane.scrollTop = end;
  }
  /** After a scroll event. True at the end. */
  function scrolled() {
    if (atEnd()) { end = endNow(); size = sizeNow(); mark(true); return true; }
    if (follows()) { settle(true); return true; }
    mark(false);
    return false;
  }
  return { follows, settle, scrolled };
}
