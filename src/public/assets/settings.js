// Pure, CSP-safe render helpers for the tabbed Settings modal.
import { iconSvg } from './icons.js';
import { escHtml } from './markdown.js';
import { renderQrSvg } from './qr.js';
import { isDesktopShell } from './ux.js';
import { APPROVAL_LABELS, formatRelativeTime, plural, PROVIDER_NAMES } from './views.js';
import { renderTelegramBridgeCard } from './automations-ui.js';
import { LANGUAGES, saveLanguage, savedLanguage, t, tn } from './i18n.js';
import { READY } from './lang/ready.js';

const SETTINGS_TABS = [['general', t('General')], ['looks', t('Appearance')], ['tools', t('AI Tools & Updates')], ['safety', t('Safety & Approvals')], ['connections', t('Connections')], ['webhooks', t('Messages & Alerts')], ['data', t('Data & Backups')]];
const UPDATE_INTERVALS = [[6, t('Every 6 hours')], [12, t('Every 12 hours')], [24, t('Daily (24 hours)')], [168, t('Weekly (7 days)')]];
const UPDATE_PROVIDERS = ['claude', 'codex', 'antigravity'].map((id) => [id, PROVIDER_NAMES[id]]);
const APPROVAL_MODES = ['ask', 'auto_safe', 'auto-edits', 'plan', 'read-only'].map((id) => [id, id === 'ask' ? t('{mode} (recommended)', { mode: APPROVAL_LABELS[id] }) : APPROVAL_LABELS[id]]);
const INVITE_TTLS = [['24', t('24h')], ['168', t('7 days')], ['720', t('30 days')], ['0', t('No expiry')]];
const WEBHOOK_PROVIDERS = [['ntfy', 'ntfy'], ['discord', 'Discord'], ['slack', 'Slack'], ['telegram', 'Telegram'], ['generic', t('Generic JSON')]];
const WEBHOOK_EVENTS = [['proposal', t('Proposals')], ['blocked', t('Blocked scopes')], ['budget', t('Budget alerts')], ['mention', t('Mentions of you')]];
/** `claude --version` and friends print their own name too; the card already has it. */
const versionNumber = (text) => /\d+(?:\.\d+)+[\w.+-]*/.exec(String(text || ''))?.[0] || text;

/** Settings > General > Language. Only the languages that have a dictionary, by their own names. */
export const languageChoices = (ready = READY) => [['', t('Same as the browser')], ...LANGUAGES.filter(([code]) => ready.includes(code))];

/** A new choice needs a fresh page: the texts are put in once, while it loads. */
export function bindLanguageSelect(select, keepDrafts) {
  select.innerHTML = optTags(languageChoices(), savedLanguage());
  select.addEventListener('change', () => { saveLanguage(select.value); keepDrafts(); window.location.reload(); });
}

const PERM_WHEN_ASKS = {
  ask: t('Before commands and edits'),
  auto_safe: t('Before commands or work outside its folder'),
  'auto-edits': t('Before commands'),
  auto: t('When its provider is unsure'),
  plan: t('Before it starts on its plan'),
  'read-only': t('Never, it cannot change files'),
};

const optTags = (pairs, selected) =>
  pairs.map(([v, lbl]) => `<option value="${escHtml(String(v))}"${String(v) === String(selected) ? ' selected' : ''}>${escHtml(lbl)}</option>`).join('');
const checkChips = (name, pairs, selectedSet) =>
  `<div class="ws-starter-list">${pairs.map(([id, lbl]) =>
    `<label class="ws-starter-chip"><input type="checkbox" name="${name}" value="${escHtml(id)}" ` +
    `${selectedSet.has(id) ? 'checked' : ''} /><span>${escHtml(lbl)}</span></label>`).join('')}</div>`;
const settingsSwitch = (name, checked) =>
  `<label class="settings-switch"><input type="checkbox" class="switch" name="${name}" ${checked ? 'checked' : ''} /><span>${checked ? t('On') : t('Off')}</span></label>`;
const cardHead = (titleHtml, descHtml = '', rightHtml = '') =>
  `<div class="settings-card-head"><div>${titleHtml}${descHtml ? `<p class="mono-meta">${descHtml}</p>` : ''}</div>${rightHtml}</div>`;
const btn = (cls, label, attrs = '') => `<button type="button" class="${cls}"${attrs ? ` ${attrs}` : ''}>${label}</button>`;
const remoteCopyRow = ({ rowCls, mainCls, badgeHtml, code, meta = '', copyLabel }) => `<li class="${rowCls}">
  <div class="${mainCls}">${badgeHtml}<code class="${rowCls.includes('cmd') ? 'remote-cmd-code' : 'remote-url-code'}">${escHtml(code)}</code>${meta ? `<span class="mono-meta">${escHtml(meta)}</span>` : ''}</div>
  ${btn('btn-secondary btn-xs remote-copy-btn', `${iconSvg('copy')}<span>${t('Copy')}</span>`, `data-copy-remote-text="${escHtml(code)}" data-copy-label="${escHtml(copyLabel)}"`)}
</li>`;

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatUptime(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return sec % 60 ? `${mins}m ${sec % 60}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return mins % 60 ? `${hours}h ${mins % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

export function buildAboutDiagnosticsMarkdown(info = {}) {
  const ver = info.version ? `v${String(info.version).replace(/^v/i, '')}` : 'unknown';
  const proto = info.protocols || {};
  const counts = info.counts || {};
  const runtime = [info.node ? `Node ${info.node}` : '', info.platform && info.arch ? `${info.platform}/${info.arch}` : info.platform || ''].filter(Boolean).join(' · ');
  const protocols = [proto.mcp ? `MCP ${proto.mcp}` : '', proto.mcp_apps || '', proto.a2a ? `A2A v${proto.a2a}` : ''].filter(Boolean).join(' · ');
  const ecosystem = [
    `${Number(counts.setup_clients || 0)} apps`,
    `${Number(counts.model_presets || 0)} model presets`,
    `${Number(counts.acp_presets || 0)} ACP`,
    `${Number(counts.cli_presets || 0)} CLI`,
    `${Number(counts.mcp_tools || 0)} MCP tools`,
  ].join(' · ');
  const totals = [
    `${Number(counts.channels || 0)} rooms`,
    `${Number(counts.messages || 0)} messages`,
    `${Number(counts.agents || 0)} agents`,
    `${Number(counts.claims || 0)} scopes`,
    `${Number(counts.findings || 0)} ledger`,
    `${Number(counts.memories || 0)} memories`,
  ].join(' · ');
  const flags = [info.license || 'MIT', info.zero_dependencies ? 'Zero Dependencies' : '', info.zero_telemetry ? 'Zero Telemetry' : ''].filter(Boolean).join(' · ');
  return [
    '### Utazora Diagnostics',
    `- **Version:** ${ver}`,
    `- **Runtime:** ${runtime || 'unknown'}`,
    `- **Protocols:** ${protocols || 'MCP 2026-07-28 · SEP-1865 · A2A v1.0'}`,
    `- **Uptime:** ${formatUptime(info.uptime_sec)}`,
    `- **Build:** ${flags}`,
    `- **Supported:** ${ecosystem}`,
    `- **Totals:** ${totals}`,
  ].join('\n');
}

export const renderSettingsNav = (activeTab = 'general') =>
  SETTINGS_TABS.map(([id, label]) => btn(`settings-nav-btn${id === activeTab ? ' active' : ''}`, escHtml(label), `role="tab" aria-selected="${id === activeTab ? 'true' : 'false'}" data-settings-tab="${escHtml(id)}"`)).join('');

export function renderToolsSettingsTab({
  providers = [],
  settings = {},
  updatingProvider = null,
  runnersEnabled = true,
  hubVersion = '',
  aboutInfo = null,
  hubUpdateState = null,
  dailyUpdates = false,
  isOwner = true,
} = {}) {
  const curVer = String(aboutInfo?.version || hubVersion || '').replace(/^v/i, '');
  const mode = hubUpdateState?.install_mode || aboutInfo?.install_mode || '';
  const gitBranch = hubUpdateState?.git_branch || aboutInfo?.git_branch || '';
  const gitHead = hubUpdateState?.git_head || aboutInfo?.git_head || '';
  const modeLabel = mode === 'git'
    ? t('Git checkout ({where})', { where: `${gitBranch || 'main'}${gitHead ? ` @ ${gitHead}` : ''}` })
    : mode === 'installer'
      ? t('Desktop app installer')
      : t('Local install');
  const busyHub = Boolean(hubUpdateState?.checking || hubUpdateState?.updating);
  const hubDis = busyHub ? ' disabled' : '';
  const statusText = hubUpdateState?.text || '';
  const statusCls = hubUpdateState?.cls ? ` ${hubUpdateState.cls}` : '';
  const hubCard = isOwner
    ? `<section class="settings-card">
        <div class="settings-tool-head">
          <div>
            <strong>Utazora</strong>
            ${curVer ? `<span class="tag-pill st-active">v${escHtml(curVer)}</span>` : ''}
            <span class="tag-pill">${escHtml(modeLabel)}</span>
          </div>
          <div class="settings-tool-actions">
            ${hubUpdateState?.offer
              ? btn('btn-primary btn-xs', hubUpdateState.updating ? t('Updating…') : escHtml(hubUpdateState.offer), `data-hub-apply-update="1"${hubDis}`)
              : btn('btn-secondary btn-xs', hubUpdateState?.checking ? t('Checking…') : t('Check for Updates'), `data-hub-check-update="1"${hubDis}`)}
          </div>
        </div>
        <p class="about-update-status${statusCls}" aria-live="polite">${escHtml(statusText)}</p>
        <label class="settings-switch"><input type="checkbox" class="switch" data-hub-daily-updates="1"${dailyUpdates ? ' checked' : ''} /><span>${t('Look for updates each day')}</span></label>
      </section>`
    : '';
  if (!runnersEnabled) {
    return `${hubCard}<div class="empty-state compact"><h3>${t('Built-in agents are off')}</h3><p>${t('Start Utazora without <code>AGENT_HUB_RUNNERS=0</code> to run and update Claude Code, Codex and other tools here.')}</p></div>`;
  }
  const cliProviders = (providers || []).filter((p) => p.command || p.id === 'omp');
  const autoOn = Boolean(settings.autoUpdateClis);
  const interval = Number(settings.autoUpdateIntervalHours || 24);
  const selectedProvs = new Set(Array.isArray(settings.autoUpdateProviders) ? settings.autoUpdateProviders : ['claude', 'codex', 'antigravity']);
  const log = Array.isArray(settings.cliUpdateLog) ? settings.cliUpdateLog.slice().reverse() : [];

  const autoCard = `<form class="settings-card" data-settings-autoupdate-form="1">
    ${cardHead(`<h3>${t('Automatic Updates')}</h3>`, t('Updates your AI tools while they are idle. A running agent is never interrupted.'), settingsSwitch('autoUpdateClis', autoOn))}
    <div class="settings-inline-controls">
      <label class="field-label"><span>${t('Check')}</span><select class="field-select compact" name="autoUpdateIntervalHours">${optTags(UPDATE_INTERVALS, interval)}</select></label>
      <div class="field-label flex-1"><span>${t('Tools')}</span>${checkChips('autoUpdateProviders', UPDATE_PROVIDERS, selectedProvs)}</div>
      <button type="submit" class="btn-primary btn-xs">${t('Save')}</button>
    </div>
    ${settings.lastCliUpdateCheckAt ? `<p class="mono-meta">${t('Last check: {when}', { when: escHtml(formatRelativeTime(settings.lastCliUpdateCheckAt)) })}</p>` : ''}
  </form>`;

  const toolCards = cliProviders.map((p) => {
    const found = Boolean(p.detected?.found);
    const busy = Boolean(p.updating || updatingProvider === p.id);
    const models = Array.isArray(p.liveModels) ? p.liveModels : [];
    const dis = busy ? ' disabled' : '';
    const modelPreview = models.length
      ? `<div class="settings-model-chips">${models.slice(0, 8)
          .map((m) => `<span class="tag-pill" title="${escHtml(m.id)}">${escHtml(m.label || m.id)}</span>`).join('')}` +
        `${models.length > 8 ? `<span class="mono-meta">${t('+{n} more', { n: models.length - 8 })}</span>` : ''}</div>`
      : '';
    return `<article class="settings-tool-card">
      <div class="settings-tool-head">
        <div><strong>${escHtml(p.label)}</strong> <span class="tag-pill ${found ? 'st-active' : ''}">${found ? escHtml(versionNumber(p.detected?.version) || t('Installed')) : t('Not installed')}</span></div>
        <div class="settings-tool-actions">
          ${p.supportsLiveModels && found ? btn('btn-secondary btn-xs', t('Refresh Models'), `data-refresh-cli-models="${escHtml(p.id)}"${dis}`) : ''}
          ${p.updateSupported && found ? btn('btn-secondary btn-xs', busy ? t('Updating…') : t('Update Now'), `data-update-cli="${escHtml(p.id)}"${dis}`) : ''}
        </div>
      </div>
      ${p.detected?.path ? `<div class="mono-meta settings-path">${escHtml(p.detected.path)}</div>` : ''}
      <p class="mono-meta">${escHtml(p.updateNote || t('Leave Model on "Tool\'s default" to always get its newest default.')).replace(/`([^`]+)`/g, '<code>$1</code>')}</p>${modelPreview}
    </article>`;
  }).join('');

  const logHtml = log.length
    ? `<section class="settings-card">
        <h3>${t('Recent Updates')}</h3>
        <ul class="settings-log-list">${log.slice(0, 8).map((e) =>
          `<li><span class="tag-pill ${e.ok ? 'st-active' : 'sev-high'}">${e.ok ? (e.changed ? t('updated') : t('ok')) : t('error')}</span> ` +
          `<strong>${escHtml(PROVIDER_NAMES[e.provider] || e.provider)}</strong> <span>${escHtml(e.summary)}</span> ` +
          `<span class="mono-meta">${escHtml(formatRelativeTime(e.at))}</span></li>`).join('')}</ul>
      </section>`
    : '';
  return `${hubCard}${autoCard}<div class="settings-tool-grid">${toolCards}</div>${logHtml}`;
}

function summarizeAgentPermission(entry) {
  const c = entry?.config || {};
  const s = entry?.state || {};
  const mode = c.approvalMode || 'ask';
  let whenAsks = PERM_WHEN_ASKS[mode] || PERM_WHEN_ASKS.ask;
  if (mode === 'yolo') {
    const mins = c.yoloExpiresAt ? Math.max(0, Math.round((Date.parse(c.yoloExpiresAt) - Date.now()) / 60000)) : 0;
    whenAsks = mins > 0 ? t('Timed full auto, {n}m left', { n: mins }) : t('Timed full auto ended, asks again');
  }
  let writable = t('None (chat only)');
  if (c.provider !== 'openai-compat') {
    if (mode === 'read-only') writable = t('None (read-only)');
    else if (!c.worktree) writable = c.cwd || t('The project folder');
    else if (s.worktree?.path) writable = t('Worktree: {path}', { path: s.worktree.path });
    else writable = c.cwd ? t('Its own git worktree of {folder}', { folder: c.cwd }) : t('Its own git worktree of the project folder');
    if (Array.isArray(c.readOnlyDirs) && c.readOnlyDirs.length) writable += ` · ${tn(c.readOnlyDirs.length, '{n} pinned read-only', '{n} pinned read-only')}`;
  }
  const network = c.provider === 'openai-compat' ? (c.baseUrl ? t('API endpoint only ({url})', { url: c.baseUrl }) : t('API endpoint only (no shell)'))
    : mode === 'read-only' ? t('Restricted (read-only sandbox)') : c.provider === 'codex' ? t('Sandbox restricted (Codex default)') : t('CLI / tool network policy');
  return { writable, network, whenAsks, mode };
}

export function renderComputerUseSection(computerStatus = null, opts = {}) {
  if (opts?.isOwner === false) return '';
  const st = computerStatus && typeof computerStatus === 'object' ? computerStatus : {};
  const enabled = Boolean(st.enabled);
  const pendingCount = Math.max(0, Number(st.pendingCount || 0));
  const auditCount = Math.max(0, Number(st.auditCount || 0));
  const auditRootHash = String(st.auditRootHash || st.root_hash || '').trim();
  const busy = Boolean(opts?.busy);
  const exporting = Boolean(opts?.exporting);
  const dis = busy ? ' disabled' : '';

  const toggleBtn = enabled
    ? btn('btn-danger btn-xs computer-toggle-btn is-killswitch', `${iconSvg('stop')}<span>${busy ? t('Turning off…') : t('Turn Off Computer Use')}</span>`, `data-toggle-computer-use="disable"${dis}`)
    : btn('btn-secondary btn-xs computer-toggle-btn', `${iconSvg('shield')}<span>${busy ? t('Turning on…') : t('Turn On Computer Use')}</span>`, `data-toggle-computer-use="enable"${dis}`);
  // Set only after an export, which is when the hub re-checks the whole chain.
  const checkBadge = opts?.auditVerified === true
    ? `<span class="tag-pill computer-hash-badge is-verified" title="${t('Every entry matches its checksum. Last one: {hash}', { hash: escHtml(auditRootHash) })}">${iconSvg('checkCircle')}<span>${t('Log verified')}</span></span>`
    : opts?.auditVerified === false
      ? `<span class="tag-pill computer-hash-badge is-warn" title="${t('At least one entry no longer matches its checksum')}">${iconSvg('alert')}<span>${t('Log was changed')}</span></span>`
      : '';

  const titleRow = `<div class="computer-use-title-row">
    <h3>${t('Computer Use')}</h3>
    <span class="tag-pill computer-status-badge ${enabled ? 'is-enabled' : 'is-disabled'}">${enabled ? t('On') : t('Off')}</span>
  </div>`;
  const cardDesc = t('Lets agents use your mouse and keyboard. Each action waits for your approval in <strong>Needs You</strong> and is written to an audit log.');
  return `<section class="settings-card computer-use-card${enabled ? ' is-enabled' : ''}" aria-label="${t('Computer Use')}">
    ${cardHead(titleRow, cardDesc)}
    <div class="computer-use-controls">
      ${toggleBtn}
      <label class="computer-read-check">
        <input type="checkbox" data-toggle-computer-read-approval="1"${st.requireApprovalForRead !== false ? ' checked' : ''}${dis} />
        <span>${escHtml(t('Require approval for screenshots & window lists too'))}</span>
      </label>
    </div>
    <div class="computer-use-audit-bar">
      <div class="computer-use-audit-meta">
        <span class="mono-meta">${auditCount ? plural(auditCount, 'audit entry', 'audit entries') : t('No desktop actions recorded yet')}</span>
        ${pendingCount > 0 ? `<span class="tag-pill computer-pending-pill">${tn(pendingCount, '{n} pending', '{n} pending')}</span>` : ''}
        ${checkBadge}
      </div>
      ${btn('btn-secondary btn-xs computer-audit-btn', `${iconSvg('download')}<span>${exporting ? t('Exporting…') : t('Export Computer Audit')}</span>`, `data-export-computer-audit="1"${exporting ? ' disabled' : ''}`)}
    </div>
  </section>`;
}

export function renderSafetySettingsTab({
  settings = {}, paused = false, rules = [], protectedFolders = [], agents = [], allAgents = [],
  runnersEnabled = true, computerStatus = null, computerBusy = false, computerExporting = false, computerAuditVerified = null, isOwner = true,
} = {}) {
  const agentList = Array.isArray(agents) ? agents : [];
  const permsHtml = agentList.length
    ? `<div class="settings-perm-wrap"><table class="settings-perm-table"><thead><tr><th>${t('Agent')}</th><th>${t('Writable folder')}</th><th>${t('Network')}</th><th>${t('When it asks')}</th><th></th></tr></thead><tbody>${agentList.map((entry) => {
        const c = entry.config || {};
        const p = summarizeAgentPermission(entry);
        return `<tr>
          <td><strong>@${escHtml(c.id)}</strong><div class="mono-meta">${escHtml(PROVIDER_NAMES[c.provider] || c.provider || '')}${c.enabled === false ? ` · ${t('disabled')}` : ''}</div></td>
          <td class="mono-meta">${escHtml(p.writable)}</td>
          <td class="mono-meta">${escHtml(p.network)}</td>
          <td class="mono-meta">${p.mode === 'yolo' ? `<span class="tag-pill sev-high">${escHtml(p.whenAsks)}</span>` : escHtml(p.whenAsks)}</td>
          <td>${btn('btn-secondary btn-xs', t('Edit'), `data-settings-edit-agent="${escHtml(c.id)}"`)}</td>
        </tr>`;
      }).join('')}</tbody></table></div>`
    : `<p class="mono-meta">${t('No agents yet.')} ${btn('btn-secondary btn-xs', t('Add an AI'), 'data-settings-open="agents"')}</p>`;

  const rulesHtml = rules.length
    ? `<ul class="settings-rules-list">${rules.map((r) =>
        `<li><span class="mono-meta"><strong>${escHtml(r.tool_name)}</strong> · <code>${escHtml(r.pattern)}</code> · ` +
        `${r.agent_id ? `@${escHtml(r.agent_id)}` : t('all agents')}</span>` +
        `${btn('btn-secondary btn-xs', t('Revoke'), `data-settings-revoke-rule="${escHtml(r.id)}"`)}</li>`).join('')}</ul>`
    : `<p class="mono-meta">${t('No rules yet. "Always allow" on an approval card adds one.')}</p>`;
  const foldersHtml = protectedFolders.length
    ? `<ul class="settings-path-list">${protectedFolders.map((f) => `<li class="mono-meta"><code>${escHtml(f)}</code></li>`).join('')}</ul>`
    : `<p class="mono-meta">${t('None. List folders under <code>runners.protectedFolders</code> in <code>hub.config.json</code>. Claude Code\'s edit tools are blocked there. Other agents are refused only when they ask for permission.')}</p>`;

  const restricted = (Array.isArray(allAgents) ? allAgents : []).filter((a) => a && a.id !== 'system' && (a.metadata?.removed_at || a.metadata?.excluded_channels?.length > 0));
  const restrictedSection = restricted.length
    ? `<section class="settings-card">
        <h3>${t('Removed Agents ({n})', { n: restricted.length })}</h3>
        <p class="mono-meta">${t('They cannot read or post until you add them back.')}</p>
        <ul class="settings-rules-list">${restricted.map((a) => {
          const removed = Boolean(a.metadata?.removed_at);
          const ex = Array.isArray(a.metadata?.excluded_channels) ? a.metadata.excluded_channels : [];
          const detail = removed ? `<span class="tag-pill">${t('Removed from Utazora')}</span>` : ex.map((ch) => `<span class="tag-pill">${t('Removed from #{room}', { room: escHtml(ch) })}</span>`).join(' ');
          const btns = removed ? btn('btn-primary btn-xs', t('Restore'), `data-settings-restore-agent="${escHtml(a.id)}"`)
            : ex.map((ch) => btn('btn-secondary btn-xs', t('Add to #{room}', { room: escHtml(ch) }), `data-settings-restore-agent="${escHtml(a.id)}" data-channel="${escHtml(ch)}"`)).join('');
          const alt = a.display_name && a.display_name !== a.id ? ` (${escHtml(a.display_name)})` : '';
          return `<li><span class="mono-meta"><strong>@${escHtml(a.id)}</strong>${alt} ${detail}</span>` +
            `<span class="settings-restricted-actions">${btns}</span></li>`;
        }).join('')}</ul>
      </section>`
    : '';

  const pauseBtn = btn(`${paused ? 'btn-primary' : 'btn-danger'} btn-xs`, paused ? t('Resume All Agents') : t('Pause All Agents'), `data-settings-toggle-pause="${paused ? 'resume' : 'pause'}"`);
  const permsSection = runnersEnabled
    ? `<section class="settings-card">
        ${cardHead(`<h3>${t('Agent Permissions ({n})', { n: agentList.length })}</h3>`, t('Where each built-in agent can write, what it can reach, and when it asks you.'), pauseBtn)}
        ${permsHtml}
      </section>`
    : '';
  return `${permsSection}
    ${restrictedSection}
    ${renderComputerUseSection(computerStatus, { isOwner, busy: computerBusy, exporting: computerExporting, auditVerified: computerAuditVerified })}
    <form class="settings-card" data-settings-safety-form="1">
      <h3>${escHtml(t('Defaults & Limits'))}</h3>
      <div class="form-grid two-col">
        <label class="field-label"><span>${t('Default approval mode for new agents')}</span><select class="field-select" name="defaultApprovalMode">${optTags(settings.defaultApprovalMode ? APPROVAL_MODES : [['', t('Called AIs: Auto-Safe, others: Ask first')], ...APPROVAL_MODES], settings.defaultApprovalMode || '')}</select></label>
        <label class="field-label"><span>${t('Agent-to-agent messages in a row before a pause (1–20)')}</span><input class="field-input mono-input" type="number" name="maxHops" min="1" max="20" value="${Number(settings.maxHops || 4)}" /></label>
      </div>
      <div class="form-actions"><button type="submit" class="btn-primary btn-xs">${t('Save')}</button></div>
    </form>
    <section class="settings-card">
      <h3>${t('Saved Approval Rules ({n})', { n: rules.length })}</h3>
      <p class="mono-meta">${t('A rule never covers git push, publishing, payments or on-chain transactions.')}</p>
      ${rulesHtml}
    </section>
    <section class="settings-card"><h3>${t('Protected Folders')}</h3>${foldersHtml}</section>`;
}

function toEpochMs(ts) {
  if (ts == null || ts === '') return NaN;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : NaN;
  const s = String(ts).trim();
  return /^\d+$/.test(s) ? Number(s) : Date.parse(s);
}

const formatInviteRelTime = (ts) => {
  const ms = toEpochMs(ts);
  return Number.isFinite(ms) ? formatRelativeTime(new Date(ms).toISOString()) : formatRelativeTime(ts);
};

function formatInviteExpiryLabel(expiresAt, nowMs = Date.now()) {
  if (expiresAt == null || expiresAt === '') return t('no expiry');
  const expMs = toEpochMs(expiresAt);
  if (!Number.isFinite(expMs)) return t('expires {when}', { when: expiresAt });
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) return t('expired {when}', { when: formatInviteRelTime(expMs) });
  const mins = Math.max(1, Math.round(diffMs / 60000));
  if (mins < 60) return t('expires in {n}m', { n: mins });
  const hrs = Math.round(mins / 60);
  return hrs < 48 ? t('expires in {n}h', { n: hrs }) : t('expires in {n}d', { n: Math.round(hrs / 24) });
}

const LOOPBACK_URL_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/i;

/** HTTPS addresses the owner allowed: a proxy or tunnel of their own, or Tailscale where the hub cannot detect it. */
function allowedHttpsUrls(ra) {
  const ts = ra?.tailscale;
  return (Array.isArray(ra?.allowedOrigins) ? ra.allowedOrigins : []).filter((o) => /^https:\/\//i.test(o)
    && !/^https:\/\/(?:chatgpt\.com|chat\.openai\.com)$/i.test(o) && !LOOPBACK_URL_RE.test(o)
    && !(ts?.running && o === ts.httpsUrl) && !(ts?.installed && !ts.running && /\.ts\.net(?::\d+)?$/i.test(o)));
}

/** The address another device can open right now, or '' while the hub only answers on this computer. */
export function reachableHubUrl(ra) {
  const url = (v) => String(v || '').trim();
  const tailscale = ra?.tailscale?.running ? url(ra.tailscale.httpsUrl) : '';
  const allowed = Array.isArray(ra?.allowedOrigins) ? ra.allowedOrigins : [];
  return (ra?.tunnel?.running && url(ra.tunnel.url)) || (allowed.includes(tailscale) && tailscale) || allowedHttpsUrls(ra)[0] || url(ra?.lanUrls?.[0]);
}

export function renderTeammateInvitesSection({ invites = [], createdInvite = null, creating = false, error = '', isOwner = true, baseUrl = '', reachableUrl = '', nowMs = Date.now() } = {}) {
  if (!isOwner) return '';
  const list = Array.isArray(invites) ? invites : [];
  const rawJoin = createdInvite ? String(createdInvite.join_url || (createdInvite.raw_token ? `/join?invite=${encodeURIComponent(createdInvite.raw_token)}` : '')) : '';
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const joinUrl = rawJoin && rawJoin.startsWith('/') && cleanBase ? `${cleanBase}${rawJoin}` : rawJoin;
  // Created from this computer the link says 127.0.0.1, which is nowhere on a teammate's machine.
  const shareUrl = LOOPBACK_URL_RE.test(joinUrl) && reachableUrl ? joinUrl.replace(/^https?:\/\/[^/]+/i, reachableUrl.replace(/\/+$/, '')) : joinUrl;
  const createdHandle = String(createdInvite?.invite?.handle || '').trim();

  const localOnly = LOOPBACK_URL_RE.test(shareUrl);
  const inviteQr = shareUrl && !localOnly
    ? renderQrSvg(shareUrl, { label: t('QR code for teammate invite link') })
    : '';
  const createdBoxHtml = shareUrl
    ? `<div class="invite-link-box" role="status" aria-live="polite">
        <div class="invite-link-head">
          <strong>${createdHandle ? t('Invite link for @{name}', { name: escHtml(createdHandle) }) : t('Teammate invite link')}</strong>
          <div class="invite-link-actions">${btn('btn-primary btn-xs', `${iconSvg('copy')}<span>${t('Copy Link')}</span>`, `data-copy-invite-link="${escHtml(shareUrl)}"`)}${btn('btn-secondary btn-xs', t('Done'), 'data-dismiss-invite-link="1"')}</div>
        </div>
        <code class="invite-link-code">${escHtml(shareUrl)}</code>
        ${inviteQr ? `<details class="remote-qr-details"><summary>${t('Scan invite QR code on phone')}</summary><div class="remote-qr-body">${inviteQr}<span class="mono-meta">${t('Drawn on this device; the link is not sent anywhere.')}</span></div></details>` : ''}
        <p class="invite-helper-text">${localOnly
          ? t('This link only opens on this computer. Start a tunnel under Remote Access below and it switches to an address your teammate can open.')
          : t('Send this to your teammate. It is shown once.')}</p>
      </div>`
    : '';

  const rowsHtml = list.length
    ? `<ul class="invite-list">${list.map((inv) => {
        const isRevoked = Boolean(inv?.revoked_at);
        const expMs = toEpochMs(inv?.expires_at);
        const isExpired = !isRevoked && Number.isFinite(expMs) && expMs <= nowMs;
        const [stCls, stLbl] = isRevoked ? ['invite-status-revoked', t('Revoked')] : isExpired ? ['invite-status-expired', t('Expired')] : ['invite-status-active', t('Active')];
        const handle = String(inv?.handle || '').trim();
        const displayName = String(inv?.display_name || '').trim();
        const meta = [
          inv?.created_at != null ? t('created {when}', { when: formatInviteRelTime(inv.created_at) }) : '',
          isRevoked ? t('revoked {when}', { when: formatInviteRelTime(inv.revoked_at) }) : formatInviteExpiryLabel(inv?.expires_at, nowMs),
          inv?.last_used_at != null ? t('last used {when}', { when: formatInviteRelTime(inv.last_used_at) }) : t('never used'),
        ].filter(Boolean).join(' · ');
        const id = escHtml(String(inv?.id ?? ''));
        return `<li class="invite-row${isRevoked ? ' is-revoked' : ''}" data-invite-id="${id}">
          <div class="invite-row-main">
            <div class="invite-row-ident">
              <strong class="invite-handle">@${escHtml(handle)}</strong>
              ${displayName && displayName !== handle ? `<span class="invite-display-name">${escHtml(displayName)}</span>` : ''}
              <span class="tag-pill ${stCls}">${stLbl}</span>
            </div>
            <div class="invite-row-meta mono-meta">${escHtml(meta)}</div>
          </div>
          <div class="invite-row-actions">${!isRevoked ? btn('btn-secondary btn-xs', t('Revoke'), `data-revoke-invite="${id}"`) : ''}</div>
        </li>`;
      }).join('')}</ul>`
    : `<p class="empty-inline mono-meta">${t('No invites yet.')}</p>`;

  return `<section class="settings-card invite-settings-card" aria-label="${t('Teammate Invites')}">
    ${cardHead(`<h3>${t('Teammate Invites')}</h3>`, t('Teammates chat under their own handle. They cannot see secrets or owner settings.'))}
    <form class="invite-create-form" data-invite-create-form="1" autocomplete="off">
      <div class="invite-form-grid">
        <label class="field-label"><span>${t('Handle')}</span><input class="field-input mono-input" type="text" name="handle" required maxlength="32" placeholder="alex" autocomplete="off" /></label>
        <label class="field-label"><span>${t('Display name (optional)')}</span><input class="field-input" type="text" name="display_name" maxlength="64" placeholder="Alex" autocomplete="off" /></label>
        <label class="field-label"><span>${t('Link expiry')}</span><select class="field-select" name="ttl_hours">${optTags(INVITE_TTLS, '168')}</select></label>
      </div>
      <div class="form-actions"><button type="submit" class="btn-primary btn-xs" data-create-invite="1"${creating ? ' disabled' : ''}>${creating ? t('Creating…') : t('Create Invite Link')}</button></div>
    </form>
    ${error ? `<p class="form-error" role="alert">${escHtml(error)}</p>` : ''}${createdBoxHtml}${rowsHtml}
  </section>`;
}

function resolvePort(ra, fallbackUrl) {
  const port = Number(ra?.port || 0);
  if (Number.isFinite(port) && port > 0) return port;
  try { return Number(new URL(String(ra?.localUrl || fallbackUrl || 'http://127.0.0.1:18790')).port) || 18790; } catch { return 18790; }
}

export function renderRemoteAccessSection(remoteAccess = null, opts = {}) {
  if (opts?.isOwner === false) return '';
  const ra = remoteAccess && typeof remoteAccess === 'object' ? remoteAccess : null;
  const busy = Boolean(opts?.busy ?? opts?.togglingChatGPT);
  const tunnelBusy = Boolean(opts?.tunnelBusy);
  const pairBusy = Boolean(opts?.pairBusy);
  const pairCode = opts?.pairCode && typeof opts.pairCode === 'object' ? opts.pairCode : null;
  const pushBusy = Boolean(opts?.pushBusy);
  const pushMsg = String(opts?.pushStatusMsg || '').trim();
  const port = resolvePort(ra, opts?.fallbackBaseUrl);
  const lanUrls = Array.isArray(ra?.lanUrls) ? ra.lanUrls.map((u) => String(u || '').trim()).filter(Boolean) : [];
  const ts = ra?.tailscale && typeof ra.tailscale === 'object' ? ra.tailscale : null;
  const tsHttpsUrl = ts?.running && ts?.httpsUrl ? String(ts.httpsUrl).trim() : '';
  const tsDnsName = String(ts?.dnsName || '').trim();
  const tunnel = ra?.tunnel && typeof ra.tunnel === 'object' ? ra.tunnel : {};
  const tunnelUrl = tunnel.running && tunnel.url ? String(tunnel.url).trim() : '';
  const cfInstalled = ra?.tunnelAvailable?.cloudflared?.installed;
  const push = ra?.push && typeof ra.push === 'object' ? ra.push : {};
  const pushCount = Math.max(0, Number(push.count || 0));
  const allowedOrigins = Array.isArray(ra?.allowedOrigins) ? ra.allowedOrigins : Array.isArray(opts?.fallbackOrigins) ? opts.fallbackOrigins : [];
  const chatgptEnabled = typeof ra?.chatgptOriginsEnabled === 'boolean'
    ? ra.chatgptOriginsEnabled : allowedOrigins.some((o) => String(o || '').trim().toLowerCase() === 'https://chatgpt.com');
  const tsFunnelCmd = String(ra?.tunnelCommands?.tailscaleFunnel || `tailscale funnel ${port}`).trim();
  const serveCmd = `<code>tailscale serve --bg http://127.0.0.1:${port}</code>`;

  // Tailscale running is not enough: the hub refuses the address until it is on the allow list.
  const tsAllowed = Boolean(tsHttpsUrl) && allowedOrigins.includes(tsHttpsUrl);
  const ownUrls = allowedHttpsUrls({ ...ra, allowedOrigins });
  const tsMeta = [tsDnsName && !tsHttpsUrl.includes(tsDnsName) ? tsDnsName : '', String(ts?.ip || '').trim()].filter(Boolean).join(' · ');
  const urlRows = [
    tunnelUrl
      ? remoteCopyRow({
          rowCls: 'remote-url-row is-tailscale',
          mainCls: 'remote-url-main',
          badgeHtml: `<span class="tag-pill st-active remote-url-badge">${t('Quick Tunnel')}</span>`,
          code: tunnelUrl,
          meta: t('Temporary. Ends when you stop it or close Utazora.'),
          copyLabel: t('Quick Tunnel HTTPS URL copied'),
        })
      : '',
    tsAllowed
      ? remoteCopyRow({
          rowCls: 'remote-url-row is-tailscale',
          mainCls: 'remote-url-main',
          badgeHtml: '<span class="tag-pill st-active remote-url-badge">Tailscale HTTPS</span>',
          code: tsHttpsUrl,
          meta: tsMeta,
          copyLabel: t('Tailscale HTTPS URL copied'),
        })
      : '',
    ...ownUrls.map((url) => remoteCopyRow({ rowCls: 'remote-url-row', mainCls: 'remote-url-main', badgeHtml: `<span class="tag-pill remote-url-badge">${t('Allowed HTTPS')}</span>`, code: url, copyLabel: t('HTTPS URL copied') })),
    ...lanUrls.map((url) => remoteCopyRow({ rowCls: 'remote-url-row', mainCls: 'remote-url-main', badgeHtml: `<span class="tag-pill remote-url-badge">${t('LAN')}</span>`, code: url, copyLabel: t('LAN URL copied') })),
  ].join('');
  const phoneUrl = reachableHubUrl({ ...ra, allowedOrigins });
  const lanAddress = String(ra?.lanAddress || '').trim();
  const waysIn = [
    `${t('<strong>Quick Tunnel</strong> gives you a temporary HTTPS address through Cloudflare.')}${cfInstalled === false
      ? ` ${t('It needs <code>cloudflared</code>: <code>winget install Cloudflare.cloudflared</code> or <code>brew install cloudflared</code>.')}` : ''}`,
    tsHttpsUrl
      ? t('<strong>Tailscale</strong> is running. Run {command}, then allow <code>{address}</code>.', { command: serveCmd, address: escHtml(tsHttpsUrl) })
      : ts?.installed ? t('<strong>Tailscale</strong> is installed but not running. Start it for a private address.') : t('<strong>Tailscale</strong> was not found. Install it on both devices for a private address.'),
    // 0.0.0.0 keeps 127.0.0.1 working for the apps on this computer. The desktop app sets its own address.
    lanAddress && !isDesktopShell() ? t('<strong>Same network:</strong> restart Utazora with <code>AGENT_HUB_HOST=0.0.0.0</code> and <code>AGENT_HUB_ALLOWED_ORIGINS={address}</code>.', { address: `http://${escHtml(lanAddress)}:${port}` }) : '',
  ].filter(Boolean);
  // Not said before the hub has told where it answers, nor on a page that was opened at another address.
  const onlyHere = !phoneUrl && Array.isArray(ra?.lanUrls) && (typeof location === 'undefined' || LOOPBACK_URL_RE.test(location.origin));
  const waysInHtml = !onlyHere ? '' : `<p class="remote-hint-text">${t('Right now Utazora only answers on this computer. Any one of these opens it to your phone:')}</p>
      <ul class="remote-hint-text remote-ways-in">${waysIn.map((way) => `<li>${way}</li>`).join('')}</ul>`;
  const tsHintHtml = tsAllowed ? `<p class="remote-hint-text">${t('The Tailscale address needs {command} on this computer.', { command: serveCmd })}</p>` : '';
  const chatgptBtnLabel = chatgptEnabled ? t('Stop Allowing chatgpt.com') : t('Allow chatgpt.com');
  const chatgptBtn = btn(
    `${chatgptEnabled ? 'btn-secondary' : 'btn-primary'} btn-xs remote-chatgpt-toggle`,
    `${iconSvg('shield')}<span>${chatgptBtnLabel}</span>`,
    `data-toggle-chatgpt-origins="${chatgptEnabled ? 'disable' : 'enable'}"${busy ? ' disabled' : ''}`,
  );

  const tunnelBtn = tunnelUrl
    ? btn('btn-danger btn-xs', `${iconSvg('stop')}<span>${tunnelBusy ? t('Stopping…') : t('Stop Quick Tunnel')}</span>`, `data-remote-tunnel="stop"${tunnelBusy ? ' disabled' : ''}`)
    : btn('btn-primary btn-xs', `${iconSvg('plug')}<span>${tunnelBusy ? t('Starting…') : t('Start Quick Tunnel')}</span>`, `data-remote-tunnel="start"${tunnelBusy ? ' disabled' : ''}`);
  const tsBtn = tsHttpsUrl
    ? btn('btn-secondary btn-xs', tsAllowed ? t('Stop Allowing Tailscale') : t('Allow Tailscale Address'), `data-remote-origin="${escHtml(tsHttpsUrl)}" data-remote-origin-action="${tsAllowed ? 'remove' : 'add'}"${busy ? ' disabled' : ''}`)
    : '';
  // A sign-in QR is only worth showing once a phone can open the address in it.
  const pairBtn = phoneUrl ? btn(
    'btn-secondary btn-xs',
    `<span>${pairBusy ? t('Creating…') : t('Show Sign-In QR Code')}</span>`,
    `data-remote-pair-qr="1"${pairBusy ? ' disabled' : ''}`,
  ) : '';

  const pairUrl = String(pairCode?.pair_url || '').trim();
  const pairQrSvg = pairUrl ? renderQrSvg(pairUrl, { label: t('Single-use phone sign-in QR code') }) : '';
  const pairBoxHtml = pairQrSvg
    ? `<div class="remote-pair-box" role="status" aria-live="polite">
        <div class="remote-pair-head">
          <strong>${t('Scan with your phone to sign in')}</strong>
          <div class="remote-pair-actions">
            ${btn('btn-secondary btn-xs', `${iconSvg('copy')}<span>${t('Copy Link')}</span>`, `data-copy-remote-text="${escHtml(pairUrl)}" data-copy-label="${t('Single-use sign-in link copied')}"`)}
            ${btn('btn-secondary btn-xs', t('Dismiss'), 'data-dismiss-pair-qr="1"')}
          </div>
        </div>
        <div class="remote-qr-body">
          ${pairQrSvg}
          <div class="remote-qr-copy">
            <code class="remote-qr-url">${escHtml(pairUrl)}</code>
            <span class="mono-meta">${t('Works once, for 3 minutes. It does not contain your room token.')}</span>
          </div>
        </div>
      </div>`
    : '';

  const phoneQrSvg = !pairQrSvg && phoneUrl ? renderQrSvg(phoneUrl, { label: t('QR code for {address}', { address: phoneUrl }) }) : '';
  const phoneQrHtml = phoneQrSvg
    ? `<details class="remote-qr-details">
        <summary>${t('QR code for the address only ({kind})', { kind: tunnelUrl ? t('Quick Tunnel') : tsAllowed ? 'Tailscale HTTPS' : ownUrls.length ? t('Allowed HTTPS') : t('LAN') })}</summary>
        <div class="remote-qr-body">
          ${phoneQrSvg}
          <div class="remote-qr-copy">
            <strong>${t('Opens this address on your phone')}</strong>
            <code class="remote-qr-url">${escHtml(phoneUrl)}</code>
          </div>
        </div>
      </details>`
    : '';

  const pushBadge = pushCount > 0
    ? `<span class="tag-pill st-active remote-origin-pill">${tn(pushCount, 'On for {n} device', 'On for {n} devices')}</span>`
    : `<span class="tag-pill remote-origin-pill">${t('Off')}</span>`;
  const pushActions = [
    btn('btn-primary btn-xs', `${iconSvg('checkCircle')}<span>${pushBusy ? t('Working…') : t('Turn On for This Device')}</span>`, `data-webpush-action="subscribe"${pushBusy ? ' disabled' : ''}`),
    pushCount > 0 ? btn('btn-secondary btn-xs', t('Send Test'), `data-webpush-action="test"${pushBusy ? ' disabled' : ''}`) : '',
    pushCount > 0 ? btn('btn-secondary btn-xs', t('Turn Off'), `data-webpush-action="unsubscribe"${pushBusy ? ' disabled' : ''}`) : '',
  ].filter(Boolean).join('');

  // Only the computer itself may change this, and only where there are real terminals.
  const terminals = opts?.terminals;
  const terminalsHtml = !terminals?.ready || !terminals.local ? '' : `<div class="remote-access-block">
      <div class="remote-block-head">
        <h4 class="remote-block-title">${t('Terminals on Other Devices')}</h4>
        <span class="tag-pill ${terminals.remote ? 'st-active' : ''} remote-origin-pill">${terminals.remote ? t('On') : t('Off')}</span>
      </div>
      <p class="remote-hint-text">${t('Lets you use the terminals here from your phone. Whoever gets into your room as the owner can then run anything on this computer.')}</p>
      <div class="remote-action-row">${btn('btn-secondary btn-xs', terminals.remote ? t('Turn Off') : t('Turn On'), `data-terminals-remote="${terminals.remote ? 'off' : 'on'}"`)}</div>
    </div>`;

  const page = opts?.livePage;
  const livePageHtml = !page?.local || page.reason === 'node' ? '' : `<div class="remote-access-block">
      <div class="remote-block-head">
        <h4 class="remote-block-title">${escHtml(t('Live Page on Other Devices'))}</h4>
        <span class="tag-pill ${page.remote ? 'st-active' : ''} remote-origin-pill">${escHtml(page.remote ? t('On') : t('Off'))}</span>
      </div>
      <p class="remote-hint-text">${escHtml(t('Lets you use the page in the browser panel from your phone. Whoever gets into your room as the owner can then click and type in the sites that run on this computer. Off, other devices get still pictures.'))}</p>
      <div class="remote-action-row">${btn('btn-secondary btn-xs', escHtml(page.remote ? t('Turn Off') : t('Turn On')), `data-browser-remote="${page.remote ? 'off' : 'on'}"`)}</div>
    </div>`;

  return `<section class="settings-card remote-access-card" aria-label="${t('Remote Access')}">
    ${cardHead(`<h3>${t('Remote Access')}</h3>`, t('Open your rooms on your phone, get alerts while you are away, or connect ChatGPT.'))}
    <div class="remote-access-block">
      <div class="remote-block-head"><h4 class="remote-block-title">${escHtml(t('Phone & LAN URLs'))}</h4>${tunnelUrl ? `<span class="tag-pill st-active remote-origin-pill">${t('Tunnel Live')}</span>` : tsAllowed ? `<span class="tag-pill st-active remote-origin-pill">${t('Tailscale Allowed')}</span>` : ''}</div>
      ${urlRows ? `<ul class="remote-url-list">${urlRows}</ul>` : ''}
      ${tsHintHtml}${waysInHtml}
      <div class="remote-action-row">${tunnelBtn}${tsBtn}${pairBtn}</div>
      ${pairBoxHtml}${phoneQrHtml}
    </div>
    ${terminalsHtml}${livePageHtml}
    <div class="remote-access-block">
      <div class="remote-block-head">
        <h4 class="remote-block-title">${t('Push Alerts')}</h4>
        ${pushBadge}
      </div>
      <p class="remote-hint-text">${t('Encrypted alerts on this browser or phone for approvals, proposals, held relays, paused or blocked agents, @mentions and failed runs. No account needed.')}</p>
      <div class="remote-action-row">${pushActions}</div>
      ${pushMsg ? `<p class="remote-hint-text mono-meta">${escHtml(pushMsg)}</p>` : ''}
    </div>
    <div class="remote-access-block">
      <div class="remote-block-head">
        <h4 class="remote-block-title">${t('ChatGPT Connector')}</h4>
        <span class="tag-pill ${chatgptEnabled ? 'st-active' : ''} remote-origin-pill">${chatgptEnabled ? t('chatgpt.com allowed') : t('Off')}</span>
      </div>
      <p class="remote-hint-text">${t('ChatGPT needs a public HTTPS address. Start a Quick Tunnel above, or run this command and allow your Tailscale address above. Add the address with <code>/mcp?agent=chatgpt</code> at the end as a connector in ChatGPT, with your room token as the bearer token, then allow chatgpt.com.')}</p>
      <ul class="remote-cmd-list">
        ${remoteCopyRow({ rowCls: 'remote-cmd-row', mainCls: 'remote-cmd-main', badgeHtml: '<span class="remote-cmd-label">Tailscale Funnel</span>', code: tsFunnelCmd, copyLabel: t('Tailscale Funnel command copied') })}
      </ul>
      <div class="remote-action-row">${chatgptBtn}</div>
    </div>
    <div class="remote-access-block remote-audit-block">
      <div class="remote-audit-row">
        <div class="remote-audit-copy">
          <h4 class="remote-block-title">${t('Audit Log')}</h4>
          <p class="remote-hint-text">${t('Room events, tool approvals, file leases and admin actions as JSONL. Each entry includes the hash of the one before it, so an edited file no longer checks out.')}</p>
        </div>
        ${btn('btn-secondary btn-xs remote-audit-btn', `${iconSvg('download')}<span>${t('Export Audit Log')}</span>`, 'data-export-audit-jsonl="1"')}
      </div>
    </div>
  </section>`;
}

export function renderConnectionsSettingsTab({
  effective = {}, activeWorkspace = null, invites = [], createdInvite = null, creatingInvite = false,
  inviteError = '', isOwner = true, nowMs = Date.now(), remoteAccess = null, terminals = null, livePage = null, togglingChatGPT = false,
  remoteTunnelBusy = false, remotePairBusy = false, remotePairCode = null, webPushBusy = false, webPushStatusMsg = '', canInstallApp = false,
} = {}) {
  const origins = Array.isArray(remoteAccess?.allowedOrigins) ? remoteAccess.allowedOrigins : Array.isArray(effective.allowedOrigins) ? effective.allowedOrigins : [];
  const kvRows = [
    [t('Address'), `<code>${escHtml(effective.baseUrl || '')}</code>`],
    [t('Session'), `${escHtml(activeWorkspace?.name || t('Default'))}${activeWorkspace?.cwd ? ` · <code>${escHtml(activeWorkspace.cwd)}</code>` : ''}`],
    [t('Preset'), escHtml(effective.preset || 'general')],
    ...(effective.bridgeEnabled ? [[t('File-Bus Bridge'), t('On')]] : []),
    ...(effective.runnersEnabled ? [] : [[t('Built-in Agents'), t('Off')]]),
    [t('Allowed Web Origins'), origins.length ? origins.map((o) => `<code>${escHtml(o)}</code>`).join(', ') : `<span class="mono-meta">${t('Only this computer')}</span>`],
  ];
  return `<section class="settings-card">
      <h3>${t('This Room')}</h3>
      <dl class="settings-kv">${kvRows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <div class="settings-action-row">
        ${isOwner ? btn('btn-secondary btn-xs', t('Open Setup Wizard'), 'data-settings-open="onboarding"') : ''}
        ${btn('btn-secondary btn-xs', t('Add AI'), 'data-settings-open="connect"')}
        ${effective.runnersEnabled ? btn('btn-secondary btn-xs', t('Agents'), 'data-settings-open="agents"') : ''}
        ${canInstallApp ? btn('btn-secondary btn-xs', t('Install App'), 'data-install-app="1"') : ''}
      </div>
    </section>
    ${renderTeammateInvitesSection({ invites, createdInvite, creating: creatingInvite, error: inviteError, isOwner, baseUrl: effective.baseUrl || '', reachableUrl: reachableHubUrl({ ...remoteAccess, allowedOrigins: origins }), nowMs })}
    ${renderRemoteAccessSection(remoteAccess, {
      isOwner, terminals, livePage, busy: togglingChatGPT, fallbackBaseUrl: effective.baseUrl || '', fallbackOrigins: origins,
      tunnelBusy: remoteTunnelBusy, pairBusy: remotePairBusy, pairCode: remotePairCode,
      pushBusy: webPushBusy, pushStatusMsg: webPushStatusMsg,
    })}`;
}

export function renderWebhooksSettingsTab({
  webhook = {}, testResult = null, saving = false, testing = false,
  telegramBridge = null, telegramTestResult = null, telegramSaving = false, telegramTesting = false, channels = [], outsideHtml = '',
} = {}) {
  const cfg = webhook && typeof webhook === 'object' ? webhook : {};
  const enabled = Boolean(cfg.enabled);
  const kind = WEBHOOK_PROVIDERS.some(([id]) => id === cfg.kind) ? cfg.kind : 'ntfy';
  const hasToken = Boolean(cfg.has_token);
  const events = new Set(Array.isArray(cfg.events) ? cfg.events : ['proposal', 'blocked', 'budget', 'mention']);

  return `${outsideHtml}
    ${renderTelegramBridgeCard({ bridge: telegramBridge || {}, channels, testResult: telegramTestResult, saving: telegramSaving, testing: telegramTesting })}
    <form class="settings-card" data-settings-webhook-form="1" autocomplete="off">
      ${cardHead(`<h3>${t('Webhook Alerts')}</h3>`, t('Posts the events you pick to ntfy, Slack, Discord, Telegram or your own URL. It never sends whole conversations.'), settingsSwitch('enabled', enabled))}
      <div class="form-grid two-col">
        <label class="field-label"><span>${t('Provider')}</span><select class="field-select" name="kind" data-webhook-kind="1">${optTags(WEBHOOK_PROVIDERS, kind)}</select></label>
        <label class="field-label">
          <span>${t('Webhook URL (HTTPS)')}</span>
          <input class="field-input mono-input" type="url" name="url" value="${escHtml(String(cfg.url || ''))}" placeholder="${t('https://ntfy.sh/your-topic or https://discord.com/api/webhooks/…')}" />
        </label>
        <label class="field-label">
          <span class="webhook-token-label"><span>${t('Token (optional)')}</span>${hasToken ? `<span class="tag-pill st-active">${t('Token saved')}</span>` : ''}</span>
          <input class="field-input mono-input" type="password" name="token" autocomplete="new-password" placeholder="${hasToken ? t('Saved. Leave blank to keep it.') : t('Bearer or bot token')}" />
        </label>
        <label class="field-label${kind === 'telegram' ? '' : ' hidden'}" data-webhook-telegram-wrap="1">
          <span>${t('Telegram Chat ID')}</span>
          <input class="field-input mono-input" type="text" name="chat_id" value="${escHtml(String(cfg.chat_id || ''))}" placeholder="-1001234567890" />
        </label>
      </div>
      <div class="field-label"><span>${t('Send alerts for')}</span>${checkChips('events', WEBHOOK_EVENTS, events)}</div>
      ${testResult ? `<p class="test-result ${testResult.ok ? 'ok' : 'bad'}" aria-live="polite">${escHtml(testResult.message || (testResult.ok ? t('Test webhook delivered.') : t('Webhook test failed.')))}</p>` : ''}
      <div class="form-actions">
        ${btn('btn-secondary btn-xs', testing ? t('Sending test…') : t('Send Test'), `data-settings-test-webhook="1"${testing ? ' disabled' : ''}`)}
        <button type="submit" class="btn-primary btn-xs"${saving ? ' disabled' : ''}>${saving ? t('Saving…') : t('Save')}</button>
      </div>
    </form>`;
}

export function renderDataSettingsTab({ dbStats = {}, backups = [], system = null, lastBackup = null } = {}) {
  const volumes = Array.isArray(system?.volumes) ? system.volumes : [];
  const disk = volumes.find((v) => v.labels?.includes('Hub data')) || volumes[0];
  const notes = [
    disk ? t('{size} free on this disk.', { size: formatBytes(disk.free_bytes) }) : '',
    dbStats.fts === false ? t('Full-text search is not available, so search is slower.') : '',
  ].filter(Boolean).join(' ');
  const stats = [
    [Number(dbStats.messages || 0), t('Messages')], [Number(dbStats.workspaces || 1), t('Sessions')],
    [Number(dbStats.channels || 0), t('Rooms')], [Number(dbStats.active_claims || 0), t('Active Scopes')],
    [Number(dbStats.findings || 0), t('Ledger Entries')], [escHtml(formatBytes(dbStats.db_bytes)), t('Database Size')],
  ];
  const backupRows = (backups || []).length
    ? `<ul class="settings-log-list snapshot-list">${backups.map((b) => `<li class="snapshot-row">
        <div class="snapshot-meta">
          <code>${escHtml(b.name)}</code>
          <span class="mono-meta" title="${escHtml(b.created_at || '')}">${escHtml(formatBytes(b.size_bytes ?? b.bytes ?? 0))} · ${escHtml(formatRelativeTime(b.created_at))}</span>
        </div>
        <a class="btn-secondary btn-xs snapshot-download-link" href="${escHtml(`/api/backups/${encodeURIComponent(b.name)}/download`)}" download="${escHtml(b.name)}">${iconSvg('download')}<span>${t('Download')}</span></a>
      </li>`).join('')}</ul>`
    : `<p class="mono-meta">${t('No backups yet.')}</p>`;
  const lastHash = lastBackup?.sha256 ? `, sha256 <code>${escHtml(String(lastBackup.sha256).slice(0, 16))}…</code>` : '';
  const snapDesc = t('A checked copy of the database you can download. It does not include <code>secret.token</code>.');

  return `<section class="settings-card">
      <h3>${escHtml(t('Database & Storage'))}</h3>
      <dl class="settings-kv">${stats.map(([v, l]) => `<dt>${l}</dt><dd>${v}</dd>`).join('')}</dl>
      ${notes ? `<p class="mono-meta">${escHtml(notes)}</p>` : ''}
    </section>
    <section class="settings-card">
      ${cardHead(`<h3>${t('Backups')}</h3>`, snapDesc, btn('btn-primary btn-xs', t('Back Up Now'), 'data-settings-create-backup="1"'))}
      ${lastBackup ? `<p class="test-result ok">${t('Backup saved: {file} ({details})', { file: `<code>${escHtml(lastBackup.name)}</code>`, details: `${escHtml(formatBytes(lastBackup.size_bytes ?? lastBackup.bytes ?? 0))}${lastHash}` })}</p>` : ''}
      ${backupRows}
    </section>
    <section class="settings-card">
      <h3>${t('Export This Session')}</h3>
      <div class="settings-action-row">${btn('btn-secondary btn-xs', t('Export Markdown (.md)'), 'data-settings-export="md"')}${btn('btn-secondary btn-xs', t('Export JSON (.json)'), 'data-settings-export="json"')}</div>
    </section>`;
}
