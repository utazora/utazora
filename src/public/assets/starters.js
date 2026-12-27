// Shared onboarding starter prompts for /api/onboarding/status and the offline UI.
const starter = (id, label, prompt, blind, extra = {}) => Object.freeze({ id, label, prompt, blind, ...extra });

export const ONBOARDING_STARTERS = Object.freeze([
  starter('check-in', 'Check the connection', 'Say hello with your Utazora handle and tell me what you can help with here.', false),
  starter('blind-review', 'Compare approaches', 'Suggest a plan for my next change. Explain the main trade-off and how you would test it before editing.', true),
  starter('parallel-split', 'Split a task', 'Divide the next task into independent parts. Agree on who owns each file before editing, then share test results.', false, { minAgents: 2 }),
  starter('test-hardening', 'Review a change', 'Review my latest change independently. Which behavior needs a regression test? Give one example and the expected result.', true),
]);

/** The first message to an AI, behind "Say hello". */
export const HELLO = 'Hi. What can you help me with here?';

/** Everyone who answers when mentioned here: who is in the room, and the apps on this computer that a mention starts. */
export function starterParticipants(buckets, { channel, sender, paused, apps = [] } = {}) {
  const participants = [];
  const signedOut = apps.filter((app) => app.status?.state === 'sign_in').map((app) => app.defaultAgent);
  for (const { agent, managed, authPaused, reach } of buckets.activeInRoomAgents) {
    const { id, metadata } = agent;
    if (!id || id === sender || signedOut.includes(id) || metadata?.placeholder || authPaused || reach?.auth_paused) continue;
    if (managed) {
      const { config: c, state: s } = managed;
      if (paused || c.enabled === false || c.noChannels || s?.budget_paused || s?.auth_paused) continue;
      if (c.channels?.length && !c.channels.includes(channel)) continue;
    }
    participants.push({
      id,
      role: agent.role || managed?.config?.role || agent.model || agent.client || '',
      inboxOnly: Boolean(reach?.inbox_only && !reach.waiter_active),
    });
  }
  for (const { label, status } of buckets.restricted ? [] : apps) {
    if (!['ready', 'unchecked'].includes(status?.state) || participants.some((p) => p.id === status.handle)) continue;
    participants.push({ id: status.handle, role: label, inboxOnly: false });
  }
  return participants;
}

export function starterDraft(prompt, selected, participants, minAgents = 1) {
  const allowed = new Set(participants.map((a) => a.id));
  const handles = [...new Set(selected)];
  if (handles.some((id) => !allowed.has(id))) return { error: 'The room changed. Check the recipients and try again.' };
  if (handles.length < minAgents) {
    return { error: minAgents > 1 ? 'Choose at least two AIs for this draft.' : 'Choose an AI to receive this draft.' };
  }
  return { text: `${handles.map((id) => `@${id}`).join(' ')} ${prompt.trim()}` };
}
