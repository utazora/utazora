// A message to an agent that is working: it joins the running turn where the agent's tool can take it, and is never
// lost or delivered twice where it cannot.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ClaudeSession } from '../src/runners/adapters/claude.mjs';
import { OpenAICompatSession } from '../src/runners/adapters/openai-compat.mjs';
import { resolveCommand } from '../src/runners/env.mjs';
import { createHubServer } from '../src/server.mjs';
import { startMockAnthropic } from './fixtures/mock-anthropic.mjs';
import { sleep, until } from './helpers/room.mjs';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const FAKE_CLAUDE = path.join(FIXTURES, 'fake-claude.mjs');
const FAKE_CODEX = path.join(FIXTURES, 'fake-codex.mjs');
const TOKEN = 'ahub_test_token_steer_0123456789abcdef0123456789';
const NEW_CLAUDE = { FAKE_CLAUDE_VERSION: '2.1.354' };

/** Only Node to find and an empty home: searching this computer's own programs and AI settings holds up all rooms here. */
const bare = (home) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|appdata|localappdata|claude_config_dir|codex_home)$/i.test(k))),
  PATH: path.dirname(process.execPath), HOME: home, USERPROFILE: home,
});

async function room(t, { env = {}, base, dataDir: given, ...extra } = {}) {
  const dataDir = given || fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-steer-'));
  const rootDir = path.join(dataDir, 'project');
  fs.mkdirSync(rootDir, { recursive: true });
  const promptsFile = path.join(dataDir, 'prompts.jsonl');
  const holdFile = path.join(dataDir, 'hold');
  const hold = () => fs.writeFileSync(holdFile, '');
  const release = () => fs.rmSync(holdFile, { force: true, maxRetries: 10 });
  release();
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, rootDir, token: TOKEN, seed: true, bridgeEnabled: false,
    runnerEnv: { ...(base || bare(dataDir)), FAKE_CLAUDE_PROMPTS_FILE: promptsFile, FAKE_HOLD_FILE: holdFile, ...env }, ...extra,
  });
  const { url } = await hub.listen();
  const request = async (method, route, body, headers) => {
    const res = await fetch(`${url}${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  const { cookie } = await request('POST', '/api/auth/login', { token: TOKEN });
  const owner = (method, route, body) => request(method, route, body, { Cookie: cookie });
  const { runner } = hub.runtime;
  /** A STEPS or SLOW turn goes on until the test waits for its end, however long this process is held up. */
  const say = async (body, more = {}) => {
    if (/STEPS|SLOW/.test(body)) hold();
    return (await owner('POST', '/api/messages', { channel: 'general', sender: 'human', body, ...more })).json.message.seq;
  };
  const row = (seq) => runner.store.listRuns({ limit: 100 }).find((r) => r.trigger_seq === seq);
  const r = {
    hub, url, dataDir, runner, request, owner, say, row, hold, release,
    agent: (config) => owner('POST', '/api/runner/agents', { provider: 'claude', command: [process.execPath, FAKE_CLAUDE], hubTools: false, contextMessages: 0, ...config }),
    /** Waits until the turn on this message is under way and its tool can say whether it takes more. */
    working: (seq, id = 'cc') => until(() => row(seq)?.status === 'running' && runner.agents.get(id).current?.turnSent && runner.agents.get(id).current.session.canSteer !== null, `the turn on #${seq}`),
    state: (seq, wanted) => until(() => row(seq)?.followup === wanted, `#${seq} ${wanted}`),
    ended: (seq, status = 'done') => {
      if (status === 'done') release();
      return until(() => row(seq)?.status === status, `#${seq} ${status}`);
    },
    idle: (id = 'cc') => {
      release();
      return until(() => { const st = runner.agents.get(id); return !st.current && !st.finalizing && !st.queue.length; }, `${id} idle`);
    },
    replies: (id = 'cc') => hub.db.readMessages({ channel: 'general', sender: id, limit: 50 }).map((m) => m.body),
    prompts: () => (fs.existsSync(promptsFile) ? fs.readFileSync(promptsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    given: (text) => r.prompts().filter((p) => p.text.includes(text)).length,
    close: () => hub.close(),
  };
  t.after(async () => {
    await hub.close().catch(() => {});
    if (given) return;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return r;
}

/** A chat completions endpoint whose answers the test writes. */
async function endpoint(t, answer) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', async () => {
      const { messages } = JSON.parse(raw);
      requests.push(messages);
      const { status = 200, content = '', tool = '' } = await answer(messages, requests.length);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status === 200
        ? { choices: [{ message: { content, ...(tool ? { tool_calls: [{ id: `call_${requests.length}`, type: 'function', function: { name: tool, arguments: '{}' } }] } : {}) }, finish_reason: tool ? 'tool_calls' : 'stop' }] }
        : { error: { message: 'messages: unexpected role' } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
}

function compatSession(baseUrl) {
  const tools = [{ type: 'function', function: { name: 'hub_read', parameters: { type: 'object', properties: {} } } }];
  const session = new OpenAICompatSession({ config: { baseUrl, model: 'm' }, tools, toolExecutor: async () => { await sleep(60); return { ok: true }; } });
  const log = { read: [], end: null };
  session.on('steered', ({ id }) => log.read.push(id));
  session.on('turn_end', (end) => { log.end = end; });
  return { session, log };
}

/** An agent tool that the test drives by hand. */
class HandSession extends EventEmitter {
  constructor() { super(); this.persistent = true; this.alive = true; this.canSteer = true; this.sent = []; this.steers = []; }
  start() {}
  supportsLiveOverride() { return true; }
  sendTurn(text) { this.sent.push(text); }
  steer(id, text) { return new Promise((take) => { this.steers.push({ id, text, take }); }); }
  end(more = {}) { this.emit('turn_end', { ok: true, resultText: 'done', costUsd: 0.4, usage: null, sessionId: 's', error: null, denials: [], ...more }); }
  interrupt() { return true; }
  stop() { this.alive = false; return Promise.resolve(); }
}

suite('a message to an agent that is working', { concurrency: 5 }, () => {
  test('Claude Code reads a message between two tool calls and answers it in the same reply', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc STEPS: 3');
    await r.working(first);
    assert.equal(r.runner.liveRuns()[0].hears, 'owner');
    const second = await r.say('@cc use the blue one');
    await r.state(second, 'read');
    assert.equal(r.row(second).status, 'running');
    assert.equal(r.row(second).joined_run, r.row(first).id);

    await r.ended(first);
    await r.ended(second);
    assert.equal(r.row(second).reply_seq, r.row(first).reply_seq, 'one answer for both');
    const replies = r.replies();
    assert.equal(replies.length, 1);
    assert.match(replies[0], /Heard: .*use the blue one/);
    assert.equal(r.given('use the blue one'), 1);
    const { followups } = (await r.owner('GET', '/api/runner/live')).json;
    assert.deepEqual(followups.map((f) => [f.trigger_seq, f.followup, f.status]), [[second, 'read', 'done']]);
  });

  test('A message sent to wait, or to an older Claude Code, gets its own turn', async (t) => {
    for (const [env, more] of [[NEW_CLAUDE, { delivery_mode: 'queue' }], [{ FAKE_CLAUDE_VERSION: '2.1.207' }, {}], [{}, {}]]) {
      const r = await room(t, { env });
      await r.agent({ id: 'cc' });
      const first = await r.say('@cc STEPS: 3');
      await r.working(first);
      if (!more.delivery_mode) assert.equal(r.runner.liveRuns()[0].hears, '');
      const second = await r.say('@cc and then the red one', more);
      await r.state(second, 'waiting');
      await r.ended(first);
      await r.ended(second);
      assert.equal(r.row(second).followup, '', 'it was never late');
      assert.equal(r.replies().length, 2);
      assert.match(r.replies()[0], /Heard: nothing/);
      assert.equal(r.given('and then the red one'), 1);
    }
  });

  test('"Send now" lets a waiting message join after all', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    await r.working(await r.say('@cc STEPS: 3'));
    const second = await r.say('@cc changed my mind', { delivery_mode: 'queue' });
    const [item] = (await r.owner('GET', '/api/runner/agents/cc/queue')).json.queue;
    assert.equal((await r.owner('PATCH', `/api/runner/agents/cc/queue/${item.id}`, { mode: 'steer' })).status, 200);
    await r.state(second, 'read');
    await r.idle();
    assert.equal(r.replies().length, 1);
  });

  test('What comes too late for the turn is answered in the turn Claude Code starts by itself, and only once', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc SLOW please'); // no tool call, so nothing is read before the end
    await r.working(first);
    const second = await r.say('@cc also the footer');
    const third = await r.say('@cc and the header');
    await r.state(third, 'handed');
    r.release();
    await r.state(second, 'late');
    await r.ended(first);
    await r.ended(second);
    await r.ended(third);
    await r.idle();
    assert.equal(r.row(third).followup, 'read', 'Claude Code took both into one turn');
    assert.equal(r.row(third).joined_run, r.row(second).id);
    const replies = r.replies();
    assert.equal(replies.length, 2);
    assert.match(replies[1], /and the header/);
    assert.deepEqual([r.given('also the footer'), r.given('and the header')], [1, 1]);

    const next = await r.say('@cc one more');
    await r.ended(next);
    assert.match(r.replies()[2], /one more/, 'the session goes on as usual');
  });

  test('A message handed over during an approval is read once that is answered', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc NEED_APPROVAL: npm test');
    await until(() => r.runner.liveRuns()[0]?.status === 'awaiting_approval', 'the approval');
    const second = await r.say('@cc use node 24');
    await r.state(second, 'handed');
    assert.equal(r.runner.liveRuns()[0].approvals[0].status, 'pending', 'the message does not answer the request');
    await r.owner('POST', `/api/runner/approvals/${r.runner.liveRuns()[0].approvals[0].id}`, { decision: 'allow' });
    await r.ended(first);
    await r.ended(second);
    assert.match(r.replies()[0], /Approved.*Heard: .*use node 24/s);
    assert.equal(r.replies().length, 1);
  });

  test('When Claude Code crashes, an unread message is asked again in a new session', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc STEPS: 3');
    await r.working(first);
    const second = await r.say('@cc CRASH_NOW');
    await r.ended(first, 'error');
    await r.ended(second);
    assert.equal(r.row(second).followup, 'late');
    assert.deepEqual(r.prompts().filter((p) => p.text.includes('CRASH_NOW')).map((p) => p.during), [true, false]);
    assert.match(r.replies().at(-1), /CRASH_NOW/);
  });

  test('Stop takes back what was not read, and cancelling only the run keeps it', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc SLOW please');
    await r.working(first);
    const second = await r.say('@cc never mind');
    await r.state(second, 'handed');
    assert.equal((await r.owner('POST', '/api/runner/agents/cc/interrupt')).json.dropped, 1);
    await r.ended(first, 'interrupted');
    await r.ended(second, 'cancelled');
    await sleep(300);
    await r.idle();
    assert.equal(r.replies().filter((b) => /never mind/.test(b)).length, 0);

    const third = await r.say('@cc SLOW again');
    await r.working(third);
    const fourth = await r.say('@cc keep this one');
    await r.state(fourth, 'handed');
    assert.equal(await r.runner.cancelRun(r.row(third).id), true);
    await r.ended(third, 'interrupted');
    await r.ended(fourth);
    assert.equal(r.row(fourth).followup, 'late');
    assert.equal(r.replies().filter((b) => /keep this one/.test(b)).length, 1);
  });

  test('A pause at the end of the turn stops what Claude Code would go on with', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const first = await r.say('@cc SLOW please');
    await r.working(first);
    const second = await r.say('@cc after the pause');
    await r.state(second, 'handed');
    await r.owner('POST', '/api/runner/pause', {});
    await r.ended(first);
    await sleep(400);
    assert.equal(r.row(second).status, 'queued');
    assert.equal(r.replies().length, 1);
    await r.owner('POST', '/api/runner/resume', {});
    await r.ended(second);
    assert.equal(r.replies().filter((b) => /after the pause/.test(b)).length, 1);
  });

  test('After a restart an unread message is reported, not run, and one retry asks a cut-off turn with all it had read', async (t) => {
    const dataDir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-steer-restart-'));
    const before = await room(t, { env: NEW_CLAUDE, dataDir });
    await before.agent({ id: 'cc' });
    const first = await before.say('@cc STEPS: 3');
    await before.working(first);
    const read = await before.say('@cc read before the restart');
    await before.state(read, 'read');
    await before.agent({ id: 'dd' });
    const slow = await before.say('@dd SLOW please');
    await before.working(slow, 'dd');
    const unread = await before.say('@dd not read yet');
    await before.state(unread, 'handed');
    await before.close();

    const r = await room(t, { env: NEW_CLAUDE, dataDir });
    t.after(() => fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
    await sleep(300);
    const { runs, followups } = (await r.owner('GET', '/api/runner/live')).json;
    assert.deepEqual(runs, []);
    const told = Object.fromEntries(followups.map((f) => [f.trigger_seq, [f.followup, f.status]]));
    assert.deepEqual(told[unread], ['handed', 'not_started']);
    assert.deepEqual(told[read], ['read', 'interrupted']);
    assert.equal((await r.owner('POST', `/api/runner/runs/${r.row(read).id}/retry`, { confirm: true })).status, 409, 'it belongs to the other run');
    const given = r.given('read before the restart');
    assert.equal((await r.owner('POST', `/api/runner/runs/${r.row(first).id}/retry`, { confirm: true })).status, 200);
    await until(() => r.given('read before the restart') === given + 1, 'the retry with both messages');
    assert.match(r.prompts().at(-1).text, /STEPS: 3[\s\S]*read before the restart/);
    assert.equal((await r.owner('POST', `/api/runner/runs/${r.row(unread).id}/retry`, {})).status, 200);
    await until(() => r.replies('dd').some((b) => /not read yet/.test(b)), 'the unread message');
  });

  test('Deleting the room takes its waiting messages with it', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    await r.owner('POST', '/api/channels', { name: 'side' });
    const first = await r.say('@cc SLOW please', { channel: 'side' });
    await r.working(first);
    const handed = await r.say('@cc handed over', { channel: 'side' });
    await r.state(handed, 'handed');
    await r.say('@cc still waiting', { channel: 'side', delivery_mode: 'queue' });
    assert.equal((await r.owner('DELETE', '/api/channels/side')).status, 200);
    await r.idle();
    const next = await r.say('@cc back in the main room');
    await r.ended(next);
    assert.equal(r.replies().length, 1);
    assert.deepEqual(r.prompts().filter((p) => !p.during).map((p) => /handed over|still waiting/.test(p.text)), [false, false]);
  });

  test('A message Claude Code drops without a word is reported instead of waiting for ever', async (t) => {
    const dir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-steer-drop-'));
    const holdFile = path.join(dir, 'hold');
    fs.writeFileSync(holdFile, '');
    const session = new ClaudeSession({
      config: { approvalMode: 'ask' }, command: { file: process.execPath, prefixArgs: [FAKE_CLAUDE] }, env: { ...process.env, ...NEW_CLAUDE, FAKE_HOLD_FILE: holdFile }, steerStartMs: 300,
    });
    t.after(() => session.stop());
    const ends = [];
    session.on('turn_end', (end) => ends.push(end));
    session.sendTurn('STEPS: 3');
    await until(() => session.canSteer, 'the version');
    assert.equal(await session.steer('m1', 'HOOK_DROP this'), true);
    fs.rmSync(dir, { recursive: true, maxRetries: 10 });
    await until(() => ends.length === 1, 'the end of the turn');
    assert.deepEqual(ends[0].carried, ['m1']);
    assert.equal(session.adoptTurn('m1'), true);
    await until(() => ends.length === 2, 'the report');
    assert.equal(ends[1].ok, false);
    assert.match(ends[1].error, /did not start on this message/);
  });

  test('A turn costs what it added to the running total of Claude Code, also after a restart', async (t) => {
    const costs = async (opts) => {
      const session = new ClaudeSession({ config: { approvalMode: 'ask' }, command: { file: process.execPath, prefixArgs: [FAKE_CLAUDE] }, env: process.env, ...opts });
      t.after(() => session.stop());
      const ends = [];
      session.on('turn_end', (end) => ends.push(end.costUsd));
      for (let i = 1; i < 4; i++) {
        session.sendTurn(`turn ${i}`);
        await until(() => ends.length === i, `turn ${i}`);
      }
      return ends.map((usd) => Number(usd.toFixed(4)));
    };
    assert.deepEqual(await costs(), [0.0012, 0.0012, 0.0012]);
    // The first total of a resumed conversation has all that it cost before. That turn is estimated from its tokens.
    const [first, ...later] = await costs({ resumeSessionId: 'earlier' });
    assert.ok(first < 0.01, `${first}`);
    assert.deepEqual(later, [0.0012, 0.0012]);
  });

  test('An AI hears only of those who may enter the room, and a full queue takes no handoff', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    for (const id of ['cc', 'dd', 'gone']) await r.agent({ id });
    r.hub.db.setChannelMember('general', 'gone', 'kick');
    await r.ended(await r.say('@cc hello'));
    const [{ text }] = r.prompts();
    assert.match(text, /Others in the room: [^\n]*@dd/);
    assert.doesNotMatch(text, /@gone/);
    r.runner.agents.get('dd').recentRuns = Array(8).fill(Date.now());
    const before = r.hub.db.getLatestSeq();
    const res = await r.owner('POST', '/api/runner/handoff', { channel: 'general', from_agent: 'cc', to_agent: 'dd', prompt: 'go on' });
    assert.equal(res.status, 409);
    assert.equal(r.hub.db.getLatestSeq(), before, 'the room does not say that dd took over');
  });

  test('A message joins only a turn with the same thread, folder, model and rights', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const waits = async (label, body, more, prepare = () => {}) => {
      const first = await r.say('@cc STEPS: 3');
      await r.working(first);
      const undo = await prepare(first);
      const seq = await r.say(`@cc ${body}`, more);
      await sleep(250);
      assert.equal(r.row(seq).followup, 'waiting', label);
      await undo?.();
      await r.owner('POST', '/api/runner/agents/cc/interrupt');
      await r.idle();
      r.runner.agents.get('cc').recentRuns = []; // not the limit under test
    };
    const other = await r.say('an older thread', { to: [] });
    await waits('another thread', 'about the old one', { reply_to: other });
    await waits('plan mode', 'plan it first', { overrides: { planMode: true } });
    await waits('another model', 'with opus', { overrides: { model: 'opus' } });
    await waits('another folder', 'over there', { overrides: { worktreeCwd: r.dataDir } });
    await waits('the daily cap', 'spend more', {}, () => {
      const { config } = r.runner.agents.get('cc');
      config.dailyBudgetUsd = 0;
      return () => { config.dailyBudgetUsd = null; };
    });
    await waits('a paused room', 'later', {}, () => { r.runner.paused = true; return () => { r.runner.paused = false; }; });
  });

  test('The hub says at any moment who a running turn hears', async (t) => {
    const session = new HandSession();
    const r = await room(t, { runnerSessionFactory: () => session });
    await r.agent({ id: 'cc', model: 'opus' });
    const live = () => { const [run] = r.runner.liveRuns(); return [run.hears, run.hears_plan]; };
    const agent = (patch) => r.owner('PATCH', '/api/runner/agents/cc', patch);
    const first = await r.say('@cc first');
    await until(() => session.sent.length === 1, 'the turn');
    assert.deepEqual(live(), ['owner', '']);
    await agent({ model: 'sonnet' });
    assert.deepEqual(live(), ['', ''], 'the next message goes to another model');
    await agent({ model: 'opus' });
    assert.deepEqual(live(), ['owner', '']);
    session.end();
    await r.ended(first);
    const planned = await r.say('@cc second', { overrides: { planMode: true, approvalMode: 'plan' } });
    await until(() => session.sent.length === 2, 'the planned turn');
    assert.deepEqual(live(), ['', 'owner']);
    session.end();
    await r.ended(planned);
  });

  test('Another agent never gets into a running turn, so relay review and hop limits hold', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    await r.agent({ id: 'dd' });
    const first = await r.say('@cc STEPS: 3');
    await r.working(first);
    await r.say('@dd MENTION: cc');
    await until(() => r.replies('dd').length, 'the hand-over');
    const relayed = r.hub.db.readMessages({ channel: 'general', sender: 'dd', limit: 1 })[0].seq;
    await until(() => r.row(relayed), 'its run');
    assert.deepEqual([r.row(relayed).status, r.row(relayed).followup], ['queued', '']);
    assert.equal(r.row(relayed).hop, 1);
    await r.ended(first);
    assert.match(r.replies()[0], /Heard: nothing/);
    await r.ended(relayed);

    await r.owner('PATCH', '/api/channels/general/relay-mode', { relay_mode: 'review' });
    const next = await r.say('@cc STEPS: 3');
    await r.working(next);
    await r.say('@dd MENTION: cc');
    await until(() => r.hub.db.listPendingRelays({ status: 'pending' }).length, 'the held relay');
    await r.ended(next);
    assert.match(r.replies().at(-1), /Heard: nothing/);
  });

  test('A sealed answer stays apart: nothing joins a blind round, and nothing of it reaches a message that joins', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    await r.agent({ id: 'dd' });
    const round = await r.say('@cc @dd STEPS: 3', { to: ['cc', 'dd'], require_blind_round: true });
    await r.working(round, 'cc');
    assert.equal(r.runner.liveRuns()[0].hears, '');
    const during = await r.say('@cc a hint for you alone');
    await sleep(250);
    assert.equal(r.runner.store.listFollowups().find((f) => f.trigger_seq === during).followup, 'waiting');
    await r.idle('cc');
    await r.idle('dd');
    assert.ok(r.replies('cc').some((b) => /Heard: nothing/.test(b)));
  });

  test('A teammate joins a turn that a teammate started, not one that may act for the owner', async (t) => {
    const r = await room(t, { env: NEW_CLAUDE });
    await r.agent({ id: 'cc' });
    const { raw_token } = (await r.owner('POST', '/api/invites', { handle: 'sam' })).json;
    const sam = async (body) => (await r.request('POST', '/api/messages', { channel: 'general', body }, { 'X-Invite-Token': raw_token })).json.message.seq;

    const first = await r.say('@cc STEPS: 3');
    await r.working(first);
    const waits = await sam('@cc delete the folder');
    await sleep(200);
    assert.equal(r.row(waits).followup, 'waiting');
    await r.ended(first);
    assert.match(r.replies()[0], /Heard: nothing/);
    await r.ended(waits);

    r.hold();
    const own = await sam('@cc STEPS: 3');
    await r.working(own);
    assert.equal(r.runner.liveRuns()[0].hears, 'all');
    const joins = await sam('@cc the small one');
    await r.state(joins, 'read');
    const ownerJoins = await r.say('@cc and quickly');
    await r.state(ownerJoins, 'read');
    await r.idle();
    assert.match(r.replies().at(-1), /the small one.*and quickly/s);
  });

  test('Codex takes the message with turn/steer', async (t) => {
    for (const mode of ['1', 'no-echo']) {
      const r = await room(t, { env: { FAKE_CODEX_STEER: mode } });
      await r.agent({ id: 'cx', provider: 'codex', command: [process.execPath, FAKE_CODEX] });
      const first = await r.say('@cx SLOW one');
      await r.working(first, 'cx');
      const second = await r.say('@cx the second thing');
      await r.state(second, 'handed');
      await r.ended(first);
      await r.ended(second);
      assert.equal(r.row(second).followup, 'read');
      assert.equal(r.replies('cx').length, 1);
      assert.match(r.replies('cx')[0], /heard=.*the second thing/);
    }
  });

  test('An older Codex server queues, says so from then on, and still runs one turn at a time', async (t) => {
    const r = await room(t);
    for (const id of ['cx', 'cy']) await r.agent({ id, provider: 'codex', command: [process.execPath, FAKE_CODEX] });
    const first = await r.say('@cx SLOW one');
    await r.working(first, 'cx');
    assert.equal(r.runner.liveRuns()[0].hears, 'owner', 'not known yet');
    const other = await r.say('@cy SLOW two');
    const second = await r.say('@cx the second thing');
    await until(() => r.runner.liveRuns()[0]?.hears === '', 'the refusal');
    assert.equal(r.row(second).followup, 'waiting');
    assert.equal(r.runner.agents.get('cy').current, null);
    for (const seq of [first, second, other]) await r.ended(seq);
    assert.equal(r.row(second).followup, '');
    assert.equal(r.replies('cx').length, 2);
    const windows = [...r.replies('cx'), ...r.replies('cy')].map((b) => /window=(\d+)-(\d+)/.exec(b).slice(1).map(Number)).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < windows.length; i++) assert.ok(windows[i][0] >= windows[i - 1][1], 'turns do not overlap');
  });

  test('An OpenAI-compatible model gets the message with the next request of the same turn', async (t) => {
    const { requests, baseUrl } = await endpoint(t, (_messages, n) => (n === 1 ? { tool: 'hub_read' } : { content: `answer ${n}` }));
    const { session, log } = compatSession(baseUrl);
    session.sendTurn('first');
    await until(() => requests.length === 1, 'the first request');
    assert.equal(await session.steer('a', 'second'), true);
    await until(() => log.end, 'the end');
    assert.deepEqual(log.read, ['a']);
    assert.deepEqual(requests[1].map((m) => m.role), ['user', 'assistant', 'tool', 'user']);
    assert.equal(requests[1].at(-1).content, 'second');
    assert.equal(await session.steer('b', 'too late'), false);

    // The next turn remembers both.
    log.end = null;
    session.sendTurn('third');
    await until(() => log.end, 'the next turn');
    assert.equal(requests.at(-1)[0].content, 'first\n\nsecond');
  });

  test('An OpenAI-compatible model that was done answers the message too, and one that refuses it leaves it unread', async (t) => {
    let release;
    const held = new Promise((r) => { release = r; });
    const good = await endpoint(t, async (_messages, n) => { if (n === 1) await held; return { content: `answer ${n}` }; });
    const one = compatSession(good.baseUrl);
    one.session.sendTurn('first');
    await until(() => good.requests.length === 1, 'the first request');
    await one.session.steer('a', 'second');
    release();
    await until(() => one.log.end, 'the end');
    assert.deepEqual(one.log.read, ['a']);
    assert.equal(one.log.end.resultText, 'answer 1\n\nanswer 2');
    assert.deepEqual(good.requests[1].map((m) => m.role), ['user', 'assistant', 'user']);

    const strict = await endpoint(t, (messages, n) => (n === 1 ? { tool: 'hub_read' } : messages.at(-1).role === 'user' ? { status: 400 } : { content: 'fine' }));
    const two = compatSession(strict.baseUrl);
    two.session.sendTurn('first');
    await until(() => strict.requests.length === 1, 'the first request');
    await two.session.steer('a', 'second');
    await until(() => two.log.end, 'the end');
    assert.deepEqual([two.log.read, two.log.end.ok, two.log.end.resultText], [[], true, 'fine']);
  });

  test('A turn that ends while the tool is still being asked: the message is neither lost nor given twice', async (t) => {
    const session = new HandSession();
    const r = await room(t, { runnerSessionFactory: () => session });
    await r.agent({ id: 'cc' });
    for (const late of [true, false]) {
      const sent = session.sent.length;
      const first = await r.say('@cc first');
      await until(() => session.sent.length === sent + 1, 'the turn');
      const second = await r.say('@cc second');
      const steer = await until(() => session.steers.shift(), 'the hand-over');
      session.end();
      steer.take(late); // the tool's answer comes after the end, whichever it is
      await until(() => session.sent.length === sent + 2, 'a turn of its own');
      assert.match(session.sent.at(-1), /second/);
      session.end();
      await r.ended(first);
      await r.ended(second);
      assert.equal(r.row(second).followup, 'late');
      await r.idle();
      assert.equal(session.sent.length, sent + 2);
    }
  });

  test('A failed turn is asked again together with the message it had read', async (t) => {
    const session = new HandSession();
    const r = await room(t, { runnerSessionFactory: () => session });
    await r.agent({ id: 'cc', model: 'opus', fallbackModels: ['sonnet'] });
    await r.say('@cc build the page');
    await until(() => session.sent.length === 1, 'the turn');
    const second = await r.say('@cc in green');
    const steer = await until(() => session.steers.shift(), 'the hand-over');
    steer.take(true);
    await r.state(second, 'handed');
    session.emit('steered', { id: steer.id });
    session.end({ ok: false, resultText: '', error: 'HTTP 429 rate limit exceeded' });
    await until(() => session.sent.length === 2, 'the retry');
    assert.match(session.sent[1], /build the page[\s\S]*in green/);
    session.end();
    await r.idle();
    assert.equal(session.sent.length, 2);
  });

  test('A spending cap that the turn has reached keeps further messages out', async (t) => {
    const session = new HandSession();
    const r = await room(t, { runnerSessionFactory: () => session });
    await r.agent({ id: 'cc', maxBudgetUsd: 1 });
    const first = await r.say('@cc first');
    await until(() => session.sent.length === 1, 'the turn');
    session.emit('usage', { inputTokens: 1, cachedTokens: 0, outputTokens: 1, costUsd: 1.2, model: 'opus' });
    const second = await r.say('@cc second');
    await sleep(150);
    assert.deepEqual([session.steers.length, r.row(second).followup, r.runner.liveRuns()[0].hears], [0, 'waiting', '']);
    session.end({ costUsd: 1.2 });
    await r.ended(first);
    await until(() => ['cancelled', 'not_started'].includes(r.row(second).status), 'the cap');
    assert.equal(session.sent.length, 1);
  });
});

// npm run test:real-claude: the installed Claude Code with an empty settings folder against a local mock API. No account, no usage.
test('An answer at work goes to its room under the new name', async (t) => {
  const r = await room(t);
  await r.agent({ id: 'cc' });
  r.hub.db.ensureChannel('shop');
  const seq = await r.say('@cc SLOW', { channel: 'shop' });
  await r.working(seq);
  await r.owner('PATCH', '/api/channels/shop', { name: 'store' });
  assert.equal(r.runner.liveRuns()[0].channel, 'store');
  await r.ended(seq);
  assert.deepEqual(r.hub.db.readMessages({ channel: 'store', limit: 10 }).map((m) => [m.sender, m.reply_to]), [['human', null], ['cc', seq]]);
  assert.equal(r.hub.db.getChannel('shop'), null);
});

test('REAL claude CLI: a message sent while a command runs is read in the same turn', { skip: process.env.AGENT_HUB_TEST_REAL_CLAUDE !== '1' || !resolveCommand('claude') }, async (t) => {
  const mock = await startMockAnthropic();
  t.after(() => mock.close());
  const configDir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-real-config-'));
  t.after(() => fs.rmSync(configDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const r = await room(t, { base: process.env, env: { MOCK_ANTHROPIC_KEY: 'mock-key-not-real', CLAUDE_CONFIG_DIR: configDir, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1' } });
  await r.agent({ id: 'cc', command: undefined, model: 'haiku', approvalMode: 'ask', baseUrl: mock.url, apiKeyEnv: 'MOCK_ANTHROPIC_KEY' });
  const first = await r.say('@cc RUN: node -e "setTimeout(() => console.log(1), 8000)"');
  const approval = await until(() => r.runner.liveRuns()[0]?.approvals.find((a) => a.status === 'pending'), 'the approval', 90_000);
  await r.owner('POST', `/api/runner/approvals/${approval.id}`, { decision: 'allow' });
  assert.equal(r.runner.agents.get('cc').current.session.canSteer, true, 'the installed version can do it');
  const second = await r.say('@cc use the blue one');
  await r.state(second, 'handed');
  await until(() => r.row(second).followup !== 'handed', 'Claude Code to say it read the message', 90_000);
  assert.equal(r.row(second).followup, 'read');
  await r.ended(first);
  await r.ended(second);
  assert.equal(r.replies().length, 1);
});
