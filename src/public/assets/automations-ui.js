// Memory Profiles (USER.md / MEMORY.md), Routines / Cron Inbox,
// Skills Manager, and Opt-In Telegram Messaging Bridge UI (strict-CSP safe).
import { iconSvg } from './icons.js';
import { escHtml } from './markdown.js';
import { formatRelativeTime } from './views.js';
import { t } from './i18n.js';

export const USER_PROFILE_LIMIT = 1500;
export const WORKSPACE_MEMORY_LIMIT = 2500;

const HOOK_EVENTS = [
  ['on_turn_done', t('When an agent finishes a turn')],
  ['on_proposal', t('When a proposal is posted')],
  ['on_lease_conflict', t('When two agents want the same file')],
  ['on_budget_warn', t('When an agent reaches its spending cap')],
];

const RUN_OK_STATUSES = new Set(['ok', 'done', 'success', 'succeeded', 'completed']);
const DELETABLE_SKILL_SOURCES = new Set(['db', 'sqlite', 'workspace-hub', 'workspace-skill']);
const DAY_NAMES = [t('Sunday'), t('Monday'), t('Tuesday'), t('Wednesday'), t('Thursday'), t('Friday'), t('Saturday')];
/** What a state is called on screen. The code compares the English names. */
const STATE_NAMES = {
  Running: t('Running'), Paused: t('Paused'), 'Scheduler off': t('Scheduler off'), Scheduled: t('Scheduled'),
  Watching: t('Watching'), 'Watch inactive': t('Watch inactive'), Active: t('Active'), Manual: t('Manual'),
};
const RUN_WORDS = { succeeded: t('succeeded'), failed: t('failed'), done: t('done'), running: t('running'), manual: t('manual') };
const runWord = (word) => (Object.hasOwn(RUN_WORDS, word) ? RUN_WORDS[word] : word);
const REPEAT_DAYS = { weekdays: '1-5', daily: '*', monday: '1' };

const optTags = (pairs, selected = '') =>
  pairs.map(([val, lbl]) => `<option value="${escHtml(val)}"${val === selected ? ' selected' : ''}>${escHtml(lbl)}</option>`).join('');
const channelOptions = (channels, selected = '') =>
  optTags((channels || []).filter((c) => !c.archived).map((c) => [c.name, `#${c.display_name || c.name}`]), selected);
const fieldWrap = (labelHtml, controlHtml, { cls = '', attrs = '' } = {}) =>
  `<label class="field-label${cls ? ` ${cls}` : ''}"${attrs}><span>${labelHtml}</span>${controlHtml}</label>`;
const emptyBox = (title, body) => `<div class="empty-state"><h3>${title}</h3><p>${body}</p></div>`;
const entryRow = ({ attrs = '', headLeft, headRight = '', body = '', footLeft = '', footRight = '' }) =>
  `<article class="entry-row"${attrs}>
    <div class="entry-head"><div class="entry-title-group">${headLeft}</div>${headRight ? `<div class="entry-badges">${headRight}</div>` : ''}</div>
    ${body}
    <div class="entry-foot"><div class="entry-meta-items">${footLeft}</div>${footRight ? `<div class="entry-actions">${footRight}</div>` : ''}</div>
  </article>`;

function skillSourceLabel(src) {
  if (src.includes('hermes')) return '~/.hermes';
  if (src.includes('claude')) return '.claude';
  if (src.includes('agents')) return '~/.agents';
  return src === 'db' || src === 'sqlite' ? 'Utazora' : '.agent-hub';
}

/** Render editable USER.md or MEMORY.md profile panel inside #memoryDialog (strict CSP). */
export function renderMemoryProfileEditor({ scope = 'user', content = '', updatedAt = '', diskPath = '', syncDisk = true, saving = false, uiMode = 'full' } = {}) {
  const isUser = scope === 'user';
  const limit = isUser ? USER_PROFILE_LIMIT : WORKSPACE_MEMORY_LIMIT;
  const text = String(content || '');
  const pct = Math.min(100, Math.round((text.length / limit) * 100));
  const meterCls = text.length > limit ? 'is-exceeded' : pct >= 85 ? 'is-warn' : '';
  const heading = isUser ? t('About Me (USER.md)') : uiMode === 'simple' ? t('Project Memory') : t('Project Memory (MEMORY.md)');
  const desc = isUser
    ? t('How you like to work. Each agent reads this when it starts a session, so a change reaches it in its next one.')
    : t('Conventions and notes about this project. Agents read this when they start a session here.');
  const placeholder = isUser
    ? t('e.g. Prefer concise answers with concrete examples. Ask before deleting files. Primary stack: TypeScript, Rust, Node.')
    : t('e.g. Run `npm test` before finishing changes. Database changes need a migration.');
  const es = escHtml(scope);

  return `<form class="memory-profile-form" data-memory-profile-form="${es}">
    <div class="memory-profile-head">
      <div><h3 class="memory-profile-title">${escHtml(heading)}</h3><p class="modal-desc tight">${escHtml(desc)}</p></div>
      <div class="memory-profile-budget">
        <span class="mono-meta" data-profile-count="${es}">${t('{n} / {limit} chars', { n: text.length, limit })}</span>
        <progress class="usage-meter ${meterCls}" data-profile-meter="${es}" value="${pct}" max="100" aria-label="${t('Character budget')}"></progress>
      </div>
    </div>
    <textarea class="field-textarea mono-input memory-profile-ta" name="content" rows="9" maxlength="${limit}" placeholder="${escHtml(placeholder)}" aria-label="${escHtml(heading)}">${escHtml(text)}</textarea>
    <div class="memory-profile-foot">
      <label class="check-row" data-dev-only="1"><input type="checkbox" name="syncDisk" ${syncDisk ? 'checked' : ''} /><span>${t('Also save to {file}', { file: `<code>${escHtml(diskPath || (isUser ? 'USER.md' : '.agent-hub/MEMORY.md'))}</code>` })}</span></label>
      <span class="flex-1"></span>
      ${updatedAt ? `<span class="mono-meta">${t('Saved {when}', { when: escHtml(formatRelativeTime(updatedAt)) })}</span>` : ''}
      <button type="submit" class="btn-primary btn-xs"${saving ? ' disabled' : ''}>${saving ? t('Saving…') : t('Save')}</button>
    </div>
  </form>`;
}

/** Local wall time on the server is the clock used by matchesCron(). */
export function scheduleExpression(repeat, time, custom = '') {
  if (repeat === 'custom') return String(custom).trim();
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  const days = REPEAT_DAYS[repeat];
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || !days) return '';
  return `${Number(m[2])} ${Number(m[1])} * * ${days}`;
}

function scheduleLabel(expr) {
  const text = String(expr || '').trim();
  const m = /^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+(\*|1-5|[0-7])$/.exec(text);
  if (!m) return text || t('No schedule');
  const time = `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}`;
  if (m[3] === '*') return t('Daily at {time}', { time });
  return m[3] === '1-5' ? t('Weekdays at {time}', { time }) : t('{day} at {time}', { day: DAY_NAMES[Number(m[3]) % 7], time });
}

function routineTrigger(a, status) {
  if (a.trigger_type === 'cron') return ['clock', `${scheduleLabel(a.cron_expr)} · ${status?.timeZone || t('Server time')}`, status?.cronActive === false ? 'Scheduler off' : 'Scheduled'];
  if (a.trigger_type === 'file_watch' || a.trigger_type === 'watch') {
    const active = !Array.isArray(status?.watching) || status.watching.includes(a.id);
    return ['file', a.watch_glob || t('All project files'), active ? 'Watching' : 'Watch inactive'];
  }
  if (a.trigger_type === 'hook') return ['plug', HOOK_EVENTS.find(([id]) => id === a.hook_event)?.[1] || a.hook_event || t('Project event'), 'Active'];
  return a.trigger_type === 'webhook' ? ['plug', t('Incoming webhook'), 'Active'] : ['play', t('Run by hand'), 'Manual'];
}

function routineCard(a, channels, status, pending) {
  const review = Boolean(a.schedule_review_required);
  const enabled = !review && a.enabled !== 0 && a.enabled !== false;
  const running = status?.inFlight?.includes(a.id) || pending.has(`run:${a.id}`);
  const [icon, trigger, mode] = routineTrigger(a, status);
  const script = a.action_type === 'command' || a.action_type === 'script';
  const label = running ? 'Running' : !enabled ? 'Paused' : mode;
  const active = ['Running', 'Watching', 'Active', 'Scheduled'].includes(label);
  const dest = channels.find((ch) => ch.name === a.channel)?.display_name || a.channel;
  const sender = script ? t('Command') : a.agent_id ? `@${a.agent_id}` : t('Message');
  const action = String(script ? a.command || '' : a.prompt || '');
  const content = `<div class="routine-prompt${script ? ' mono-meta' : ''}">${escHtml(action)}</div>`;
  const id = escHtml(a.id);
  const dis = pending.has(`change:${a.id}`) ? ' disabled' : '';

  return `<article class="routine-item" data-auto-id="${id}">
    <div class="routine-top"><h3>${escHtml(a.name)}</h3><span class="routine-state${active ? ' is-active' : ''}">${escHtml(STATE_NAMES[label])}</span></div>
    <div class="routine-trigger"${a.cron_expr ? ` title="${escHtml(a.cron_expr)}"` : ''}>${iconSvg(icon)}<span>${escHtml(trigger)}</span></div>
    ${review ? `<p class="routine-note">${t('Paused after upgrade. Review the schedule and action before enabling it. Missed runs will stay skipped.')}</p>` : ''}
    ${enabled && mode === 'Watch inactive' ? `<p class="routine-note">${t('Check the project folder. This file watcher is not running.')}</p>` : ''}
    <div class="routine-body">
      <span class="routine-destination">${escHtml(sender)}${dest ? ` → #${escHtml(dest)}` : ''}${a.worktree ? ` · ${t('Git worktree')}` : ''}</span>
      ${action.length > 300 || action.split('\n').length > 4 ? `<details${review ? ' open' : ''}><summary>${script ? t('View command') : t('View message')}</summary>${content}</details>` : content}
    </div>
    <div class="routine-footer">
      <span>${a.last_run_at ? t('Last run {when}', { when: escHtml(formatRelativeTime(a.last_run_at)) }) : t('No runs yet')}${active && a.next_run_at ? ` · ${t('Next {when}', { when: escHtml(formatRelativeTime(a.next_run_at)) })}` : ''}</span>
      <div class="entry-actions">
        <button type="button" class="btn-secondary btn-xs" data-auto-run="${id}"${running ? ' disabled' : ''}>${iconSvg('play')}<span>${running ? t('Running…') : t('Run now')}</span></button>
        ${a.trigger_type === 'manual' ? ''
          : `<button type="button" class="btn-secondary btn-xs" data-auto-toggle-enabled="${id}" data-enabled="${enabled ? '1' : '0'}"${dis}>` +
            `${enabled ? t('Pause') : review ? t('Enable schedule') : t('Enable')}</button>`}
        <button type="button" class="btn-ghost-danger btn-xs" data-auto-delete="${id}"${running || dis ? ' disabled' : ''}>${t('Delete')}</button>
      </div>
    </div>
  </article>`;
}

function renderRoutineCreateForm(channels, agents, status) {
  const tz = escHtml(status?.timeZone || t('Server time'));
  const chOpts = channelOptions(channels) || `<option value="">${t('Choose an active room')}</option>`;
  const agentOpts = optTags((agents || []).map((a) => [a.config?.id || a.id, `@${a.config?.id || a.id}`]));
  const gridFields = [
    [t('Name'), `<input class="field-input" name="name" type="text" required maxlength="80" placeholder="${t('Morning brief')}" />`],
    [t('When'), `<select class="field-select" name="trigger_type" data-auto-trigger-type="1">${optTags([
      ['manual', t('Only when I run it')], ['cron', t('On a schedule')], ['file_watch', t('When files change')], ['hook', t('On a project event')],
    ])}</select>`],
    [t('Repeat'), `<select class="field-select" name="repeat">${optTags([
      ['weekdays', t('Weekdays')], ['daily', t('Every day')], ['monday', t('Every Monday')], ['custom', t('Custom cron')],
    ])}</select>`, { cls: 'hidden', attrs: ' data-auto-field-cron="1"' }],
    [`${t('Time')} · ${tz}`, '<input class="field-input" name="time" type="time" />', { cls: 'hidden', attrs: ' data-auto-field-time="1"' }],
    [`${t('Cron expression')} · ${tz}`, '<input class="field-input mono-input" name="cron_expr" type="text" placeholder="0 9 * * 1-5" maxlength="120" />', { cls: 'hidden', attrs: ' data-auto-field-custom="1"' }],
    [t('Files to watch'), '<input class="field-input mono-input" name="watch_glob" type="text" placeholder="src/**/*.mjs" />', { cls: 'hidden', attrs: ' data-auto-field-watch="1"' }],
    [t('Event'), `<select class="field-select" name="hook_event">${optTags(HOOK_EVENTS)}</select>`, { cls: 'hidden', attrs: ' data-auto-field-hook="1"' }],
    [t('Action'), `<select class="field-select" name="action_type" data-auto-action-type="1">${optTags([['agent', t('Send a message')], ['command', t('Run a command')]])}</select>`],
    [t('Post in'), `<select class="field-select" name="channel" required>${chOpts}</select>`],
    [t('Notify'), `<select class="field-select" name="agent_id"><option value="">${t('Use @mentions')}</option>${agentOpts}</select>`, { attrs: ' data-auto-field-agent="1"' }],
  ];
  return `<form class="create-panel" data-auto-create-form="1" autocomplete="off">
    <div class="form-grid two-col">${gridFields.map(([l, c, o]) => fieldWrap(l, c, o)).join('')}</div>
    ${fieldWrap(t('Prompt'), `<textarea class="field-textarea" name="prompt" rows="2" required maxlength="32000" placeholder="${t('Summarize overnight changes and flag failing checks.')}"></textarea>`, { attrs: ' data-auto-field-prompt="1"' })}
    ${fieldWrap(t('Shell command'), '<input class="field-input mono-input" name="command" type="text" maxlength="4096" placeholder="npm test" />', { cls: 'hidden', attrs: ' data-auto-field-command="1"' })}
    <div class="form-actions">
      <label class="check-row"><input type="checkbox" name="worktree" /><span>${t('Create a separate Git worktree')}</span></label>
      <span class="flex-1"></span>
      <button type="button" class="btn-secondary btn-sm" data-auto-toggle-form="0">${t('Cancel')}</button>
      <button type="submit" class="btn-primary btn-sm">${t('Create Routine')}</button>
    </div>
  </form>`;
}

function renderRunRow(r, byId) {
  const parent = byId.get(r.automation_id);
  const stNorm = String(r.status || '').toLowerCase();
  const statusCls = RUN_OK_STATUSES.has(stNorm) ? 'st-active' : stNorm === 'running' ? 'st-working' : 'sev-high';
  const output = String(r.output || '').trim();
  const error = String(r.error || '').trim();
  const channel = r.channel || parent?.channel || '';
  const jumpSeqBtn = r.message_seq
    ? `<button type="button" class="tag-pill clickable" data-jump-seq="${Number(r.message_seq)}" ` +
      `data-run-channel="${escHtml(channel)}" aria-label="${t('Open message #{seq}', { seq: Number(r.message_seq) })}">#${Number(r.message_seq)}</button>`
    : '';
  const body = (error && error !== output ? `<p class="routine-note">${escHtml(error)}</p>` : '') +
    (output ? `<pre class="auto-run-output" tabindex="0">${escHtml(output.slice(0, 1200))}</pre>` : '') +
    (output.length > 1200 ? `<details><summary>${t('Show remaining output')}</summary><pre class="auto-run-output" tabindex="0">${escHtml(output.slice(1200))}</pre></details>` : '');
  return entryRow({
    headLeft: `<span class="entry-title">${escHtml(parent?.name || r.automation_name || r.automation_id || t('Routine'))}</span>${r.trigger_source ? `<span class="mono-meta">${escHtml(runWord(r.trigger_source))}</span>` : ''}`,
    headRight: `<span class="tag-pill ${statusCls}">${escHtml(runWord(r.status || 'done'))}</span>${jumpSeqBtn}`,
    body,
    footLeft: `<span>${t('started {when}', { when: escHtml(formatRelativeTime(r.started_at)) })}</span>${r.finished_at ? `<span>${t('finished {when}', { when: escHtml(formatRelativeTime(r.finished_at)) })}</span>` : ''}`,
  });
}

function renderSkillRow(s) {
  const src = String(s.source || 'workspace');
  const slug = s.id || s.slug || s.name;
  const es = escHtml(slug);
  const prompt = String(s.prompt || '');
  const delBtn = DELETABLE_SKILL_SOURCES.has(src) && s.readOnly !== true
    ? `<button type="button" class="btn-ghost-danger btn-xs" data-skill-delete="${es}">${t('Delete')}</button>`
    : '';
  return entryRow({
    attrs: ` data-skill-id="${es}"`,
    headLeft: `<code class="secret-name-code">/${es}</code><span class="entry-title">${escHtml(s.name || slug)}</span>`,
    headRight: `<span class="tag-pill">${escHtml(skillSourceLabel(src))}</span>`,
    body: `<div class="entry-body">${
      s.description ? `<div class="entry-detail-line">${escHtml(s.description)}</div>` : ''
    }${prompt ? `<div class="entry-detail-line mono-meta">${escHtml(prompt.slice(0, 220))}${prompt.length > 220 ? '…' : ''}</div>` : ''}</div>`,
    footLeft: s.filePath ? `<span>${escHtml(s.filePath)}</span>` : '',
    footRight: `<button type="button" class="btn-primary btn-xs" data-skill-use="${es}">${t('Use in chat')}</button>${delBtn}`,
  });
}

/** Render the Full-mode Automations, Cron Inbox & Skills view (#viewAutomations). */
export function renderAutomationsView({
  activeTab = 'routines', automations = [], runs = [], skills = [], channels = [], agents = [],
  showCreateForm = false, showSkillForm = false, loading = false, status = null, pending = new Set(), unavailable = [],
} = {}) {
  const counts = { routines: (automations || []).length, inbox: (runs || []).length, skills: (skills || []).length };
  const tabsHtml = `<div class="ledger-subtabs" role="tablist" aria-label="${t('Routines and skills sections')}">${[
    ['routines', t('Routines')], ['inbox', t('Runs')], ['skills', t('Skills')],
  ].map(([id, lbl]) => {
    const sel = activeTab === id;
    return `<button type="button" class="ledger-subtab${sel ? ' active' : ''}" data-auto-tab="${id}" role="tab" tabindex="${sel ? 0 : -1}" aria-selected="${sel}"><span>${lbl}</span><span class="subtab-count">${counts[id]}</span></button>`;
  }).join('')}</div>`;

  const renderTab = (tabKey, metaText, loadingMsg, itemsHtml, { listCls = 'entry-list', formHtml = '', addBtn = '' } = {}) => `<div class="pane-toolbar">
      <div class="toolbar-group"><span class="mono-meta">${metaText}</span></div>
      <div class="toolbar-group"><button type="button" class="btn-secondary btn-xs" data-auto-refresh="1">${iconSvg('refresh')}<span>${t('Refresh')}</span></button>${addBtn}</div>
    </div>${formHtml}
    <div class="${listCls}">${unavailable.includes(tabKey) ? '' : loading && !counts[tabKey] ? `<p class="mono-meta">${loadingMsg}</p>` : itemsHtml}</div>`;

  let bodyHtml = '';
  if (activeTab === 'routines') {
    const cards = counts.routines ? automations.map((a) => routineCard(a, channels, status, pending)).join('')
      : showCreateForm ? '' : emptyBox(t('No routines yet'), t('Save a message or command here, then run it by hand, on a schedule or when project files change.'));
    bodyHtml = renderTab('routines', '', t('Loading routines…'), cards, {
      listCls: 'entry-list routine-list',
      formHtml: showCreateForm ? renderRoutineCreateForm(channels, agents, status) : '',
      addBtn: showCreateForm ? '' : `<button type="button" class="btn-primary btn-sm" data-auto-toggle-form="1">${iconSvg('plus')}<span>${t('New Routine')}</span></button>`,
    });
  } else if (activeTab === 'inbox') {
    const byId = new Map((automations || []).map((a) => [a.id, a]));
    const rows = counts.inbox ? runs.map((r) => renderRunRow(r, byId)).join('') : emptyBox(t('No runs yet'), t('Results and errors from this project will appear here.'));
    bodyHtml = renderTab('inbox', '', t('Loading runs…'), rows);
  } else {
    const skillForm = showSkillForm
      ? `<form class="create-panel" data-skill-create-form="1" autocomplete="off">
          <div class="form-grid two-col">
            ${fieldWrap(t('Slash command'), '<input class="field-input mono-input" name="name" type="text" required maxlength="64" placeholder="review-pr" />')}
            ${fieldWrap(t('Short description'), `<input class="field-input" name="description" type="text" maxlength="160" placeholder="${t('When to use this skill')}" />`)}
          </div>
          ${fieldWrap(
            t('Instructions. <code>$ARGUMENTS</code> stands for what you type after the command.'),
            `<textarea class="field-textarea mono-input" name="prompt" rows="4" required placeholder="${t('Review $ARGUMENTS and point to the lines that need a change.')}"></textarea>`,
          )}
          <div class="form-actions"><button type="button" class="btn-secondary btn-sm" data-skill-toggle-form="0">${t('Cancel')}</button><button type="submit" class="btn-primary btn-sm">${t('Save Skill')}</button></div>
        </form>`
      : '';
    const cards = counts.skills ? skills.map(renderSkillRow).join('') : showSkillForm ? '' : emptyBox(t('No saved skills yet'), t('Save a prompt you use often. Type / in chat to find it again.'));
    bodyHtml = renderTab('skills', counts.skills ? t('Type / in chat to use one') : '', t('Loading skills…'), cards, {
      formHtml: skillForm,
      addBtn: showSkillForm ? '' : `<button type="button" class="btn-primary btn-sm" data-skill-toggle-form="1">${iconSvg('plus')}<span>${t('New Skill')}</span></button>`,
    });
  }

  return `${tabsHtml}${unavailable.includes(activeTab) ? `<p class="routine-note" role="alert">${t('Couldn’t load this section. Refresh to try again.')}</p>` : ''}${bodyHtml}`;
}

/** Render the opt-in Telegram Bot Long-Polling Bridge card inside Settings -> Telegram & Webhooks. */
export function renderTelegramBridgeCard({ bridge = {}, channels = [], testResult = null, saving = false, testing = false } = {}) {
  const cfg = bridge && typeof bridge === 'object' ? bridge : {};
  const enabled = Boolean(cfg.enabled);
  const hasToken = Boolean(cfg.has_token || cfg.hasToken || cfg.has_token_hint);
  const rawChats = cfg.allowedChatIds || cfg.allowed_chat_ids;
  const allowedChatIds = Array.isArray(rawChats) ? rawChats.join(', ') : String(rawChats || '');
  const defaultCh = String(cfg.channel || cfg.default_channel || cfg.defaultChannel || 'general');
  const chOpts = channelOptions(channels, defaultCh) || '<option value="general">#general</option>';

  return `<form class="settings-card" data-settings-telegram-form="1" autocomplete="off">
    <div class="settings-card-head">
      <div><h3>${t('Telegram Bot')}</h3><p class="mono-meta">${t('Write to your agents from Telegram and get routine results there. It needs no public address.')}</p></div>
      <label class="settings-switch"><input type="checkbox" class="switch" name="enabled" ${enabled ? 'checked' : ''} /><span>${enabled ? t('On') : t('Off')}</span></label>
    </div>
    <div class="form-grid two-col">
      <label class="field-label">
        <span class="webhook-token-label"><span>${t('Bot token (from @BotFather)')}</span>${hasToken ? `<span class="tag-pill st-active">${t('Saved in keychain')}</span>` : ''}</span>
        <input class="field-input mono-input" type="password" name="token" autocomplete="new-password" placeholder="${hasToken ? t('Saved. Leave blank to keep it.') : '123456:ABC-DEF…'}" />
      </label>
      ${fieldWrap(t('Allowed chat IDs (comma-separated, required)'), `<input class="field-input mono-input" type="text" name="allowedChatIds" value="${escHtml(allowedChatIds)}" placeholder="${t('e.g. 123456789')}" />`)}
      ${fieldWrap(t('Room for new messages'), `<select class="field-select" name="channel">${chOpts}</select>`)}
    </div>
    ${testResult ? `<p class="test-result ${testResult.ok ? 'ok' : 'bad'}" aria-live="polite">${escHtml(testResult.message || (testResult.ok ? t('Telegram bot connected.') : t('Telegram test failed.')))}</p>` : ''}
    <div class="form-actions">
      <button type="button" class="btn-secondary btn-xs" data-settings-test-telegram="1"${testing ? ' disabled' : ''}>${testing ? t('Testing…') : t('Test Bot')}</button>
      <button type="submit" class="btn-primary btn-xs"${saving ? ' disabled' : ''}>${saving ? t('Saving…') : t('Save')}</button>
    </div>
  </form>`;
}
