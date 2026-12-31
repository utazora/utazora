// What happens to an LLM Council when somebody stops everyone, Utazora restarts, or its room gets another name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHubServer } from '../src/server.mjs';
import { sleep, until } from './helpers/room.mjs';

const TOKEN = 'ahub_test_token_council_0123456789abcdef012345678';
const FAKE_CLAUDE = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

async function room(t) {
  const dataDir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-council-'));
  const hold = path.join(dataDir, 'hold');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|appdata|localappdata|claude_config_dir|codex_home)$/i.test(k)));
  const r = {
    async open() {
      r.hub = createHubServer({
        host: '127.0.0.1', port: 0, dataDir, rootDir: dataDir, token: TOKEN, seed: true, bridgeEnabled: false,
        runnerEnv: { ...env, PATH: path.dirname(process.execPath), HOME: dataDir, USERPROFILE: dataDir, FAKE_HOLD_FILE: hold },
      });
      const { url } = await r.hub.listen();
      const headers = { 'Content-Type': 'application/json' };
      const send = (method, route, body) => fetch(`${url}${route}`, { method, headers, body: JSON.stringify(body) });
      headers.Cookie = (await send('POST', '/api/auth/login', { token: TOKEN })).headers.get('set-cookie').split(';')[0];
      r.owner = async (method, route, body) => {
        const res = await send(method, route, body), json = await res.json();
        assert.ok(res.ok, `${method} ${route}: ${JSON.stringify(json)}`);
        return json;
      };
    },
    hold: () => fs.writeFileSync(hold, ''),
    release: () => fs.rmSync(hold, { force: true, maxRetries: 10 }),
    said: (channel) => r.hub.db.readMessages({ channel, limit: 100 }),
    runs: () => r.hub.runtime.runner.store.listRuns({ limit: 100 }),
    working: () => [...r.hub.runtime.runner.agents.values()].filter((st) => st.current || st.finalizing || st.queue.length).length,
    /** Until the three reviews are under way. */
    reviews: () => until(() => r.said('advice').filter((m) => m.meta.council_stage === 'Independent answer').length === 3
      && [...r.hub.runtime.runner.agents.values()].filter((st) => st.current?.turnSent && st.current.text).length === 3, 'the reviews'),
    idle: () => until(() => !r.working(), 'everyone idle'),
  };
  await r.open();
  t.after(async () => {
    await r.hub.close().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const config = { provider: 'claude', command: [process.execPath, FAKE_CLAUDE], hubTools: false };
  /** `lead` asks the council. Without it a person does. */
  r.council = async ({ lead = false } = {}) => {
    if (lead) await r.owner('POST', '/api/runner/agents', { ...config, id: 'lead', channels: ['general'] });
    r.hold();
    await r.owner('POST', '/api/runner/workflows/apply', {
      templateId: 'llm-council', channelName: 'advice', createChannel: true, agents: ['chair', 'member-b', 'member-c'].map((id) => ({ ...config, id })),
      ...(lead ? { councilLead: 'lead', sourceChannel: 'general' } : { taskPrompt: 'COUNCIL_TEST' }),
    });
    if (lead) await r.owner('POST', '/api/messages', { channel: 'general', sender: 'human', body: '@lead CONSULT_LEAD' });
    await r.reviews();
  };
  return r;
}

test('Stopping everyone ends the council too, and its lead does not go on', async (t) => {
  const r = await room(t);
  await r.council({ lead: true });
  const before = r.runs().length;
  await r.owner('POST', '/api/runner/stop-all', {});
  await until(() => /council was stopped/.test(r.said('general').at(-1).body), 'word in the thread of the lead');
  await r.idle();
  await sleep(100);
  assert.equal(r.runs().length, before, 'nobody started another turn');
  assert.match(r.said('advice').at(-1).body, /^Council stopped\./);
  assert.equal(r.hub.runtime.runner.store.openCouncils().length, 0);
});

test('After a restart the council and its lead say that it is over', async (t) => {
  const r = await room(t);
  await r.council({ lead: true });
  await r.hub.close();
  r.release();
  await r.open();
  await until(() => /Utazora restarted/.test(r.said('advice').at(-1).body), 'word in the council');
  assert.match(r.said('general').at(-1).body, /ended when Utazora restarted, so `lead` did not go on/);
  assert.equal(r.working(), 0);
  await r.hub.close();
  await r.open();
  await sleep(100);
  assert.equal(r.said('advice').filter((m) => /restarted/.test(m.body)).length, 1, 'said once');
});

test('A council follows its room to a new name, and the chair knows its answer when asked later', async (t) => {
  const r = await room(t);
  await r.council();
  await r.owner('PATCH', '/api/channels/advice', { name: 'board' });
  r.release();
  await until(() => r.said('board').some((m) => m.meta.council_stage === 'Final answer'), 'the final answer');
  await r.idle();
  assert.equal(r.said('board').filter((m) => m.meta.council_stage).length, 7);
  assert.equal(r.hub.db.getChannel('advice'), null, 'the old room does not come back');

  await r.owner('POST', '/api/messages', { channel: 'board', sender: 'human', body: '@chair WHAT_DID_YOU_SAY' });
  await until(() => r.said('board').at(-1).sender === 'chair', 'the chair');
  assert.equal(r.said('board').at(-1).body, 'I gave the final answer.');
});
