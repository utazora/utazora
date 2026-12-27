// What the buttons inside a reply do: unfold long code, show the source of a diagram, load a picture from another site.
import { t } from './i18n.js';
import { allowImage, imageHtml, renderCodeBlock, setBlockOpen } from './markdown.js';

const toNode = (html) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content.firstElementChild;
};

/** Draws one block again, opened or closed. The next drawing of the whole message gives the same block. */
function toggleBlock(button, open) {
  const block = button.closest('.code-block-wrap');
  setBlockOpen(block.dataset.block, open);
  const next = toNode(renderCodeBlock(block.dataset.info, block.querySelector('pre code').textContent));
  block.replaceWith(next);
  const again = next.querySelector(button.hasAttribute('data-code-more') ? '[data-code-more]' : '[data-diagram-source]');
  again?.focus({ preventScroll: true });
  // Closing a long block would leave the reader far below it.
  if (!open && next.getBoundingClientRect().bottom < 60) next.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}

function showImage(button) {
  const { showImage: url, imageAlt: alt } = button.dataset;
  allowImage(url);
  button.replaceWith(toNode(imageHtml(url, alt)));
}

/** The frame cannot know how big its picture is, so it gets the size as soon as the picture is there. */
function fitImage(frame) {
  if (!frame.contentDocument) return frame.classList.add('is-ready');
  const img = frame.contentDocument.images[0];
  if (!img?.naturalWidth) {
    const note = document.createElement('span');
    note.className = 'md-image-failed';
    note.textContent = t('This image could not be loaded.');
    return frame.replaceWith(note);
  }
  const ratio = img.naturalWidth / img.naturalHeight;
  frame.style.width = `${Math.round(Math.min(img.naturalWidth, 460 * ratio))}px`;
  frame.style.aspectRatio = String(ratio);
  frame.classList.add('is-ready');
}

document.addEventListener('load', (e) => { if (e.target.matches?.('.md-image-frame')) fitImage(e.target); }, true);

/** For delegate(). `settle` runs after a block changed its height. */
export const replyHandlers = (settle = () => {}) => ({
  '[data-code-more]': (b) => { toggleBlock(b, b.getAttribute('aria-expanded') !== 'true'); settle(); },
  '[data-diagram-source]': (b) => { toggleBlock(b, b.getAttribute('aria-pressed') !== 'true'); settle(); },
  '[data-show-image]': showImage,
});
