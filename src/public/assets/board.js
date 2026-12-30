// Board: agents, approvals, scopes, handoffs, usage and background jobs on one page.
import { t, tn } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml, previewText } from './markdown.js';
import {
  agentBadges, agentHueClass, asksYou, avatar, formatRelativeTime, formatTime,
  messageAcknowledgements, plural, presence, renderHandoffCard, statusBadge, staysOpen,
} from './views.js';
import { agentContext } from './mentions.js';
import { isActiveClaim } from './ux.js';

const STATUS_RANK = {
  awaiting_approval: 0, budget_paused: 1, auth_paused: 1, model_unavailable: 1,
  working: 2, running: 2, listening: 3, waiting: 3, online: 4, idle: 5, disabled: 6, offline: 7,
};
const JOB_STATUS_CLS = { running: 'st-active', scheduled: 'sev-info', failed: 'sev-high', crashed: 'sev-high', interrupted: 'sev-medium' };
// Stored values, and the words for them. A value we do not know is shown as it is.
const JOB_STATUS_WORDS = { running: t('running'), scheduled: t('scheduled'), stopped: t('stopped'), failed: t('failed'), crashed: t('crashed'), interrupted: t('interrupted') };
const SEVERITY_WORDS = { critical: t('critical'), high: t('high'), medium: t('medium'), low: t('low'), info: t('info') };
const JOB_FORM_INPUTS = [
  ['name', t('Job name'), 'field-input compact', 'required maxlength="80"', t('Name, such as Test watcher')],
  ['command', t('Command'), 'field-input compact mono-input', 'required maxlength="260"', t('Command, such as npm')],
  ['args', t('Arguments'), 'field-input compact mono-input', 'maxlength="500"', t('Arguments (optional)')],
  ['cwd', t('Working folder'), 'field-input compact mono-input', 'maxlength="500"', t('Folder (optional)')],
];

const fmtUsdVal = (v) => { const n = Number(v || 0); return n >= 0.0001 ? `$${n.toFixed(n < 0.01 ? 4 : 2)}` : '$0.00'; };
const fmtTokCompact = (n) => {
  const v = Number(n || 0);
  return v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}k` : String(Math.round(v));
};
const RESTART_WORDS = { 'on-failure': t('restarts if it fails'), always: t('always restarts'), never: t('does not restart') };
const everyText = (sec) => (sec % 3600 === 0 ? t('every {n}h', { n: sec / 3600 }) : sec % 60 === 0 ? t('every {n}m', { n: sec / 60 }) : t('every {n}s', { n: sec }));
const btn = (cls, attrs, label) => `<button type="button" class="${cls}" ${attrs}>${label}</button>`;
const jumpBtn = (seq, ch, label, cls = 'btn-secondary btn-xs') =>
  btn(cls, `data-board-jump-msg="${Number(seq)}" data-board-ch="${escHtml(ch)}"`, label);
/** What an agent waits for, and what the button says that leads there. */
const waitsFor = (ap) => {
  const [icon, kind, what, open] = asksYou(ap) ? ['chat', t('A question for you'), ap.summary, t('Open Question')]
    : ap.tool_name === 'ExitPlanMode' ? ['shield', t('Approval'), t('Approve this plan?'), t('Open Plan')]
      : ['shield', t('Approval'), [ap.tool_name, ap.summary].filter(Boolean).join(': '), t('Decide')];
  return { icon: iconSvg(icon), kind, what: String(what || ''), open };
};

const boardCard = ({ cls = '', head, extra = '', title, sub = '', footLeft, footRight = '' }) =>
  `<article class="board-card ${cls}"><div class="board-card-head">${head}</div>${extra}<div class="board-card-title">${title}</div>${sub}<div class="board-card-foot">${footLeft}${footRight}</div></article>`;

/** Pure data model builder for the Command Board so sorting/filtering rules stay unit-testable. */
export function buildBoardModel({
  agents = [], managed = {}, liveRuns = [], approvals = [], recovery = [], claims = [],
  messages = [], findings = [], defaultHuman = 'human', viewer = defaultHuman, reachability = null,
} = {}) {
  const reachById = new Map((reachability?.agents || []).map((entry) => [entry.id, entry]));
  const runByAgent = new Map(liveRuns.map((r) => [r.agent, r]));
  const activeClaimCounts = new Map();
  const activeWork = claims.filter(isActiveClaim).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  for (const cl of activeWork) activeClaimCounts.set(cl.owner, (activeClaimCounts.get(cl.owner) || 0) + 1);

  const team = agents
    .filter((a) => a.id !== 'system' && a.id !== defaultHuman && !a.metadata?.retired_at && !a.metadata?.removed_at)
    .map((a) => {
      const m = managed[a.id] || null;
      const run = runByAgent.get(a.id) || null;
      const pendingApproval = approvals.find((ap) => ap.agent_id === a.id && ap.status === 'pending') || null;
      return {
        agent: a, reach: reachById.get(a.id), managed: m, run, pendingApproval,
        status: presence(a, m, null, null, pendingApproval && !(run && staysOpen(pendingApproval)) ? { status: 'awaiting_approval' } : run),
        step: run?.activity?.findLast?.((x) => x.status === 'running') || null,
        claimCount: activeClaimCounts.get(a.id) || 0,
      };
    })
    .sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) || a.agent.id.localeCompare(b.agent.id));

  const pendingApprovals = approvals.filter((a) => a.status === 'pending').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const humanMentions = messages.filter((m) => {
    if (m.deleted_at || m.sender === viewer || m.sender === 'system') return false;
    const targets = new Set([...(m.mentions || []), ...(m.to || [])]);
    return targets.has(viewer) && !messageAcknowledgements(m).has(viewer.toLowerCase()) && !['done', 'approved'].some((k) => m.reactions?.[k]?.includes(viewer));
  }).slice(-8).reverse();

  const handoffs = messages.filter((m) => !m.deleted_at && m.kind === 'handoff');
  const completedBy = (m) => m.reactions?.done?.[0] || m.reactions?.approved?.[0];
  const openHandoffs = handoffs.filter((m) => !completedBy(m)).slice(-12).reverse();
  const recentDone = [
    ...claims.filter((c) => c.status === 'done').slice(0, 6).map((c) => ({ kind: 'claim', time: c.updated_at, title: c.target, owner: c.owner, project: c.project || c.contest || 'general', data: c })),
    ...handoffs.filter(completedBy).slice(-6).map((m) => ({ kind: 'handoff', time: m.created_at, title: previewText(m.subject || m.body) || t('Handoff'), owner: completedBy(m), channel: m.channel, seq: m.seq, data: m })),
    ...messages.filter((m) => !m.deleted_at && m.kind === 'decision').slice(-6).map((m) => ({ kind: 'decision', time: m.created_at, title: previewText(m.subject || m.body, 90), owner: m.sender, channel: m.channel, seq: m.seq, data: m })),
    ...findings.slice(0, 6).map((f) => ({ kind: 'ledger', time: f.updated_at || f.created_at, title: f.title, owner: f.owner || 'team', severity: f.severity, status: f.status, data: f })),
  ].sort((a, b) => String(b.time || '').localeCompare(String(a.time || ''))).slice(0, 12);

  return {
    team, pendingApprovals, recovery, humanMentions, viewer, activeWork, openHandoffs, recentDone,
    pinnedMessages: messages.filter((m) => !m.deleted_at && m.pinned).slice(-6).reverse(),
  };
}

/** Spend and tokens of the last days, folded to one line until opened (strict CSP, native <progress>). */
export function renderUsagePanel(usage, { paused = false } = {}) {
  if (!usage?.totals) return '';
  const { totals } = usage;
  const days = Number(usage.days || 7);
  const agents = (usage.by_agent || []).filter((a) => a.daily_budget_usd > 0 || a.spent_usd > 0 || a.runs > 0);
  const totalIn = Number(totals.input_tokens || 0);
  const totalOut = Number(totals.output_tokens || 0);

  const kpisHtml = `<p class="usage-total">${t('<strong>{today}</strong> today, {spent} in the last {days} days. {tokens} tokens in {runs}.', {
    today: escHtml(fmtUsdVal(totals.today_usd)), spent: escHtml(fmtUsdVal(totals.spent_usd)), days,
    tokens: escHtml(fmtTokCompact(totalIn + totalOut)), runs: plural(totals.runs, 'run'),
  })}</p>`;

  const agentRows = agents.length
    ? agents.slice(0, 8).map((a) => {
        const cap = a.daily_budget_usd > 0 ? Number(a.daily_budget_usd) : null;
        const pct = cap !== null ? Math.min(100, Math.floor((Number(a.today_usd || 0) * 1000) / cap) / 10) : 0;
        const meterCls = a.exceeded ? 'is-exceeded' : cap != null && pct >= 80 ? 'is-warn' : '';
        const totalTok = Number(a.input_tokens || 0) + Number(a.output_tokens || 0);
        const capText = cap != null ? t('{spent} / {cap} daily cap', { spent: fmtUsdVal(a.today_usd), cap: `$${cap.toFixed(2)}` }) : t('{spent} ({n}d)', { spent: fmtUsdVal(a.spent_usd), n: days });
        return `<div class="usage-agent-row">
          <div class="usage-agent-head">
            <button type="button" class="usage-agent-name" data-inspect-agent="${escHtml(a.agent_id)}">@${escHtml(a.agent_id)}</button>
            ${a.exceeded ? `<span class="tag-pill sev-high">${t('Cap hit')}</span>` : ''}
            <span class="mono-meta">${escHtml(capText)}</span>
          </div>
          ${cap > 0 ? `<progress class="usage-meter ${meterCls}" value="${pct}" max="100" aria-label="${t('Spent today by @{name}, all sessions', { name: escHtml(a.agent_id) })}"></progress>` : ''}
          <div class="usage-agent-meta mono-meta">${plural(a.runs, 'run')}${totalTok > 0 ? ` · ${tn(totalTok, '{n} token', '{n} tokens', { n: fmtTokCompact(totalTok) })}` : ''}</div>
        </div>`;
      }).join('')
    : `<p class="mono-meta">${t('Nothing spent in the last {n} days.', { n: days })}</p>`;
  const daily = (usage.daily || []).some((d) => d.runs > 0 || d.spent_usd > 0) ? usage.daily : [];
  const daysHtml = daily.length
    ? `<div class="usage-days">${daily.map((d) =>
        `<div class="usage-day"><span class="mono-meta">${escHtml(String(d.date || '').slice(5))}</span><strong>${escHtml(fmtUsdVal(d.spent_usd))}</strong><span class="mono-meta">${plural(d.runs, 'run')}</span></div>`).join('')}</div>`
    : '';

  return `<details class="board-disclosure board-usage-collapsed" aria-label="${t('Cost and usage')}">
    <summary class="board-disclosure-head">
      <span class="board-disclosure-title">${escHtml(t('Cost & Usage ({n}d)', { n: days }))}</span>
      <span class="mono-meta">${paused ? `${t('Agents paused')} · ` : ''}${escHtml(fmtUsdVal(totals.spent_usd))} · ${plural(totals.runs, 'run')}</span>
    </summary>
    <div class="board-disclosure-body">${kpisHtml}<div class="usage-agents">${agentRows}</div>${daysHtml}<p class="mono-meta">${t('All sessions. Days end at midnight UTC.')}</p></div>
  </details>`;
}

/** Render low-disk health warnings from GET /api/runner/system (hidden when healthy). */
export function renderDiskAlert(system) {
  const warnings = Array.isArray(system?.warnings) ? system.warnings : [];
  if (!warnings.length) return '';
  const critical = system.status === 'critical' || warnings.some((w) => w.level === 'critical');
  return `<section class="board-disk-alert ${critical ? 'is-critical' : 'is-warn'}" role="status" aria-label="${t('Disk space warning')}">
    <div class="board-disk-head">${iconSvg('alert')} <strong>${critical ? t('Critical disk space') : t('Low disk space')}</strong></div>
    <ul>${warnings.map((w) => `<li>${escHtml(w.message || '')}</li>`).join('')}</ul>
  </section>`;
}

/** Render the background jobs panel of the Board (strict CSP). */
export function renderJobsPanel(jobs = [], { showForm = false, selectedJobId = null, selectedJobLogs = null } = {}) {
  const list = Array.isArray(jobs) ? jobs : [];
  if (!list.length && !showForm) {
    return `<section class="board-section board-jobs-compact" aria-label="${t('Background jobs')}">
      <span class="board-disclosure-title">${t('Background Jobs')}</span><span class="mono-meta">${t('Commands Utazora keeps running or repeats, such as a test watcher')}</span>
      ${btn('btn-secondary btn-xs', 'data-owner-only="1" data-board-toggle-job-form="1"', t('+ New Job'))}
    </section>`;
  }
  const runningCount = list.filter((j) => j.status === 'running' || j.status === 'scheduled').length;
  const formHtml = showForm
    ? `<form id="boardJobForm" class="board-job-form">
        <div class="board-job-grid">
          ${JOB_FORM_INPUTS.map(([n, lbl, cls, attrs, hint]) => `<input name="${n}" aria-label="${lbl}" class="${cls}" type="text" ${attrs} placeholder="${hint}" />`).join('')}
          <select name="restart_policy" class="field-select compact" aria-label="${t('When it stops')}">
            <option value="on-failure">${t('Restart if it fails')}</option>
            <option value="always">${t('Always restart')}</option>
            <option value="never">${t('Do not restart')}</option>
          </select>
          <input name="interval_sec" aria-label="${t('Repeat every, in seconds')}" class="field-input compact mono-input"
            type="number" min="1" max="86400" placeholder="${t('Repeat every … seconds (optional)')}" />
        </div>
        <div class="board-job-form-foot">
          <label class="check-row"><input name="auto_start" type="checkbox" /><span>${t('Start with Utazora')}</span></label>
          <label class="check-row"><input name="start" type="checkbox" checked /><span>${t('Start now')}</span></label>
          <span class="flex-1"></span>
          ${btn('btn-secondary btn-xs', 'data-board-toggle-job-form="0"', t('Cancel'))}
          <button type="submit" class="btn-primary btn-xs">${t('Create Job')}</button>
        </div>
      </form>`
    : '';

  const rowsHtml = list.length
    ? list.map((j) => {
        const active = j.status === 'running' || j.status === 'scheduled';
        const id = escHtml(j.id);
        const meta = [
          j.interval_sec > 0 ? everyText(j.interval_sec) : RESTART_WORDS[j.restart_policy] || j.restart_policy,
          j.pid ? `pid ${j.pid}` : '', j.last_exit_code != null ? t('exit {code}', { code: j.last_exit_code }) : '',
          !(j.restart_count > 0) ? '' : j.interval_sec > 0 ? tn(j.restart_count, '{n} run', '{n} runs') : tn(j.restart_count, '{n} restart', '{n} restarts'),
          j.auto_start ? t('starts with Utazora') : '',
        ].filter(Boolean).join(' · ');
        const logsOpen = selectedJobId === j.id;
        const logsBlock = logsOpen
          ? `<div class="job-logs-box">${selectedJobLogs?.length
              ? `<pre class="job-logs-pre">${selectedJobLogs.map((l) =>
                  `<span class="job-log-line is-${escHtml(l.stream || 'stdout')}">${escHtml(`[${formatTime(l.at)}] ${l.text}`)}</span>`).join('\n')}</pre>`
              : `<p class="mono-meta">${t('No output yet.')}</p>`}</div>`
          : '';
        return `<article class="board-job-row" data-job-id="${id}">
          <div class="board-job-main">
            <div class="board-job-head"><strong>${escHtml(j.name)}</strong><span class="tag-pill ${JOB_STATUS_CLS[j.status] || ''}">${escHtml(JOB_STATUS_WORDS[j.status] || j.status)}</span><span class="mono-meta">${escHtml(meta)}</span></div>
            <code class="board-job-cmd">${escHtml([j.command, ...(j.args || [])].join(' ').slice(0, 180))}</code>${logsBlock}
          </div>
          <div class="board-job-actions" data-owner-only="1">
            ${active
              ? btn('btn-danger btn-xs', `data-job-action="stop" data-job-id="${id}"`, t('Stop')) +
                btn('btn-secondary btn-xs', `data-job-action="restart" data-job-id="${id}"`, t('Restart'))
              : btn('btn-primary btn-xs', `data-job-action="start" data-job-id="${id}"`, t('Start'))}
            ${btn('btn-secondary btn-xs', `data-job-logs="${id}"`, logsOpen ? t('Hide logs') : t('Logs'))}
            ${btn('btn-secondary btn-xs', `data-job-action="delete" data-job-id="${id}"`, t('Delete'))}
          </div>
        </article>`;
      }).join('')
    : `<p class="mono-meta">${t('No jobs yet. A job is a command Utazora keeps running or repeats, such as a test watcher.')}</p>`;

  return `<section class="board-section board-jobs" aria-label="${t('Background jobs')}">
    <div class="board-section-head">
      <h3>${t('Background Jobs')}</h3>
      <div class="board-jobs-head-right">
        <span class="mono-meta">${t('{n} of {total} running', { n: runningCount, total: list.length })}</span>
        ${btn('btn-secondary btn-xs', `data-owner-only="1" data-board-toggle-job-form="${showForm ? '0' : '1'}"`, showForm ? t('Close') : t('+ New Job'))}
      </div>
    </div>
    ${formHtml}<div class="board-jobs-list">${rowsHtml}</div>
  </section>`;
}

const capColumnItems = (items, emptyHtml, limit = 4) => {
  if (!items.length) return emptyHtml;
  if (items.length <= limit) return items.join('');
  return `${items.slice(0, limit).join('')}<details class="board-col-more">` +
    `<summary>${t('Show {n} more', { n: items.length - limit })}</summary><div class="board-col-body">${items.slice(limit).join('')}</div></details>`;
};

export function renderBoardView(model, {
  defaultHuman = 'human', channelLabel = (name) => name, runnersEnabled = false, paused = false,
  usage = null, system = null, jobs = null, showJobForm = false, selectedJobId = null, selectedJobLogs = null, owner = true,
} = {}) {
  const renderTile = ({ agent: a, managed: m, run, status, step, pendingApproval, claimCount, reach }) => {
    const c = m?.config;
    const id = escHtml(a.id);
    const badge = statusBadge(a, status, { reach });
    const sub = c || a.metadata?.teammate ? agentContext({ ...a, focus: '' }) : [a.client, a.model].filter(Boolean).join(' · ');
    const activityLine = pendingApproval ? waitsFor(pendingApproval).what
      : step ? `${step.name}${step.summary ? `: ${step.summary}` : ''}`
      : run?.text ? t('Writing a reply…')
      : status === 'model_unavailable' ? t('Last run failed. Choose another model in Agents and retry.')
      : a.focus || '';
    const primaryBtn = pendingApproval ? btn('btn-primary btn-xs', `data-owner-only="1" data-board-jump-approval="${escHtml(pendingApproval.id)}"`, `${waitsFor(pendingApproval).icon} ${waitsFor(pendingApproval).open}`)
      : run ? btn('btn-danger btn-xs', `data-owner-only="1" data-kitchen-stop="${id}"`, `${iconSvg('stop')} ${t('Stop')}`)
      : btn('btn-secondary btn-xs', `data-board-ping="${id}" aria-label="${t('Mention @{name}', { name: id })}"`, '@');
    return `<article class="board-agent-tile ${agentHueClass(a.id)} ${status === 'awaiting_approval' ? 'needs-approval' : ''} ${status === 'offline' ? 'is-offline' : ''}" data-board-agent="${id}">
      <div class="board-tile-head">
        ${avatar(a, c, status, defaultHuman)}
        <div class="board-tile-id"><strong title="@${id}">@${id}</strong><span class="mono-meta">${escHtml([a.display_name !== a.id && a.display_name, sub].filter(Boolean).join(' · '))}</span></div>
        <span class="presence-pill presence-${escHtml(badge.cls)}" title="${escHtml(badge.tip)}"><span class="p-dot" aria-hidden="true"></span><span>${escHtml(badge.label)}</span></span>
      </div>
      ${activityLine ? `<p class="board-tile-focus" title="${escHtml(activityLine)}">${escHtml(activityLine.slice(0, 120))}</p>` : ''}
      <div class="board-tile-actions">
        ${c?.provider === 'openai-compat' ? agentBadges(a, c, defaultHuman) : ''}
        ${claimCount ? `<span class="tag-pill st-active">${plural(claimCount, 'scope')}</span>` : ''}
        <span class="flex-1"></span>
        ${primaryBtn}${btn('btn-secondary btn-xs', `data-inspect-agent="${id}"`, `${iconSvg('sliders')} ${t('Details')}`)}
      </div>
    </article>`;
  };

  const activeTeam = model.team.filter((m) => m.status !== 'offline' && m.status !== 'disabled');
  const offlineTeam = model.team.filter((m) => m.status === 'offline' || m.status === 'disabled');
  const activeTeamHtml = activeTeam.length
    ? `<div class="board-team-grid">${activeTeam.map(renderTile).join('')}</div>`
    : `<p class="mono-meta">${t('No agents online.')}</p>`;
  const offlineTeamHtml = offlineTeam.length
    ? `<details class="board-disclosure board-offline-fold">
        <summary class="board-disclosure-head">
          <span class="board-disclosure-title">${t('Offline ({n})', { n: offlineTeam.length })}</span>
          <span class="mono-meta">${offlineTeam.map((m) => `@${escHtml(m.agent.id)}`).join(', ')}</span>
        </summary>
        <div class="board-team-grid board-disclosure-body">${offlineTeam.map(renderTile).join('')}</div>
      </details>`
    : '';
  const teamTiles = model.team.length
    ? `${activeTeamHtml}${offlineTeamHtml}`
    : `<div class="empty-state compact"><h3>${t('No agents yet')}</h3><p>${t('Add an AI, or connect an app such as Claude Code or Codex.')}</p></div>`;

  const needsItems = [
    ...model.pendingApprovals.map((ap) => [ap, waitsFor(ap)]).map(([ap, waits]) => boardCard({
      cls: 'board-card-amber',
      head: `<span class="tag-pill sev-medium">${waits.icon} ${waits.kind}</span><span class="mono-meta">@${escHtml(ap.agent_id)}</span>`,
      title: escHtml(waits.what.slice(0, 120)),
      footLeft: `<span class="mono-meta">${escHtml(formatRelativeTime(ap.created_at))}</span>`,
      footRight: btn('btn-primary btn-xs', `data-owner-only="1" data-board-jump-approval="${escHtml(ap.id)}"`, waits.open),
    })),
    ...model.recovery.map((r) => boardCard({
      cls: 'board-card-amber',
      head: `<span class="tag-pill sev-medium">${t('Unfinished')}</span><span class="mono-meta">@${escHtml(r.agent_id)} · #${escHtml(channelLabel(r.channel))}</span>`,
      title: r.status === 'not_started' ? t('This request never started') : t('This run stopped before it finished'),
      sub: r.error ? `<p class="board-card-sub">${escHtml(r.error.slice(0, 110))}</p>` : '',
      footLeft: r.trigger_seq ? jumpBtn(r.trigger_seq, r.channel, `#${Number(r.trigger_seq)}`, 'tag-pill clickable') : '<span></span>',
      footRight: btn('btn-secondary btn-xs', `data-board-go-chat="${escHtml(r.channel)}"`, t('Open room')),
    })),
    ...model.humanMentions.map((m) => boardCard({
      cls: agentHueClass(m.sender),
      head: `<span class="tag-pill">@${escHtml(m.sender)}</span><span class="mono-meta">#${escHtml(channelLabel(m.channel))} · #${Number(m.seq)}</span>`,
      title: escHtml(previewText(m.subject || m.body, 120)),
      footLeft: `<span class="mono-meta">${escHtml(formatRelativeTime(m.created_at))}</span>`,
      footRight: `<div class="board-card-btns">${btn('btn-secondary btn-xs', `data-board-ack="${Number(m.seq)}" aria-label="${t('Acknowledge message #{n}', { n: Number(m.seq) })}"`, t('Ack'))}${jumpBtn(m.seq, m.channel, t('Open'))}</div>`,
    })),
  ];

  const activeItems = model.activeWork.map((cl) => {
    const project = cl.project || cl.contest || '';
    const meta = [`@${cl.owner}`, project !== 'general' && project, cl.expires_at ? t('until {time}', { time: formatTime(cl.expires_at) }) : ''].filter(Boolean).join(' · ');
    const ek = escHtml(cl.scope_key);
    return boardCard({
      cls: agentHueClass(cl.owner), head: `<span class="mono-meta">${escHtml(meta)}</span>`, title: escHtml(cl.target),
      sub: cl.summary ? `<p class="board-card-sub">${escHtml(cl.summary.slice(0, 110))}</p>` : '',
      footLeft: `<span class="mono-meta">${escHtml(formatRelativeTime(cl.updated_at))}</span>`,
      footRight: owner || cl.owner === model.viewer ? `<div class="board-card-btns">${btn('btn-secondary btn-xs', `data-board-claim-status="done" data-key="${ek}"`, t('Mark done'))}${btn('btn-secondary btn-xs', `data-board-claim-status="blocked" data-key="${ek}"`, t('Mark blocked'))}</div>` : '',
    });
  });

  const handoffItems = model.openHandoffs.map((m) => {
    const toList = [...new Set([...(m.to || []), ...(m.mentions || [])])].filter(Boolean);
    const route = toList.length ? `@${m.sender} → ${toList.map((id) => `@${id}`).join(', ')}` : `@${m.sender}`;
    const acks = messageAcknowledgements(m);
    const viewer = model.viewer || defaultHuman;
    const canAck = m.sender !== viewer && !acks.has(viewer.toLowerCase());
    const names = [...acks.values()].map(({ id }) => `@${id}`).join(', ');
    const seq = Number(m.seq);
    return boardCard({
      cls: `board-card-handoff ${agentHueClass(m.sender)}`,
      head: `<span class="mono-meta">${escHtml(route)} · #${escHtml(channelLabel(m.channel))}</span>`,
      extra: m.meta?.handoff ? renderHandoffCard(m.meta.handoff) : '',
      title: escHtml(previewText(m.subject || m.body, 120)),
      sub: names ? `<span class="mono-meta board-ack-names">${t('Acknowledged by {names}', { names: escHtml(names) })}</span>` : '',
      footLeft: `<span class="mono-meta">#${seq} · ${escHtml(formatRelativeTime(m.created_at))}</span>`,
      footRight: `<div class="board-card-btns">${
        canAck
          ? btn('btn-secondary btn-xs', `data-board-ack="${seq}" aria-label="${t('Acknowledge handoff #{n}', { n: seq })}"`, t('Ack'))
          : btn('btn-secondary btn-xs', `data-board-done="${seq}" aria-label="${t('Mark handoff #{n} done', { n: seq })}"`, t('Mark done'))
      }${jumpBtn(seq, m.channel, t('Open'))}</div>`,
    });
  });

  const doneItems = model.recentDone.map((item) => {
    const badge = item.kind === 'claim' ? t('Scope done') : item.kind === 'decision' ? t('Decision')
      : item.kind === 'handoff' ? (item.data.reactions?.done?.length ? t('Handoff done') : t('Handoff approved')) : `${t('Ledger')} · ${SEVERITY_WORDS[item.severity || 'info'] || item.severity}`;
    return boardCard({
      cls: agentHueClass(item.owner),
      head: `<span class="tag-pill st-active">${escHtml(badge)}</span><span class="mono-meta">@${escHtml(item.owner)}</span>`,
      title: escHtml(String(item.title || '').slice(0, 120)),
      footLeft: `<span class="mono-meta">${item.kind === 'handoff' ? t('Posted {time}', { time: escHtml(formatRelativeTime(item.time)) }) : escHtml(formatRelativeTime(item.time))}</span>`,
      footRight: item.seq ? jumpBtn(item.seq, item.channel, `#${Number(item.seq)}`) : '',
    });
  });

  const columns = [
    [t('Requests'), needsItems, t('No mentions, approvals or interrupted runs.')],
    [t('Active Work'), activeItems, t('No active scopes.')],
    [t('Open Handoffs'), handoffItems, t('No open handoffs.')],
    [t('Recently Completed'), doneItems, t('Nothing finished yet.')],
  ];
  const pinnedHtml = model.pinnedMessages.map((m) =>
    jumpBtn(m.seq, m.channel, `${iconSvg('pin')} <strong>#${Number(m.seq)}</strong> <span>${escHtml(previewText(m.subject || m.body, 72))}</span>`, 'board-pin-chip'),
  ).join('');

  const pauseToggleBtn = !runnersEnabled ? ''
    : paused ? btn('btn-primary btn-xs', 'data-owner-only="1" data-board-resume="1"', `${iconSvg('zap')} ${t('Resume all')}`)
    : btn('btn-secondary btn-xs', `data-owner-only="1" data-board-pause="1" title="${t('Pause every agent that runs in Utazora. Queued work stays queued.')}"`, `${iconSvg('stop')} ${t('Pause all')}`);

  return `${renderDiskAlert(system)}
    <div class="board-toolbar">
      <div class="board-toolbar-copy">${paused ? `<span class="tag-pill sev-medium">${t('Agents paused')}</span>` : ''}</div>
      <div class="board-toolbar-actions">
        ${pauseToggleBtn}
        ${runnersEnabled ? btn('btn-secondary btn-xs', 'data-owner-only="1" data-add-ai="1"', `${iconSvg('plus')} ${t('Add AI')}`) : ''}
        ${btn('btn-secondary btn-xs', 'data-board-action="claim"', `${iconSvg('lock')} ${t('Claim Scope')}`)}
        ${btn('btn-secondary btn-xs', 'data-board-action="memory"', t('Memory'))}
        ${btn('btn-secondary btn-xs', 'data-board-action="refresh"', `${iconSvg('refresh')} ${t('Refresh')}`)}
      </div>
    </div>
    ${columns.every(([, items]) => !items.length) ? (activeTeam.some((m) => ['working', 'awaiting_approval'].includes(m.status)) ? '' : `<div class="empty-state"><h3>${t('Nobody is working right now')}</h3><p>${t('Mention an AI in a room, and its work shows up here.')}</p></div>`) : `<section class="board-columns" aria-label="${t('Coordination board')}">${columns
      .map(([title, items, empty]) => `<div class="board-col"><div class="board-col-head"><h4>${title}</h4><span class="mono-meta">${items.length}</span></div><div class="board-col-body">${capColumnItems(items, `<p class="board-col-empty">${empty}</p>`, 4)}</div></div>`)
      .join('')}</section>`}
    ${model.pinnedMessages.length ? `<section class="board-pins" aria-label="${t('Pinned decisions')}"><span class="board-pins-label">${t('Pinned')}</span><div class="board-pins-list">${pinnedHtml}</div></section>` : ''}
    <section class="board-section" aria-label="${t('Agents')}">
      <div class="board-section-head"><h3>${t('Agents')}</h3><span class="mono-meta">${activeTeam.length}</span></div>
      ${teamTiles}
    </section>
    ${runnersEnabled && usage ? renderUsagePanel(usage, { paused }) : ''}
    ${runnersEnabled && Array.isArray(jobs) ? renderJobsPanel(jobs, { showForm: showJobForm, selectedJobId, selectedJobLogs }) : ''}`;
}
