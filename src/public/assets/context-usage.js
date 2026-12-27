import { language, t, tn } from './i18n.js';

const count = (n) => n.toLocaleString(language === 'en' ? undefined : language);

// Keep the unrounded ratio for thresholds. A rounded label must not imply
// that a non-empty window is empty, or that a partial window is full.
function percent(value) {
  if (value > 0 && value < 1) return '<1%';
  if (value > 99 && value < 100) return '>99%';
  return `${Math.round(value)}%`;
}

function positiveCount(n) {
  return (typeof n === 'number' || typeof n === 'string') && Number.isSafeInteger(+n) && +n > 0;
}

export function contextReading(record) {
  if (!record) return null;
  const data = record.usage_live ?? record;
  const usedNow = data.contextUsed ?? data.context_used ?? record.context_used;
  const kind = data.contextKind === 'window' ? t('Context used') : t('Last input');
  if (usedNow == null) {
    const raw = data.contextPct ?? data.pct ?? data.context_pct;
    if ((typeof raw !== 'number' && typeof raw !== 'string') || !String(raw).trim()) return null;
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
    return { kind: t('Context'), label: `≈${percent(pct)}`, pct, tone: '', detail: t('Estimated usage. Token counts unavailable.') };
  }

  if (!positiveCount(usedNow)) return null;
  const used = Number(usedNow);
  const limit = data.contextWindow ?? data.context_window ?? record.context_window;
  const capacity = Number(limit);
  const source = data.contextWindowSource;
  if (!positiveCount(limit) || source === 'estimate' || used > capacity) {
    const label = tn(used, '{n} token', '{n} tokens', { n: count(used) });
    const usage = `${kind} · ${label}`;
    const detail = positiveCount(limit) && used > capacity
      ? t('{usage}. Usage exceeds the expected capacity. The percentage is unavailable.', { usage })
      : t('{usage}. The provider has not confirmed the window size.', { usage });
    return { kind, label, detail, pct: null, tone: '' };
  }

  const pct = used * 100 / capacity;
  const confirmed = source === 'provider';
  const label = `${confirmed ? '' : '≈'}${percent(pct)}`;
  const origin = confirmed ? t('Capacity reported by provider') : source === 'configured' ? t('Configured limit') : t('Estimated limit');
  const detail = [
    kind, t('{used} of {total} tokens', { used: count(used), total: count(capacity) }),
    t('{n} estimated remaining', { n: count(capacity - used) }), origin,
  ].join(' · ');
  const tone = !confirmed ? '' : pct >= 95 ? 'is-exceeded' : pct >= 85 ? 'is-high' : pct >= 70 ? 'is-warn' : '';
  return { kind, label, detail, pct, tone, used, capacity, origin };
}

// Only the session snapshot may authorize a restart. A reply in the visible
// history can belong to a previous session, model or owner of the handle.
export function channelContext(agent, channel, liveRun, saved) {
  if (!agent || !channel) return null;
  const live = liveRun?.agent === agent.id && liveRun.channel === channel;
  if (live && liveRun.instance_uid && liveRun.instance_uid !== agent.uid) return null;
  if (!live && (!saved || saved.channel !== channel || saved.agent_id !== agent.id ||
      !agent.uid || saved.instance_uid !== agent.uid || saved.running)) return null;
  const row = live ? liveRun : saved;
  const usage = row.usage_live;
  const reading = contextReading(usage);
  if (!reading) return null;
  return {
    ...reading, previous: !live, model: usage.model || row.model, runId: row.run_id,
    observedAt: usage.observedAt || usage.at || row.observed_at, autoCompactedAt: usage.autoCompactedAt,
    revision: !liveRun && saved?.can_compact ? saved.revision : null,
    precompactedReady: Boolean(!live && saved?.precompacted_ready),
  };
}
