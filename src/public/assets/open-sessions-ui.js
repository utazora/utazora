// Rows in Needs You for AI windows outside the room, and the answers given there.
import { api, showToast } from './api.js';
import { t } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml, renderMarkdown } from './markdown.js';
import { approvalTitle, formatRelativeTime, nyDone, nyItem, nyText } from './views.js';

const MARK = { claude: 'ai-claude', codex: 'ai-codex' };
const act = (cls, attrs, label, busy) => `<button type="button" class="${cls} btn-xs" ${attrs}${busy ? ' disabled' : ''}>${label}</button>`;
const LONG = /(?:[^\n]*\n){11}/;
const isLong = (text) => LONG.test(text) || text.length > 700;

/** What was typed, picked or unfolded stays when the list is drawn again: Map of `${row id}:${question}` to a text, with `:pick` to the picked options. */
const picksOf = (drafts, key) => drafts?.get(`${key}:pick`) || [];
const answerOf = (drafts, key) => [picksOf(drafts, key).join(', '), (drafts?.get(key) || '').trim()].filter(Boolean).join('. ');

function questionHtml(id, q, i, drafts, off) {
  const picked = picksOf(drafts, `${id}:${i}`), told = q.options.some((o) => o.description);
  const options = q.options.length ? `<div class="qa-options-row${told ? ' is-told' : ''}">${q.options.map((o) => {
    const on = picked.includes(o.label);
    return `<button type="button" class="qa-opt-chip${on ? ' active' : ''}" data-os-pick="${escHtml(o.label)}" aria-pressed="${on}"${off}>${escHtml(o.label)}${o.description ? `<small>${escHtml(o.description)}</small>` : ''}</button>`;
  }).join('')}</div>` : '';
  return `<li class="qa-question-item" data-os-q="${i}" data-multi="${q.multiSelect ? '1' : ''}"><div class="qa-question-text">${escHtml(q.question)}</div>${options}` +
    `<input type="text" class="field-input compact qa-answer-input" data-os-input="${i}" value="${escHtml(drafts?.get(`${id}:${i}`) || '')}" placeholder="${options ? t('Or type your answer…') : t('Your answer…')}" aria-label="${escHtml(q.question)}" maxlength="4000"${off} /></li>`;
}

/** What a tool would do, whole: the command or file, each other value, and the change line by line. */
function wantsHtml(s, open) {
  const { what = '', more = '', change = [], description } = s.input;
  const lines = (tag, text) => (text ? text.replace(/\n$/, '').split('\n').map((l) => `<${tag}>${escHtml(l) || ' '}</${tag}>`).join('') : '');
  const parts = [what && escHtml(what), more && escHtml(more)].filter(Boolean).join('\n');
  const diff = change.map((c) => lines('del', c.old) + lines('ins', c.new)).join('<hr>');
  const long = isLong([what, more, ...change.flatMap((c) => [c.old, c.new])].join('\n'));
  return `${parts || diff ? `<pre class="approval-what${long && !open ? ' is-folded' : ''}">${parts}${diff}</pre>` : ''}${long ? `<button type="button" class="btn-ghost-xs" data-os-unfold="1" aria-expanded="${open}">${open ? t('Show less') : t('Show all')}</button>` : ''}${nyText(description)}`;
}

/** One window that waits. `kind` is permission, plan or question (answered here), window (only there) or said (a reply that ended with a question). */
export function openSessionItem(s, { drafts = null, busyIds = null } = {}) {
  const id = escHtml(s.id), busy = Boolean(busyIds?.has(`open:${s.id}`)), off = s.done || busy ? ' disabled' : '';
  const name = escHtml(s.app);
  const meta = [s.name && s.name !== s.folder ? s.name : '', s.at && formatRelativeTime(s.at)].filter(Boolean).map((m) => escHtml(m)).join(' · ');
  const row = (title, body, actions, cls = '') => nyItem(`ny-window-item${cls}`, `data-ny-window="${id}"`, {
    title: `${iconSvg(s.protected ? 'shield' : MARK[s.provider] || 'terminal')}${s.folder ? `<strong>${escHtml(s.folder)}</strong> · ` : ''}${title}`, meta, body, actions: s.done ? nyDone(s.done) : actions,
  });
  // Half of something is not enough to say yes to.
  const answers = (no, yes) => act(no === t('Deny') ? 'btn-danger' : 'btn-secondary', `data-os-answer="deny"`, no, busy) + (s.cut ? '' : act('btn-primary', `data-os-answer="allow"`, yes, busy));
  const cut = s.cut ? nyText(t('This is too long to show here. Read it in its window and answer there.')) : '';
  if (s.kind === 'permission') {
    return row(approvalTitle({ tool_name: s.tool_name, input: { [{ command: 'command', file: 'file_path' }[s.input.kind] || 'url']: s.input.what }, protected: s.protected }, name),
      wantsHtml(s, Boolean(drafts?.get(`${s.id}:open`))) + cut, answers(t('Deny'), t('Allow once')), s.protected ? ' is-protected' : '');
  }
  if (s.kind === 'question') {
    return row(t('{name} has a question for you', { name }), `<ul class="approval-questions qa-interactive-list">${s.questions.map((q, i) => questionHtml(s.id, q, i, drafts, off)).join('')}</ul>`,
      answers(t('Skip question'), t('Submit answer')), ' is-tall');
  }
  if (s.kind === 'plan') {
    return row(t('{name} has a plan for you to approve', { name }), (s.plan ? `<div class="approval-plan msg-body">${renderMarkdown(s.plan)}</div>` : '') + cut, answers(t('Deny'), t('Approve plan')), ' is-tall');
  }
  const later = act('btn-secondary', 'data-os-later="1"', t('Not now'), busy);
  if (s.kind === 'said') {
    return row(t('{name} asked you', { name }), `<div class="ny-window-asked">${renderMarkdown(s.question)}</div>`, later + act('btn-secondary', `data-os-continue="${escHtml(s.key)}"`, t('Open as a room'), busy));
  }
  return row(t('{name} waits for you in its window', { name }), '', later + (s.can_turn_on ? act('btn-secondary', 'data-os-turn-on="1"', t('Answer {name} here from now on', { name }), busy) : ''));
}

const letGo = (ids) => api('/api/kept-answers/undo', { method: 'POST', body: JSON.stringify({ ids }) });

/** An answer that stays with the project says so once, with the way out next to it. */
export function toldKept(ids) {
  if (!ids?.length) return;
  showToast(t('Kept for this project'), 'success', 9000, {
    label: t('Only this time'), run: () => letGo(ids).then(() => showToast(t('Not kept'), 'info', 2200)).catch((err) => showToast(err.message, 'error')),
  });
}

/** @param host { box, drafts, run: (busyKey, fn, texts) => Promise, reload, continued, workspace, answered: (id, done) => void, redraw } */
export function bindOpenSessions(host) {
  const rowOf = (el) => el.closest('[data-ny-window]');
  const keyOf = (el) => `${rowOf(el).dataset.nyWindow}:${el.closest('[data-os-q]').dataset.osQ}`;
  const sending = new Set();
  const send = async (row, decision) => {
    const id = row.dataset.nyWindow, inputs = [...row.querySelectorAll('[data-os-input]')], answers = inputs.map((_el, i) => answerOf(host.drafts, `${id}:${i}`));
    const open = decision === 'allow' && inputs.find((_el, i) => !answers[i]);
    if (open) return open.focus();
    if (sending.has(id)) return undefined;
    sending.add(id);
    const plan = Boolean(row.querySelector('.approval-plan')), yes = decision === 'allow';
    return host.run(`open:${id}`, async () => {
      try {
        const { kept_answers: kept } = await api('/api/open-sessions/answer', { method: 'POST', body: JSON.stringify({ id, decision, ...(inputs.length && yes ? { answers } : {}) }) });
        host.answered(id, { yes, kept, text: inputs.length ? (yes ? t('Answer sent') : t('Skipped')) : !yes ? t('Denied') : plan ? t('Plan approved') : t('Allowed') });
      } catch (err) {
        throw err.status === 409 ? new Error(t('That was answered in its own window already.')) : err;
      } finally { sending.delete(id); await host.reload(); }
    }, { errMsg: t('Could not answer the request') });
  };
  const put = (id, undo) => api('/api/open-sessions/later', { method: 'POST', body: JSON.stringify({ id, ...(undo ? { undo } : {}) }) }).then(host.reload);
  host.box.addEventListener('input', (e) => {
    const input = e.target.closest?.('[data-os-input]');
    if (input) host.drafts.set(keyOf(input), input.value);
  });
  host.box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.target.closest?.('[data-os-input]')) { e.preventDefault(); void send(rowOf(e.target), 'allow'); }
  });
  const mark = (b, on) => { b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on); };
  return [
    ['[data-os-pick]', (b) => {
      const q = b.closest('[data-os-q]'), all = [...q.querySelectorAll('[data-os-pick]')], on = b.getAttribute('aria-pressed') !== 'true';
      if (!q.dataset.multi) all.forEach((one) => mark(one, false));
      mark(b, on);
      host.drafts.set(`${keyOf(b)}:pick`, all.filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.dataset.osPick));
    }],
    ['[data-os-unfold]', (b) => {
      const key = `${rowOf(b).dataset.nyWindow}:open`;
      if (!host.drafts.delete(key)) host.drafts.set(key, true);
      host.redraw();
    }],
    ['[data-os-answer]', (b) => send(rowOf(b), b.dataset.osAnswer)],
    ['[data-os-later]', (b) => {
      const id = rowOf(b).dataset.nyWindow;
      return host.run(`open:${id}`, async () => {
        await put(id);
        showToast(t('Put away'), 'info', 6000, { label: t('Undo'), run: () => put(id, true).catch((err) => showToast(err.message, 'error')) });
      }, { errMsg: t('Could not answer the request') });
    }],
    ['[data-os-continue]', (b) => {
      const id = rowOf(b).dataset.nyWindow;
      // The question stays here until the first message is in that room.
      return host.run(`open:${id}`, async () => {
        const { channel, agent } = await api('/api/past-sessions/continue', { method: 'POST', body: JSON.stringify({ key: b.dataset.osContinue, workspace_id: host.workspace(), asked: id }) });
        await host.continued(channel, agent);
      }, { errMsg: t('Could not open that conversation') });
    }],
    ['[data-os-turn-on]', (b) => {
      const set = (action) => api('/api/setup/hooks', { method: 'POST', body: JSON.stringify({ client: 'claude-code', action, only: 'answers' }) }).then(host.reload);
      return host.run(`open:${rowOf(b).dataset.nyWindow}`, async () => {
        await set('install');
        showToast(t('On. Claude Code’s next question shows up here too.'), 'success', 8000, { label: t('Undo'), run: () => set('uninstall').catch((err) => showToast(err.message, 'error')) });
      }, { errMsg: t('The settings file was not changed.') });
    }],
    ['[data-ny-once]', (b) => host.run('', async () => { await letGo(b.dataset.nyOnce.split(',').map(Number)); host.answered(rowOf(b).dataset.nyWindow, { kept: [] }); }, { errMsg: t('Action failed') })],
  ];
}
