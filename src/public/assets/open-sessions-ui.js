// Rows in Needs You for AI windows outside the room, and the answers given there.
import { api, showToast } from './api.js';
import { t } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml, renderMarkdown } from './markdown.js';
import { approvalTitle, formatRelativeTime, nyItem, nyText } from './views.js';

const MARK = { claude: 'ai-claude', codex: 'ai-codex' };
const act = (cls, attrs, label, busy) => `<button type="button" class="${cls} btn-xs" ${attrs}${busy ? ' disabled' : ''}>${label}</button>`;

/** What was typed or picked stays when the list is drawn again: Map of `${row id}:${question}` to a text. */
function questionHtml(id, q, i, drafts) {
  const said = drafts?.get(`${id}:${i}`) || '';
  const picked = q.multiSelect ? said.split(', ') : [said];
  const options = q.options.length ? `<div class="qa-options-row">${q.options.map((o) => {
    const on = picked.includes(o.label);
    return `<button type="button" class="qa-opt-chip${on ? ' active' : ''}" data-os-pick="${escHtml(o.label)}" aria-pressed="${on}"${o.description ? ` title="${escHtml(o.description)}"` : ''}>${escHtml(o.label)}</button>`;
  }).join('')}</div>` : '';
  return `<li class="qa-question-item" data-os-q="${i}" data-multi="${q.multiSelect ? '1' : ''}"><div class="qa-question-text">${escHtml(q.question)}</div>${options}` +
    `<input type="text" class="field-input compact qa-answer-input" data-os-input="${i}" value="${escHtml(said)}" placeholder="${options ? t('Or type your answer…') : t('Your answer…')}" aria-label="${escHtml(q.question)}" maxlength="4000" /></li>`;
}

/** One window that waits. `kind` is permission, plan or question (answered here), window (only there) or said (a reply that ended with a question). */
export function openSessionItem(s, { drafts = null, busyIds = null } = {}) {
  const id = escHtml(s.id), busy = Boolean(busyIds?.has(`open:${s.id}`));
  const name = `<strong>${escHtml(s.app)}</strong>`;
  const meta = [s.folder, s.name && s.name !== s.folder ? s.name : '', s.at && formatRelativeTime(s.at)].filter(Boolean).map((m) => escHtml(m)).join(' · ');
  const row = (title, body, actions, cls = '') => nyItem(`ny-window-item${cls}`, `data-ny-window="${id}"`, { title: `${iconSvg(MARK[s.provider] || 'terminal')}${title}`, meta, body, actions });
  const answers = (no, yes) => act(no === t('Deny') ? 'btn-danger' : 'btn-secondary', `data-os-answer="deny"`, no, busy) + act('btn-primary', `data-os-answer="allow"`, yes, busy);
  if (s.kind === 'permission') {
    const what = s.input.command || s.input.file_path || s.input.url;
    return row(approvalTitle({ tool_name: s.tool_name, input: s.input, protected: s.protected }, name),
      `${what ? `<pre class="approval-what">${escHtml(what)}</pre>` : ''}${nyText(s.input.description)}`, answers(t('Deny'), t('Allow once')), s.protected ? ' is-protected' : '');
  }
  if (s.kind === 'question') {
    return row(t('{name} has a question for you', { name }), `<ul class="approval-questions qa-interactive-list">${s.questions.map((q, i) => questionHtml(s.id, q, i, drafts)).join('')}</ul>`,
      answers(t('Dismiss'), t('Submit answer')), ' is-tall');
  }
  if (s.kind === 'plan') {
    return row(t('{name} has a plan for you to approve', { name }), s.plan ? `<div class="approval-plan msg-body">${renderMarkdown(s.plan)}</div>` : '', answers(t('Deny'), t('Approve plan')), ' is-tall');
  }
  if (s.kind === 'said') {
    return row(t('{name} asked you', { name }), `<div class="ny-window-asked">${renderMarkdown(s.question)}</div>`,
      act('btn-secondary', 'data-os-later="1"', t('Not now'), busy) + act('btn-primary', `data-os-continue="${escHtml(s.key)}"`, t('Answer here'), busy));
  }
  return row(t('{name} waits for you in its window', { name }), '', s.can_turn_on ? act('btn-secondary', 'data-os-turn-on="1"', t('Answer here next time'), busy) : '');
}

/** An answer that stays with the project says so once, with the way out next to it. */
export function toldKept(ids) {
  if (!ids?.length) return;
  showToast(t('Kept for this project, so you are not asked again.'), 'success', 9000, {
    label: t('Only this time'), run: () => Promise.all(ids.map((id) => api(`/api/memory/${Number(id)}`, { method: 'DELETE' }))).catch((err) => showToast(err.message, 'error')),
  });
}

/** @param host { box, drafts, run: (busyKey, fn, texts) => Promise, reload, continued, workspace } */
export function bindOpenSessions(host) {
  const rowOf = (el) => el.closest('[data-ny-window]');
  const inputOf = (el) => el.closest('[data-os-q]').querySelector('[data-os-input]');
  const keep = (input) => host.drafts.set(`${rowOf(input).dataset.nyWindow}:${input.dataset.osInput}`, input.value);
  const send = (row, decision) => {
    const id = row.dataset.nyWindow, inputs = [...row.querySelectorAll('[data-os-input]')], answers = inputs.map((i) => i.value.trim());
    const open = decision === 'allow' && inputs.find((i) => !i.value.trim());
    if (open) return open.focus();
    return host.run(`open:${id}`, async () => {
      try {
        toldKept((await api('/api/open-sessions/answer', { method: 'POST', body: JSON.stringify({ id, decision, ...(inputs.length && decision === 'allow' ? { answers } : {}) }) })).kept_answers);
      } catch (err) {
        throw err.status === 409 ? new Error(t('That was answered in its own window already.')) : err;
      } finally { await host.reload(); }
      for (const i of inputs.keys()) host.drafts.delete(`${id}:${i}`);
    }, { okMsg: decision === 'deny' ? t('Denied') : inputs.length ? t('Answer sent') : t('Allowed once'), errMsg: t('Could not answer the request'), variant: decision === 'deny' ? 'info' : 'success', duration: 2200 });
  };
  host.box.addEventListener('input', (e) => {
    const input = e.target.closest?.('[data-os-input]');
    if (!input) return;
    keep(input);
    for (const b of input.closest('[data-os-q]').querySelectorAll('[data-os-pick]')) mark(b, false);
  });
  host.box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.target.closest?.('[data-os-input]')) { e.preventDefault(); send(rowOf(e.target), 'allow'); }
  });
  const mark = (b, on) => { b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on); };
  return [
    ['[data-os-pick]', (b) => {
      const q = b.closest('[data-os-q]'), all = [...q.querySelectorAll('[data-os-pick]')], on = b.getAttribute('aria-pressed') !== 'true';
      if (!q.dataset.multi) all.forEach((one) => mark(one, false));
      mark(b, on);
      const input = inputOf(b);
      input.value = all.filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.dataset.osPick).join(', ');
      keep(input);
    }],
    ['[data-os-answer]', (b) => send(rowOf(b), b.dataset.osAnswer)],
    ['[data-os-later]', (b) => { const id = rowOf(b).dataset.nyWindow; return host.run(`open:${id}`, async () => { await api('/api/open-sessions/later', { method: 'POST', body: JSON.stringify({ id }) }); await host.reload(); }, { errMsg: t('Could not answer the request') }); }],
    ['[data-os-continue]', (b) => {
      const id = rowOf(b).dataset.nyWindow;
      return host.run(`open:${id}`, async () => {
        const { channel, agent } = await api('/api/past-sessions/continue', { method: 'POST', body: JSON.stringify({ key: b.dataset.osContinue, workspace_id: host.workspace() }) });
        await api('/api/open-sessions/later', { method: 'POST', body: JSON.stringify({ id }) }).catch(() => {});
        await host.continued(channel, agent);
      }, { errMsg: t('Could not open that conversation') });
    }],
    ['[data-os-turn-on]', (b) => host.run(`open:${rowOf(b).dataset.nyWindow}`, async () => {
      await api('/api/setup/hooks', { method: 'POST', body: JSON.stringify({ client: 'claude-code', action: 'install', only: 'answers' }) });
      await host.reload();
    }, { okMsg: t('On. Claude Code’s next question shows up here too.'), errMsg: t('The settings file was not changed.'), duration: 4200 })],
  ];
}
