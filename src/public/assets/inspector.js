// Live MCP Protocol Trace Inspector (strict CSP safe).
import { t } from './i18n.js';
import { escHtml } from './markdown.js';
import { agentHueClass, formatTime, plural } from './views.js';

const fmtMs = (ms) => (ms < 1 ? '<1 ms' : ms >= 100 || Number.isInteger(ms) ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`);
const latencyBucket = (ms) => (ms < 50 ? 'trace-latency-fast' : ms < 300 ? 'trace-latency-mid' : 'trace-latency-slow');
const formatPayloadBytes = (bytes) => {
  const n = Number(bytes);
  return !Number.isFinite(n) || n < 0 ? '—' : n < 1024 ? `${Math.round(n)} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;
};

function normalizeTrace(raw) {
  const call = raw && typeof raw === 'object' ? raw : {};
  const method = String(call.method || ''), tool = String(call.tool || call.tool_name || '');
  const latency = Number(call.latency_ms ?? call.duration_ms ?? call.ms ?? 0);
  return {
    at: call.at || call.timestamp || call.ts || call.created_at || '',
    agent: String(call.agent || call.agent_id || 'anonymous'),
    transport: String(call.transport || 'http').toLowerCase() || 'http',
    method, tool,
    label: tool ? `${tool}${method && method !== 'tools/call' ? ` (${method})` : ''}` : method || 'mcp',
    latencyMs: Number.isFinite(latency) && latency >= 0 ? latency : 0,
    isError: call.ok === false || call.status === 'error' || call.status === 'err' || Boolean(call.error),
    errorText: typeof call.error === 'string' ? call.error : call.error?.message || '',
    bytes: call.bytes ?? call.payload_bytes ?? call.size_bytes ?? null,
  };
}

export function renderMcpInspector(traces = [], filter = { query: '', agent: 'all' }) {
  const list = (Array.isArray(traces) ? traces : []).map(normalizeTrace);
  if (!list.length) return `<div class="empty-state compact"><p>${t('No calls yet. Every call a connected app makes to Utazora shows up here.')}</p></div>`;
  const activeAgent = String(filter?.agent || 'all'), activeLower = activeAgent.toLowerCase();
  const query = String(filter?.query || '').trim(), qLower = query.toLowerCase();
  const agents = [...new Set(list.map((c) => c.agent).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  const ordered = list
    .filter((c) => (activeAgent === 'all' || !activeAgent || c.agent.toLowerCase() === activeLower) &&
      (!qLower || `${c.agent} ${c.transport} ${c.method} ${c.tool} ${c.isError ? 'err error' : 'ok'} ${c.errorText}`.toLowerCase().includes(qLower)))
    .map((item, idx) => ({ item, idx, ms: Date.parse(item.at || '') || 0 }))
    .sort((a, b) => (b.ms !== a.ms ? b.ms - a.ms : b.idx - a.idx))
    .map((x) => x.item);

  const totalCalls = ordered.length;
  const errCount = ordered.filter((c) => c.isError).length;
  const avgMs = totalCalls ? ordered.reduce((sum, c) => sum + c.latencyMs, 0) / totalCalls : 0;
  const agentOptions = [
    `<option value="all"${activeAgent === 'all' ? ' selected' : ''}>${t('All agents ({n})', { n: agents.length })}</option>`,
    ...agents.map((id) => `<option value="${escHtml(id)}"${activeLower === id.toLowerCase() ? ' selected' : ''}>@${escHtml(id)}</option>`),
  ].join('');

  const rowsHtml = ordered.slice(0, 200).map((c) => {
    const title = c.isError ? c.errorText || t('Error response') : t('Success');
    const err = c.isError && c.errorText ? `<span class="trace-err-detail" title="${escHtml(c.errorText)}">${escHtml(c.errorText.slice(0, 80))}</span>` : '';
    return `<tr class="mcp-trace-row${c.isError ? ' is-error' : ''}">` +
      `<td class="mono-meta trace-col-time">${escHtml(formatTime(c.at) || '—')}</td>` +
      `<td class="trace-col-agent"><span class="trace-agent-pill ${agentHueClass(c.agent)}">@${escHtml(c.agent)}</span></td>` +
      `<td class="trace-col-transport"><span class="tag-pill trace-transport trace-transport-${escHtml(c.transport)}">${escHtml(c.transport)}</span></td>` +
      `<td class="trace-col-method"><code class="trace-method">${escHtml(c.label)}</code>${err}</td>` +
      `<td class="trace-col-latency"><span class="trace-latency-pill ${latencyBucket(c.latencyMs)}">${escHtml(fmtMs(c.latencyMs))}</span></td>` +
      `<td class="trace-col-status"><span class="tag-pill ${c.isError ? 'trace-status-err' : 'trace-status-ok'}" title="${escHtml(title)}">${c.isError ? t('err') : t('ok')}</span></td>` +
      `<td class="mono-meta trace-col-bytes">${escHtml(formatPayloadBytes(c.bytes))}</td></tr>`;
  }).join('');

  const headers = [t('Time'), t('Agent'), t('Transport'), t('Tool / Method'), t('Latency'), t('Status'), t('Size')].map((h) => `<th scope="col">${h}</th>`).join('');
  const tableBlock = totalCalls
    ? `<div class="mcp-trace-table-wrap"><table class="mcp-trace-table"><thead><tr>${headers}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`
    : `<div class="empty-state compact"><p>${t('No calls match this filter.')}</p></div>`;
  const summary = totalCalls
    ? `<p class="mono-meta mcp-inspector-summary">${plural(totalCalls, 'call')} · ${t('{time} on average', { time: escHtml(fmtMs(avgMs)) })} · ${errCount ? `<span class="is-error">${plural(errCount, 'error')}</span>` : t('no errors')}</p>` : '';
  const filtered = Boolean(query) || (activeAgent && activeAgent !== 'all');

  return `<div class="mcp-inspector">
    <div class="mcp-inspector-toolbar">
      <select class="field-select compact" data-trace-agent="1" aria-label="${t('Filter calls by agent')}">${agentOptions}</select>
      <input type="search" class="field-input compact flex-1" data-trace-query="1" value="${escHtml(query)}" placeholder="${t('Filter by tool, transport or error')}" aria-label="${t('Filter calls')}" />
      <button type="button" class="btn-secondary btn-xs" data-trace-clear="1">${filtered ? t('Clear Filter') : t('Clear List')}</button>
    </div>
    ${summary}
    ${tableBlock}
  </div>`;
}
