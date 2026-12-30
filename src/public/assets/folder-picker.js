import { api } from './api.js';
import { escHtml } from './escape.js';
import { t, tn } from './i18n.js';
import { iconSvg } from './icons.js';

/** The rows of one folder: up, what other AI apps worked in, and the folders inside. */
export function renderFolderRows(data, recent = []) {
  const row = (path, name, more = '', cls = '') => `<button type="button" class="fv-row is-folder${cls}" data-folder="${escHtml(path)}"${more ? ` title="${escHtml(path)}"` : ''}>${iconSvg(cls ? 'chevronLeft' : 'folder')}<span class="fv-row-name">${escHtml(name)}</span>${more ? `<span class="fv-row-folder">${escHtml(more)}</span>` : ''}</button>`;
  if (data.missing) return `<p class="fv-empty">${data.creatable ? t('There is no folder with this name yet.') : t('This folder is not there.')}</p>`;
  return `${data.up ? row(data.up, t('Up'), '', ' is-up') : ''}${recent.length ? `<h3 class="fv-group">${t('Recent')}</h3>${recent.map((path) => row(path, path.replace(/[\\/]+$/, '').split(/[\\/]/).pop(), path)).join('')}<h3 class="fv-group">${t('All folders')}</h3>` : ''}
    ${data.folders.map((f) => row(f.path, f.name)).join('')}${data.folders.length ? '' : `<p class="fv-empty">${t('No folders in here.')}</p>`}${data.more ? `<p class="fv-empty">${tn(data.more, 'And {n} more folder. Type its name above.', 'And {n} more folders. Type the name above.')}</p>` : ''}`;
}

/** Real folders to click, below the field for the path. `onAt` hears which folder is open: `{ path, name, missing, creatable }`. */
export function createFolderPicker({ input, box, onAt }) {
  let ticket = 0, typing = 0, at = null, recent = [], home = '';
  async function open(path, { typed = false } = {}) {
    const mine = ++ticket;
    clearTimeout(typing);
    try {
      const data = await api(`/api/folders?path=${encodeURIComponent(path)}`);
      if (mine !== ticket) return;
      at = data;
      home ||= path ? '' : data.path;
      if (!typed) input.value = data.path;
      box.innerHTML = renderFolderRows(data, data.path && data.path === home ? recent : []);
      box.scrollTop = 0;
    } catch (err) {
      if (mine !== ticket) return;
      at = null;
      box.innerHTML = `<p class="fv-empty">${escHtml(err.message)}</p>`;
    }
    onAt(at);
  }
  box.addEventListener('click', (e) => {
    const row = e.target.closest('[data-folder]');
    if (row) open(row.dataset.folder).then(() => box.querySelector('[data-folder]')?.focus({ preventScroll: true }));
  });
  input.addEventListener('input', () => {
    if (box.classList.contains('hidden')) return;
    ++ticket;
    onAt(at = null);
    clearTimeout(typing);
    typing = setTimeout(open, 250, input.value, { typed: true });
  });
  return {
    show(path, folders = []) { recent = folders; box.classList.remove('hidden'); return open(path); },
    hide() { ++ticket; clearTimeout(typing); at = null; box.classList.add('hidden'); box.innerHTML = ''; },
    get shown() { return !box.classList.contains('hidden'); },
    /** The folder to use, made first when it is new. */
    async take() {
      if (!at) await open(input.value, { typed: true });
      if (!at?.path || (at.missing && !at.creatable)) throw new Error(t('This folder is not there.'));
      return at.missing ? (await api('/api/folders', { method: 'POST', body: JSON.stringify({ path: at.path }) })).path : at.path;
    },
  };
}
