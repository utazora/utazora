// One AI checks what another one changed: the line below a reply, the menu that picks who checks, and the seal.
import { iconSvg } from './icons.js';
import { escHtml } from './markdown.js';
import { t } from './i18n.js';
import { createActionMenu } from './channel-menu.js';

const LAST = 'ahub_checker_v1';
/** Where the seal will be pressed. Grey, it is one that no longer holds. */
const PLACE = '<svg class="seal-place" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/></svg>';

/** Who checks when you do not say: the room's checker, the one you took last, or an AI of another maker than the author. */
export function pickChecker(agents, author, { room = '', last = '', makerOf = () => '' } = {}) {
  const others = agents.filter((a) => a.id !== author);
  return others.find((a) => a.id === room) || others.find((a) => a.id === last) || others.find((a) => makerOf(a.id) !== makerOf(author)) || others[0] || null;
}

/** What a press on one of these buttons said for you: the first sentence, and the rest for whoever wants to read it. */
export function renderAsked(m, markdown) {
  if (!m.meta?.checks && !m.meta?.fixes) return '';
  const end = m.body.indexOf('. ') + 1;
  return end ? `<details class="msg-asked"><summary>${markdown(m.body.slice(0, end))}</summary>${markdown(m.body.slice(end + 1))}</details>` : '';
}

/** Below a reply: how its check stands, or the button that starts one. `checker` is there when the reply may offer it, `newest` when nothing changed after it. */
export function renderCheck(m, { owner = true, checker = null, newest = true, nameOf = (id) => id, seal = '', nowMs = Date.now() } = {}) {
  const seq = Number(m.seq), { check, verdict } = m.meta || {};
  if (m.deleted_at) return '';
  const row = (cls, html) => `<div class="check-row ${cls}" role="group" aria-label="${t('Check of this reply')}">${html}</div>`;
  const press = (attrs, label) => `<button type="button" class="btn-secondary btn-xs" ${attrs}>${label}</button>`;
  if (verdict?.state === 'changes' && !verdict.fix && owner && verdict.author) {
    return row('', press(`data-check-fix="${seq}"`, t('Let {name} fix it', { name: escHtml(nameOf(verdict.author)) })));
  }
  if (!check) {
    if (!owner || !checker) return '';
    const more = t('Choose who checks');
    return row('', `<span class="check-start">${press(`data-check="${seq}" data-checker="${escHtml(checker.id)}"`, t('Have {name} check it', { name: escHtml(checker.name) }))}` +
      `<button type="button" class="btn-secondary btn-xs check-more" data-check-menu="${seq}" aria-haspopup="menu" aria-label="${more}" title="${more}">${iconSvg('chevronDown')}</button></span>`);
  }
  const name = escHtml(nameOf(check.by));
  const said = (text) => (check.answer ? `<button type="button" class="check-said" data-jump-seq="${Number(check.answer)}" data-jump-ch="${escHtml(m.channel)}">${text}</button>` : `<span>${text}</span>`);
  const again = owner && newest ? press(`data-check="${seq}" data-checker="${escHtml(check.by)}"`, t('Check again')) : '';
  if (check.state === 'asked') return row('is-asked', `${PLACE}<span>${t('{name} is checking it', { name })}</span>`);
  if (check.state === 'ready' && !check.stale) return row(`is-ready${Math.abs(nowMs - Date.parse(check.at)) < 4000 ? ' is-fresh' : ''}`, `${seal}${said(t('Checked by {name}', { name }))}`);
  if (check.state === 'ready') return row('is-stale', `${seal}${said(t('Changed since {name} checked it', { name }))}${again}`);
  if (check.state === 'changes') return row('', said(t('{name} found something to fix', { name })));
  if (check.state === 'failed') return row('', `${said(t('{name} could not check it', { name }))}${again}`);
  return row('', said(t('{name} has answered', { name })));
}

/** `request(method, route, body)`, `checkerFor(m)`, `othersFor(m)`, `roomOf(name)`, `setChecker(channel, id)`, `find(seq)`, `shown()` => messages on screen. */
export function bindChecks({ request, checkerFor, othersFor, roomOf, setChecker, find, shown, isOwner, notify, storage = window.localStorage }) {
  const menu = createActionMenu();
  const busy = new Set();
  async function run(b, job) {
    const key = b.dataset.check || b.dataset.checkFix || b.dataset.checkAlways;
    if (busy.has(key)) return;
    busy.add(key);
    b.setAttribute('aria-busy', 'true');
    try { await job(); } catch (err) { notify(err.message, 'error'); }
    busy.delete(key);
    b.removeAttribute('aria-busy');
  }
  const ask = (seq, checker) => request('POST', '/api/checks', { seq: Number(seq), checker });

  function choose(b) {
    const m = find(b.dataset.checkMenu);
    const first = m && checkerFor(m);
    if (!first) return;
    const others = othersFor(m), seq = Number(m.seq), always = roomOf(m.channel)?.checker;
    const item = (a) => `<button type="button" role="menuitem" data-check="${seq}" data-checker="${escHtml(a.id)}">${t('Have {name} check it', { name: escHtml(a.name) })}</button>`;
    // Next to its button, the first one is already there.
    const more = [...(b.closest('.check-start') ? [] : [first]), ...others.filter((a) => a.id !== first.id)].map(item).join('');
    menu.el.innerHTML = `${more ? `${more}<div class="channel-menu-sep" role="separator"></div>` : ''}<button type="button" role="menuitem" data-check-always="${seq}" data-checker="${escHtml(first.id)}">${
        always ? t('Stop checking by itself') : t('{name} always checks in this room', { name: escHtml(first.name) })}</button>`;
    // Opened from the "…" menu, which has closed by now: this one takes its place.
    const anchor = b.closest('[popover]') ? document.querySelector(`.msg-card [data-msg-menu="${seq}"]`) : b;
    menu.open(anchor || b, t('Choose who checks'));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-check], [data-check-menu], [data-check-fix], [data-check-always]');
    if (!b || !isOwner()) return;
    if (b.dataset.checkMenu) return choose(b);
    if (b.dataset.checkFix) return run(b, () => request('POST', '/api/checks/fix', { seq: Number(b.dataset.checkFix) }));
    if (b.dataset.check) {
      return run(b, async () => {
        await ask(b.dataset.check, b.dataset.checker);
        storage.setItem(LAST, b.dataset.checker);
      });
    }
    const m = find(b.dataset.checkAlways);
    if (!m) return;
    const on = !roomOf(m.channel)?.checker;
    run(b, async () => {
      await setChecker(m.channel, on ? b.dataset.checker : '');
      notify(on ? t('From now on every change in this room is checked. The room settings turn it off.') : t('Changes in this room are no longer checked by themselves.'), 'success');
      if (on && Number(m.meta?.diff_files) > 0 && !m.meta.check) await ask(m.seq, b.dataset.checker);
    });
  });

  return {
    last: () => storage.getItem(LAST) || '',
    /** Files also change without an AI. A room that shows a seal asks whether it still holds. */
    refresh() {
      if (!isOwner()) return;
      for (const channel of new Set(shown().filter((m) => m.meta?.check?.state === 'ready' && !m.meta.check.stale).map((m) => m.channel))) {
        request('POST', '/api/checks/refresh', { channel }).catch(() => {});
      }
    },
  };
}
