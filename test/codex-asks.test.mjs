// Codex asks in a message of its own and does not wait: it works on, or ends its turn. The owner gets a card either way,
// and Codex the answer, in the turn that runs or in the next one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CodexAppServerSession } from '../src/runners/adapters/codex-app-server.mjs';
import { createHubServer } from '../src/server.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-codex.mjs');
const TOKEN = 'ahub_test_token_asks_0123456789abcdef0123456789';
const ASK = 'ASK: Where do receipts go? | Database | Files';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeoutMs = 15_000) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(10)) { const v = await check(); if (v) return v; }
  throw new Error(`timed out waiting for ${label}`);
}
/** Only Node to find and an empty home, so nothing of this computer's own Codex is looked at. */
const bare = (home) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|appdata|localappdata|claude_config_dir|codex_home)$/i.test(k))),
  PATH: path.dirname(process.execPath), HOME: home, USERPROFILE: home,
});
/** A folder of its own, gone after what works in it has stopped. */
const folder = (t, stop) => {
  const home = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-asks-'));
  t.after(async () => { await stop(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  return home;
};

function codex(t, { steers = '1' } = {}) {
  const home = folder(t, () => session.stop());
  const hold = path.join(home, 'hold');
  const session = new CodexAppServerSession({
    provider: 'codex', config: { id: 'cx', approvalMode: 'auto-edits' }, cwd: home, systemPrompt: '',
    command: { file: process.execPath, prefixArgs: [FAKE] }, env: { ...bare(home), FAKE_HOLD_FILE: hold, FAKE_CODEX_STEER: steers },
  });
  const x = { session, sent: [], cards: [], read: [], ends: [], hold: () => fs.writeFileSync(hold, ''), release: () => fs.rmSync(hold, { force: true }) };
  const write = session.writeJson.bind(session);
  session.writeJson = (m) => { if (/^turn\//.test(m.method || '')) x.sent.push([m.method, m.params.input]); return write(m); };
  for (const [event, list] of [['permission', x.cards], ['steered', x.read], ['turn_end', x.ends]]) session.on(event, (e) => list.push(e));
  x.card = (n = 1) => until(() => x.cards.length >= n && x.cards[n - 1], 'the question');
  x.held = () => until(() => session.held, 'Codex to stop');
  x.end = () => until(() => x.ends[0], 'the end');
  x.answer = (card, answers) => session.respondPermission(card.requestId, { behavior: 'allow', updatedInput: { ...card.input, answers } });
  x.told = (n) => { const [, [part, ...more]] = x.sent[n]; assert.deepEqual([part.type, more], ['text', []]); return part.text; };
  return x;
}
const envelope = (...answers) => `<send_user_message_question_reply>\n${JSON.stringify(answers)}\n</send_user_message_question_reply>`;
const itemOf = (turn, i = 0) => JSON.stringify(['request_user_input_async', `call_turn_${turn}`, i]);
const FILES = envelope({ answer: 'Files', question: 'Where do receipts go?', questionItemId: itemOf(1) });

suite('a question from Codex', { concurrency: 6 }, () => {
  test('is a card once, and the answer goes into the running turn as Codex’s own window sends it', async (t) => {
    const x = codex(t);
    x.hold();
    x.session.sendTurn(ASK);
    const card = await x.card();
    assert.equal(card.toolName, 'AskUserQuestion');
    assert.deepEqual(card.input, { questions: [{ question: 'Where do receipts go?', options: [{ label: 'Database' }, { label: 'Files' }] }] });
    await until(() => x.session.canSteer, 'the turn');
    assert.equal(x.answer(card, { 'Where do receipts go?': 'Files' }), true);
    const end = await x.end();
    assert.deepEqual(x.sent.map(([method]) => method), ['turn/start', 'turn/steer']);
    assert.equal(x.told(1), FILES);
    assert.equal(x.cards.length, 1, 'it comes as started and as completed');
    assert.equal(end.ok, true);
    assert.equal(end.finalText, 'Where do receipts go? -> Files (call_turn_1 0)');
    assert.equal(end.aside, 'I look at the task.\n\nI have the answer.');
    assert.equal(x.answer(card, {}), false, 'answered once');
  });

  test('stays open when Codex stops, and the answer starts its next turn within the same reply', async (t) => {
    const x = codex(t);
    x.session.sendTurn(ASK);
    await x.held();
    assert.deepEqual([x.ends.length, x.session.busy], [0, true]);
    x.answer(x.cards[0], { 'Where do receipts go?': 'Files' });
    const end = await x.end();
    assert.deepEqual(x.sent.map(([method]) => method), ['turn/start', 'turn/start']);
    assert.equal(x.told(1), FILES);
    assert.equal(end.resultText, 'I look at the task.\n\nI need your choice first.\n\nI have the answer.\n\nWhere do receipts go? -> Files (call_turn_1 0)');
    assert.equal(end.finalText, 'Where do receipts go? -> Files (call_turn_1 0)');
    assert.equal(end.aside, 'I look at the task.\n\nI need your choice first.\n\nI have the answer.');
    const file = (n) => `diff --git a/turn_${n}.md b/turn_${n}.md\nnew file mode 100644\n--- /dev/null\n+++ b/turn_${n}.md\n@@ -0,0 +1 @@\n+turn_${n}\n`;
    assert.equal(end.diff, file(1) + file(2), 'what both turns changed, oldest first');
    await sleep(50);
    assert.equal(x.ends.length, 1);
    // Nothing of it is left for the next message.
    x.ends.length = 0;
    x.session.sendTurn('hello');
    const next = await x.end();
    assert.deepEqual([next.ok, next.finalText, next.diff, x.sent.length], [true, undefined, '', 3]);
  });

  test('reaches an older Codex, which takes nothing into a running turn, with the next one', async (t) => {
    const x = codex(t, { steers: '' });
    x.hold();
    x.session.sendTurn(ASK);
    const card = await x.card();
    await until(() => x.session.canSteer, 'the turn');
    x.answer(card, { 'Where do receipts go?': 'Files' });
    await until(() => x.session.steerMissing, 'the refusal');
    x.release();
    assert.equal((await x.end()).finalText, 'Where do receipts go? -> Files (call_turn_1 0)');
    assert.deepEqual(x.sent.map(([method]) => method), ['turn/start', 'turn/steer', 'turn/start']);
    assert.equal(x.told(2), FILES);
  });

  test('is told what came of it when the owner answers half of it, closes it, or does not come', async (t) => {
    const cases = [
      [{ behavior: 'allow', updatedInput: { answers: { 'Which size?': 'L' } } }, 'The owner left this one open.', 'L'],
      [{ behavior: 'deny' }, 'The owner gave no answer.', 'The owner gave no answer.'],
      [{ behavior: 'deny', message: 'Nobody answered in time.' }, 'Nobody answered in time.', 'Nobody answered in time.'],
    ];
    await Promise.all(cases.map(async ([decision, first, second]) => {
      const x = codex(t);
      x.session.sendTurn('ASK: Which\tcolour? && Which size? | S | L');
      await x.held();
      assert.deepEqual(x.cards[0].input.questions, [{ question: 'Which\tcolour?', options: [] }, { question: 'Which size?', options: [{ label: 'S' }, { label: 'L' }] }]);
      x.session.respondPermission(x.cards[0].requestId, decision);
      await x.end();
      assert.equal(x.told(1), envelope({ answer: first, question: 'Which colour?', questionItemId: itemOf(1, 0) }, { answer: second, question: 'Which size?', questionItemId: itemOf(1, 1) }));
    }));
  });

  test('is closed by a message of the owner, not by one of somebody else', async (t) => {
    for (const stopped of [false, true]) {
      const x = codex(t);
      if (!stopped) x.hold();
      x.session.sendTurn(ASK);
      const card = await x.card();
      await (stopped ? x.held() : until(() => x.session.canSteer, 'the turn'));
      assert.equal(await x.session.steer('sam', 'The build is green.'), true);
      await until(() => x.read.length, 'sam');
      assert.deepEqual(x.read, [{ id: 'sam' }]);
      assert.equal(x.told(1), 'The build is green.');
      await x.held();
      assert.equal(await x.session.steer('kim', 'Files, please.', { byOwner: true }), true);
      assert.deepEqual(x.read[1], { id: 'kim', answers: [card.requestId] });
      assert.match(x.told(2), /^Files, please\.\n\nYour question to the owner is closed now\. /);
      await x.end();
      assert.equal(x.session.respondPermission(card.requestId, { behavior: 'allow' }), false);
    }
  });

  test('takes both answers at once when it asked twice and another Codex worked in between', async (t) => {
    const x = codex(t);
    x.session.sendTurn(ASK);
    const first = await x.card();
    await x.held();
    await x.session.steer('sam', 'ASK: Which size? | S | L');
    const second = await x.card(2);
    await x.held();
    x.session.mayStart = () => false;
    x.answer(first, { 'Where do receipts go?': 'Files' });
    x.answer(second, { 'Which size?': 'L' });
    x.session.goOn();
    assert.deepEqual([x.sent.length, x.session.held], [2, true], 'not while the other one works');
    x.session.mayStart = () => true;
    x.session.goOn();
    await x.end();
    assert.equal(x.sent.length, 3);
    assert.equal(x.told(2), envelope({ answer: 'Files', question: 'Where do receipts go?', questionItemId: itemOf(1) }, { answer: 'L', question: 'Which size?', questionItemId: itemOf(2) }));
  });

  test('ends with the turn that is stopped or whose Codex is gone', async (t) => {
    const x = codex(t);
    x.session.sendTurn(ASK);
    await x.held();
    x.session.interrupt();
    assert.deepEqual([x.ends[0].ok, x.ends[0].error, x.session.held, x.session.busy], [false, 'Interrupted by the human.', false, false]);
    assert.equal(x.answer(x.cards[0], {}), false);
    x.session.sendTurn(ASK);
    await x.held();
    x.session.child.kill();
    await until(() => x.ends[1], 'the end');
    assert.deepEqual([x.ends[1].ok, x.session.held], [false, false]);
    assert.deepEqual(x.sent.map(([method]) => method), ['turn/start', 'turn/start']);
  });
});

async function room(t) {
  const home = folder(t, () => hub.close());
  const hold = path.join(home, 'hold');
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: path.join(home, 'data'), rootDir: home, token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false,
    runnerEnv: { ...bare(home), FAKE_HOLD_FILE: hold, FAKE_CODEX_STEER: '1' },
  });
  const { url } = await hub.listen();
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const headers = { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0] };
  const owner = async (method, route, body) => (await fetch(url + route, { method, headers, body: body && JSON.stringify(body) })).json();
  const { runner } = hub.runtime;
  const r = {
    owner, runner, hold: () => fs.writeFileSync(hold, ''), release: () => fs.rmSync(hold, { force: true }),
    agent: (id) => owner('POST', '/api/runner/agents', { id, provider: 'codex', command: [process.execPath, FAKE], hubTools: false, contextMessages: 0, approvalMode: 'auto-edits' }),
    say: (body) => owner('POST', '/api/messages', { channel: 'general', sender: 'human', body }),
    card: () => until(async () => (await owner('GET', '/api/needs-you')).pending_approvals[0], 'the card'),
    answer: (card, text) => owner('POST', `/api/runner/approvals/${card.id}`, { decision: 'allow', message: text, updatedInput: { ...card.input, answers: { [card.input.questions[0].question]: text } } }),
    reply: (id, n = 1) => until(() => hub.db.readMessages({ channel: 'general', sender: id, limit: 50 })[n - 1], `answer ${n} of ${id}`),
    session: (id) => runner.agents.get(id).current?.session,
    notes: () => hub.db.readMessages({ channel: 'general', sender: 'system', limit: 50 }).map((m) => m.body),
  };
  return r;
}

test('the room posts the answer, keeps what Codex said on the way with its steps, and does not ask the same twice', async (t) => {
  const r = await room(t);
  await r.agent('cx');
  await r.say('@cx ASK: Which database should we use? | Postgres | SQLite');
  const card = await r.card();
  await until(() => r.session('cx')?.held, 'Codex to stop');
  assert.equal(r.runner.liveRuns()[0].status, 'awaiting_approval');
  await r.answer(card, 'Postgres');
  const first = await r.reply('cx');
  assert.equal(first.body, 'Which database should we use? -> Postgres (call_turn_1 0)');
  assert.equal(first.meta.thinking, 'I look at the task.\n\nI need your choice first.\n\nI have the answer.');

  await r.say('@cx ASK: What database do you want to use? | Postgres | SQLite');
  assert.match((await r.reply('cx', 2)).body, /^What database do you want to use\? -> Postgres/);
  assert.equal(r.runner.store.listApprovals({ status: 'pending' }).length, 0);

  // Or the owner just writes.
  await r.say('@cx ASK: Which colour should the button have? | Blue | Green');
  await r.card();
  await until(() => r.session('cx')?.held, 'Codex to stop');
  await r.say('@cx Blue, like the logo');
  assert.match((await r.reply('cx', 3)).body, /^Read: /);
  const done = r.runner.store.listApprovals({ status: 'allowed' })[0];
  assert.deepEqual([done.decided_by, done.note], ['human', 'Blue, like the logo']);
  assert.equal((await r.owner('GET', '/api/needs-you')).pending_approvals.length, 0);
});

test('a question that is skipped, or that nobody answers in time, lets Codex go on without an answer', async (t) => {
  const r = await room(t);
  await r.agent('cx');
  await r.say(`@cx ${ASK}`);
  await r.owner('POST', `/api/runner/approvals/${(await r.card()).id}`, { decision: 'deny' });
  const goOn = 'Go on without an answer where you can, else stop and say what is missing. (call_turn_';
  assert.equal((await r.reply('cx')).body, `Where do receipts go? -> The owner closed this question without an answer. ${goOn}1 0)`);

  r.runner.agents.get('cx').config.approvalTimeoutSec = 0.3;
  await r.say('@cx ASK: Which colour should the button have? | Blue | Green');
  assert.match((await r.reply('cx', 2)).body, new RegExp(`^Which colour should the button have\\? -> Nobody answered in time\\. ${goOn.replace(/[.()]/g, '\\$&')}`));
  assert.equal(r.runner.store.listApprovals({ status: 'pending' }).length, 0);
  assert.match(r.notes().at(-1), /^`cx` asked "Which colour should the button have\?" and got no answer within 0\.3 seconds, so it went on without one\.$/);
});

test('while one Codex waits for the owner another one on the same sign-in works, and still only one at a time', async (t) => {
  const r = await room(t);
  for (const id of ['cx', 'cy']) await r.agent(id);
  await r.say(`@cx ${ASK}`);
  const card = await r.card();
  await until(() => r.session('cx')?.held, 'cx to stop');
  r.hold();
  await r.say('@cy SLOW work');
  await until(() => r.session('cy')?.canSteer, 'cy to work');
  await r.answer(card, 'Files');
  await sleep(100);
  assert.equal(r.session('cx').held, true, 'cy is not done');
  r.release();
  const other = await r.reply('cy');
  const mine = await r.reply('cx');
  assert.equal(mine.body, 'Where do receipts go? -> Files (call_turn_1 0)');
  assert.ok(mine.seq > other.seq, 'it went on after cy was done');
});
