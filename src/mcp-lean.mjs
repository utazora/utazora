// What an AI gets back from a room tool. It reads the answer again on every later step and its owner pays for that,
// so empty fields, the room's own records and what the AI just wrote itself are left out.
// A long message in an overview is shortened and says how to get the rest.

const isEmpty = (v) => v == null || v === '' || v === false || (typeof v === 'object' && !Object.keys(v).length);

/** Without empty fields, at every depth. Zeros stay, and so do entries of a list. */
function tidy(v) {
  if (Array.isArray(v)) return v.map(tidy);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, raw] of Object.entries(v)) {
    const x = tidy(raw);
    if (!isEmpty(x) && !k.endsWith('_json')) out[k] = x;
  }
  return out;
}

const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.has(k)));

// How the room ran and delivered a message. None of it helps an AI to answer.
const RUN_RECORDS = new Set([
  'actor', 'approvals', 'automation_id', 'by_itself', 'channel', 'check', 'checks', 'checkpoint_after', 'checkpoint_before', 'context_pct', 'cost_usd', 'delivery_checked',
  'diff_added', 'diff_deleted', 'diff_file_list', 'diff_files', 'diff_shared', 'direct_mentions', 'duration_ms', 'error_detail', 'fallback_from', 'fallback_reason', 'fixes',
  'hop', 'managed', 'manual_wake', 'memory_used', 'mention_all', 'model', 'overrides', 'own_checker', 'plan', 'provider', 'recovery', 'relay_approved',
  'requested_model', 'run_id', 'scoped_token', 'screenshot', 'screenshot_count', 'taint_guarded', 'thinking', 'thinking_summary',
  'timeline', 'tools', 'trigger_seq', 'turn_overrides', 'usage', 'usage_live', 'verdict', 'visual_html',
]);
const MESSAGE_RECORDS = new Set([
  'id', 'mentions', 'reply_count', 'reply_preview', 'delivered_to', 'delivery_mode', 'acks', 'meta', 'kind', 'to', 'proposal_status', 'body',
]);

function leanMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(meta)) if (!RUN_RECORDS.has(k) && !k.startsWith('_')) out[k] = v;
  if (out.status === 'done') delete out.status;
  const changed = (Array.isArray(meta.diff_file_list) ? meta.diff_file_list : []).map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean);
  if (changed.length) out.changed_files = changed;
  if (meta.check) out.check = `${meta.check.by}: ${meta.check.stale ? 'the files changed since' : meta.check.state}`;
  return out;
}

const more = (n, seq) => `… [${n.toLocaleString('en-US')} more characters: hub_thread seq ${seq}]`;

/** Cuts between words, never inside an emoji. */
export function shorten(text, max, seq) {
  const s = String(text ?? '');
  if (s.length <= max * 1.25) return s;
  const head = s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
  const at = head.search(/\s\S*$/);
  const kept = (at > max * 0.7 ? head.slice(0, at) : head).replace(/[\s*#>-]+$/, '');
  return `${kept}${more(s.length - kept.length, seq)}`;
}

function leanMessage(m, { max = Infinity, body = true } = {}) {
  if (!m || typeof m !== 'object') return m;
  const to = [...new Set([...(m.to || []), ...(m.mentions || [])])];
  const { seq, channel, sender, ...rest } = m;
  return tidy({
    seq, channel, sender, to,
    kind: m.kind === 'chat' ? '' : m.kind,
    ...without(rest, MESSAGE_RECORDS),
    // A bare number does not say what a reply is about.
    ...(m.reply_preview ? { replies_to: `@${m.reply_preview.sender}: ${m.reply_preview.preview}` } : {}),
    replies: m.reply_count || '',
    proposal_status: m.kind === 'proposal' ? m.proposal_status : '',
    meta: leanMeta(m.meta),
    // Without the list of its pictures a message at least says how many there are.
    ...(m.screenshots ? { screenshots: m.screenshots } : m.meta?.screenshot ? { screenshots: m.meta.screenshot_count || 1 } : {}),
    ...(body ? { body: max === Infinity ? m.body : shorten(m.body, max, seq) } : {}),
  });
}

/** Whole messages, newest first, while there is room. The older long ones are shortened, so catching up never floods a chat. */
function withinReach(messages, { total, max }) {
  let left = total;
  const out = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const size = m?.body?.length || 0;
    const whole = size <= max * 1.25 || size <= left;
    left -= whole ? size : max;
    out.unshift(leanMessage(m, whole ? {} : { max }));
  }
  return out;
}

const CLAIM_RECORDS = new Set(['id', 'contest', 'content_hash', 'created_at', 'workspace_id', 'mode', 'priority', 'status']);
const leanClaim = (c) => c && tidy({
  ...without(c, CLAIM_RECORDS),
  status: c.status === 'active' ? '' : c.status,
  mode: c.mode === 'shared' ? 'shared' : '',
  priority: c.priority === 'medium' ? '' : c.priority,
  workspace_id: c.workspace_id === 'default' ? '' : c.workspace_id,
});

const leanChannel = (c) => c && tidy({
  name: c.name,
  display_name: c.display_name === c.name ? '' : c.display_name,
  topic: c.topic,
  kind: c.kind === 'temp' ? 'temp' : '',
  parent_channel: c.parent_channel,
  workspace_id: c.workspace_id === 'default' ? '' : c.workspace_id,
  archived: c.archived, merged_into: c.merged_into,
  message_count: c.message_count || '', last_seq: c.last_seq || '', last_message_at: c.last_message_at,
});

const leanAgent = (a) => tidy({
  id: a.id, status: a.status, focus: a.focus, role: a.role, model: a.model, client: a.client,
  display_name: String(a.display_name || '').toLowerCase() === a.id ? '' : a.display_name,
  reachability: a.reachability,
  paused: a.auth_paused ? 'needs a new sign-in' : a.budget_paused ? 'reached its spending cap' : a.circuit_open ? 'stopped after errors' : '',
});

/** Those who can answer, with what they are doing. The rest are names. */
function leanAgents(agents) {
  const here = [], away = [];
  for (const a of agents || []) {
    if (!a?.id || a.id === 'system') continue;
    if (a.status !== 'offline' || a.managed || (a.reachability && a.reachability !== 'manual')) here.push(leanAgent(a));
    else away.push(a.id);
  }
  return { agents: here, ...(away.length ? { away_agents: away } : {}) };
}

const PENDING = 5; // The newest ones. An old proposal nobody decided is no reason to read it again in every session.
const short = (list, max) => (list || []).map((m) => leanMessage(m, { max }));
function pending(name, list = []) {
  const newest = [...list].sort((a, b) => b.seq - a.seq).slice(0, PENDING);
  return { [name]: short(newest, 200), ...(list.length > PENDING ? { [`${name}_count`]: list.length } : {}) };
}

function leanStart(d) {
  const { unread_mentions, recent_messages, agents, channels, workspaces, active_claims, ready_claims, pending_proposals, pending_acks, memory, skills_index, ...rest } = d;
  const { bridge: _bridge, bridge_enabled: _enabled, soul_profile, soul, preset: _preset, ...facts } = rest;
  const seen = new Set((unread_mentions || []).map((m) => m.seq));
  return {
    ...tidy(facts),
    unread_mentions_count: d.unread_mentions_count || 0,
    unread_mentions: withinReach(unread_mentions || [], { total: 24_000, max: 600 }),
    recent_messages: (recent_messages || []).map((m) => leanMessage(m, { max: seen.has(m.seq) ? 80 : 400 })),
    ...leanAgents(agents),
    channels: (channels || []).map(leanChannel),
    ...(workspaces?.length > 1 ? { workspaces: workspaces.map((w) => tidy({ id: w.id, name: w.name, cwd: w.cwd })) } : {}),
    active_claims: (active_claims || []).map(leanClaim),
    ...(ready_claims ? { ready_claims: ready_claims.map((c) => ({ scope_key: c.scope_key, owner: c.owner })) } : {}),
    ...pending('pending_proposals', pending_proposals),
    ...pending('pending_acks', pending_acks),
    ...(memory ? { memory: memory.map(tidy) } : {}),
    ...(skills_index ? { skills_index: skills_index.map(tidy) } : {}),
    ...(soul || soul_profile ? { soul: soul || soul_profile } : {}),
  };
}

/** The AI knows what it just wrote. It needs the number and who got it. */
function leanPosted(d) {
  const { message, delivery, warnings, bus_delivered, ...rest } = d;
  return {
    ...rest,
    ...(message ? { message: leanMessage(message, { body: false }) } : {}),
    ...(bus_delivered?.length ? { bus_delivered } : {}),
    ...(delivery?.delivered?.length || delivery?.undelivered?.length ? { delivery: tidy({ delivered: delivery.delivered, undelivered: delivery.undelivered }) } : {}),
    ...(warnings?.length ? { warnings } : {}),
  };
}

const leanClaimed = (d) => ({ ...d, ...(d.claim ? { claim: leanClaim(d.claim) } : {}), ...(d.claims ? { claims: d.claims.map(leanClaim) } : {}) });
// The ledger still has the old column names; the tool takes and lists these.
const leanFinding = ({ contest, root_cause, prior_art_checked, ...f }) => tidy({ project: contest, summary: root_cause, references: prior_art_checked, ...f });

const LEAN = {
  hub_overview: leanStart,
  hub_session_start: leanStart,
  hub_register: (d) => tidy(without(d, new Set(['color', 'declared_status', 'metadata']))),
  hub_channels: (d) => (d.created
    ? { created: leanChannel(d.created) }
    : d.merged ? { merged: leanChannel(d.merged), target: typeof d.target === 'object' ? leanChannel(d.target) : d.target, message: leanMessage(d.message, { body: false }) }
    : { channels: (d.channels || []).map(leanChannel) }),
  hub_read: (d) => ({ ...tidy(without(d, new Set(['messages']))), count: d.count, has_more: Boolean(d.has_more), messages: withinReach(d.messages || [], { total: 40_000, max: 600 }) }),
  hub_wait: (d) => ({ ...d, messages: (d.messages || []).map((m) => leanMessage(m)) }),
  hub_thread: (d) => ({ ...d, root: leanMessage(d.root), replies: (d.replies || []).map((m) => leanMessage(m)) }),
  hub_post: leanPosted, hub_handoff: leanPosted, hub_propose: leanPosted, hub_decide: leanPosted,
  hub_react: leanPosted, hub_pin: leanPosted, hub_edit: leanPosted,
  hub_claim: leanClaimed, hub_release: leanClaimed, hub_claims: leanClaimed, hub_claim_ready: leanClaimed,
  hub_finding_log: leanFinding,
  hub_finding_search: (d) => ({ ...d, findings: (d.findings || []).map(leanFinding) }),
  hub_memory_save: (d) => ({ ...d, note: tidy(d.note) }),
  hub_memory_recall: (d) => ({ ...d, notes: (d.notes || []).map(tidy) }),
  hub_skill_list: (d) => ({ ...d, skills: (d.skills || []).map(tidy) }),
  hub_worktree_list: (d) => ({ ...d, worktrees: (d.worktrees || []).map(tidy) }),
};

/** The answer as the AI reads it. Tools without an entry are passed on as they are. */
export function leanResult(name, data) {
  if (!data || typeof data !== 'object' || !Object.hasOwn(LEAN, name)) return data;
  return LEAN[name](data);
}
