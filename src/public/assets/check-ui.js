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

/** What a press on one of these buttons said for you. The room shows how it stands below the reply; the words are in the thread. */
export const isSaidByButton = (m) => Boolean(m.meta?.checks || m.meta?.fixes);

/** What the room leaves out: those words, and an automatic check that found nothing. The seal says it, and both are in the thread. */
export function isQuiet(m, find) {
  if (isSaidByButton(m)) return true;
  const { verdict, managed, status, trigger_seq: trigger } = m.meta || {};
  if (verdict) return Boolean(verdict.auto && verdict.state === 'ready');
  const asked = managed && status === 'done' && trigger && Date.now() - Date.parse(m.created_at) < 15_000 ? find(trigger)?.meta : null;
  return Boolean(asked?.checks && asked.by_itself); // Its verdict follows in a moment.
}

/** In the thread: the button in your language, and what it told the AI for whoever wants to read it. */
export function renderAsked(m, markdown, nameOf = (id) => id) {
  if (!isSaidByButton(m)) return '';
  const name = escHtml(nameOf(m.to?.[0] || m.mentions?.[0] || ''));
  const label = m.meta.fixes ? t('Ask {name} to fix it', { name }) : m.meta.by_itself ? t('{name} checks every change', { name }) : t('Ask {name} to check', { name });
  return `<details class="msg-asked"><summary>${label}</summary>${markdown(m.body)}</details>`;
}

const WORD = /^[\s*_#>]*(?:(?:VERDICT|RESULT)\s*:?[\s*_]*)?(?:READY|CHANGES NEEDED|NOT READY)\b[*_]*[.:,!]*[*_]*(?:[ \t]+[–—-](?=[ \t]))?\s*/i;
/** An answer without the word the room asked for. */
export const withoutVerdict = (m) => (m.meta?.verdict ? String(m.body).replace(WORD, '') : String(m.body || ''));

/** The answer to a check, with its verdict in the words of the person. */
export function renderVerdict(m, markdown) {
  const rest = withoutVerdict(m);
  if (!m.meta?.verdict || rest === m.body) return '';
  const word = { ready: t('Looks good'), changes: t('Needs changes') }[m.meta.verdict.state];
  return (word ? `<p class="verdict-word">${word}</p>` : '') + (rest ? markdown(rest) : '') || markdown(m.body);
}

/** Which message a verdict or a fix is about: its thread often starts with another one. */
export function aboutOf(m, find) {
  const asked = m.meta?.trigger_seq ? find(m.meta.trigger_seq)?.meta : null;
  const seq = m.meta?.verdict?.of || asked?.checks || asked?.fixes?.seq;
  return (seq && find(seq)) || null;
}

/** States of a check that ended without a verdict. */
export const isUnclear = (check) => ['failed', 'stopped', 'edited', 'answered'].includes(check?.state);

/** Below a reply: how its check stands, or the button that starts one. `checker` is there when the reply may offer it, `newest` when nothing changed after it. */
export function renderCheck(m, { owner = true, checker = null, newest = true, nameOf = (id) => id, seal = '', nowMs = Date.now() } = {}) {
  const seq = Number(m.seq), { check, verdict } = m.meta || {};
  if (m.deleted_at) return '';
  const row = (cls, html) => `<div class="reply-check ${cls}" role="group" aria-label="${t('Check of this reply')}">${html}</div>`;
  const press = (attrs, label) => `<button type="button" class="btn-secondary btn-xs" ${attrs}>${label}</button>`;
  // Nothing to jump to yet: the thread has the question and shows whether it has arrived.
  const working = (text) => `<button type="button" class="check-said" data-open-thread="${Number(m.reply_to || seq)}">${text}</button>`;
  if (verdict?.state === 'changes' && verdict.author && !verdict.reply) {
    const author = escHtml(nameOf(verdict.author));
    if (verdict.fix) return row('', working(t('{name} is fixing it', { name: author })));
    return owner ? row('', press(`data-check-fix="${seq}"`, t('Ask {name} to fix it', { name: author }))) : '';
  }
  const more = t('Choose who checks');
  const start = owner && checker ? `<span class="check-start">${press(`data-check="${seq}" data-checker="${escHtml(checker.id)}"`, t('Ask {name} to check', { name: escHtml(checker.name) }))}` +
    `<button type="button" class="btn-secondary btn-xs check-more" data-check-menu="${seq}" aria-haspopup="menu" aria-label="${more}" title="${more}">${iconSvg('chevronDown')}</button></span>` : '';
  if (!check) return start && row('', start);
  const name = escHtml(nameOf(check.by)), author = escHtml(nameOf(m.sender));
  const said = (text, at = check.answer) => (at ? `<button type="button" class="check-said" data-jump-seq="${Number(at)}" data-jump-ch="${escHtml(m.channel)}">${text}</button>` : `<span>${text}</span>`);
  const again = owner && newest ? press(`data-check="${seq}" data-checker="${escHtml(check.by)}"`, t('Check again')) : '';
  switch (check.state) {
    case 'asked': return row('is-asked', `${PLACE}${working(t('{name} is checking it', { name }))}`);
    case 'ready':
      if (!check.stale) return row(`is-ready${Math.abs(nowMs - Date.parse(check.at)) < 4000 ? ' is-fresh' : ''}`, `${seal}${said(t('Checked by {name}', { name }))}`);
      if (newest) return row('is-stale', `${seal}${said(t('Files changed after this check'))}${again}`);
      return row('is-stale', `<button type="button" class="check-said" data-jump-seq="${Number(check.answer)}" data-jump-ch="${escHtml(m.channel)}" title="${t('Files changed after this check')}" aria-label="${t('Files changed after this check')}">${seal}</button>`); // The newer change has a line of its own.
    case 'changes':
      if (check.reply) return row('', said(check.fixed ? t('Fixed') : t('{name} has answered', { name: author }), check.reply));
      return row('', said(t('{name} found something to fix', { name })));
    case 'stopped': return row('', `${(check.answer ? said : working)(t('Check stopped'))}${start}`);
    case 'failed': return row('', `${(check.answer ? said : working)(t('{name} could not check it', { name }))}${start}`);
    case 'edited': return row('', `${said(t('{name} changed files itself', { name }))}${start}`);
    default: return row('', `${said(t('{name} gave no clear answer', { name }))}${start}`);
  }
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
    const item = (a) => `<button type="button" role="menuitem" data-check="${seq}" data-checker="${escHtml(a.id)}">${t('Ask {name} to check', { name: escHtml(a.name) })}</button>`;
    // Next to its button, the first one is already there.
    const more = [...(b.closest('.check-start') ? [] : [first]), ...others.filter((a) => a.id !== first.id)].map(item).join('');
    menu.el.innerHTML = `${more ? `${more}<div class="channel-menu-sep" role="separator"></div>` : ''}<button type="button" role="menuitem" data-check-always="${seq}" data-checker="${escHtml(first.id)}">${
        always ? t('Stop automatic checks') : t('Always check with {name}', { name: escHtml(first.name) })}</button>`;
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
      notify(on ? t('{name} now checks every change here.', { name: othersFor(m).find((a) => a.id === b.dataset.checker)?.name || b.dataset.checker }) : t('Automatic checks are off.'), 'success');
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
