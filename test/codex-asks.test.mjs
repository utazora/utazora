// Codex asks in a message of its own and does not wait: it works on, or ends its turn. The question stays open in the room
// either way, and the owner's answer is a message like any other, into the turn that runs or into the next one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CodexAppServerSession } from '../src/runners/adapters/codex-app-server.mjs';
import { Keychain, memoryBackend } from '../src/runners/keychain.mjs';
import { createHubServer } from '../src/server.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-codex.mjs');
const TOKEN = 'ahub_test_token_asks_0123456789abcdef0123456789';
const WORKS_FIRST = 'open and run them now, before you answer';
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

suite('Codex itself', { concurrency: 4 }, () => {
  function codex(t) {
    const home = folder(t, () => session.stop());
    const hold = path.join(home, 'hold');
    const session = new CodexAppServerSession({
      provider: 'codex', config: { id: 'cx', approvalMode: 'auto-edits' }, cwd: home, systemPrompt: '',
      command: { file: process.execPath, prefixArgs: [FAKE] }, env: { ...bare(home), FAKE_HOLD_FILE: hold, FAKE_CODEX_STEER: '1' },
    });
    const x = { session, asked: [], cards: [], ends: [], hold: () => fs.writeFileSync(hold, '') };
    for (const [event, list] of [['question', x.asked], ['permission', x.cards], ['turn_end', x.ends]]) session.on(event, (e) => list.push(e));
    x.end = (n = 1) => until(() => x.ends[n - 1], 'the end');
    return x;
  }

  test('asks once, and its turn ends like any other', async (t) => {
    const x = codex(t);
    x.session.sendTurn(ASK);
    const end = await x.end();
    assert.deepEqual(x.asked, [{ id: 'call_turn_1', questions: [{ question: 'Where do receipts go?', options: [{ label: 'Database' }, { label: 'Files' }] }] }], 'it comes as started and as completed');
    assert.deepEqual([x.cards.length, end.ok, x.session.busy], [0, true, false], 'nothing waits for the answer');
    assert.equal(end.resultText, 'I look at the task.\n\nI need your choice first.');
    assert.deepEqual([end.finalText, end.aside], ['I need your choice first.', 'I look at the task.']);
    x.session.sendTurn('hello');
    const next = await x.end(2);
    assert.deepEqual([next.ok, next.finalText, next.aside], [true, undefined, undefined], 'nothing of it is left for the next turn');
  });

  test('asks two things in one, with and without options, and hears a message while it goes on', async (t) => {
    const x = codex(t);
    x.hold();
    x.session.sendTurn('JUST ASK: Which\tcolour? && Which size? | S | L');
    await until(() => x.asked.length && x.session.canSteer, 'the question');
    assert.deepEqual(x.asked[0].questions, [{ question: 'Which\tcolour?', options: [] }, { question: 'Which size?', options: [{ label: 'S' }, { label: 'L' }] }]);
    assert.equal(await x.session.steer('sam', 'The build is green.'), true);
    assert.equal((await x.end()).finalText, 'Read: The build is green.');
  });
});

async function room(t, { ids = ['cx'], steers = '1' } = {}) {
  const home = folder(t, () => hub.close());
  const hold = path.join(home, 'hold'), prompts = path.join(home, 'prompts');
  const env = { ...bare(home), FAKE_HOLD_FILE: hold, FAKE_CODEX_STEER: steers, FAKE_CODEX_PROMPTS_FILE: prompts };
  const open = async () => {
    hub = createHubServer({
      host: '127.0.0.1', port: 0, dataDir: path.join(home, 'data'), rootDir: home, token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false,
      runnerEnv: env, runnerKeychain: new Keychain({ backend: memoryBackend() }),
    });
    ({ url } = await hub.listen());
    const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
    headers = { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0] };
  };
  let hub, url, headers;
  await open();
  const owner = async (method, route, body) => (await fetch(url + route, { method, headers, body: body && JSON.stringify(body) })).json();
  const program = async (body) => (await fetch(`${url}/api/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ channel: 'general', sender: 'human', body }) })).json();
  const decide = (card, body) => owner('POST', `/api/runner/approvals/${card.id}`, body);
  const r = {
    owner, program, env, get runner() { return hub.runtime.runner; }, get db() { return hub.db; },
    restart: async () => { await hub.close(); await open(); },
    hold: () => fs.writeFileSync(hold, ''), release: () => fs.rmSync(hold, { force: true }),
    prompts: () => fs.readFileSync(prompts, 'utf8').trim().split('\n').map((l) => JSON.parse(l).text),
    say: async (body, more) => (await owner('POST', '/api/messages', { channel: 'general', sender: 'human', body, ...more })).message,
    /** Written in the owner's name by the app: a routine, a pull request, a note about a secret. */
    asOwner: (body, more) => hub.runtime.postAndBroadcast({ channel: 'general', sender: 'human', body, delivery_mode: 'steer', meta: { actor: 'human' }, ...more }).message,
    outside: (message) => hub.outside.postAndBroadcast(message),
    open: async () => (await owner('GET', '/api/needs-you')).pending_approvals,
    card: (n = 1) => until(async () => (await r.open()).length >= n && (await r.open()).sort((a, b) => a.created_at.localeCompare(b.created_at))[n - 1], 'the card'),
    press: (card, ...answers) => decide(card, { decision: 'allow', updatedInput: { ...card.input, answers: Object.fromEntries(card.input.questions.map((q, i) => [q.question, answers[i] || ''])) } }),
    skip: (card) => decide(card, { decision: 'deny' }),
    from: (sender, channel = 'general') => hub.db.readMessages({ channel, sender, limit: 50 }),
    reply: (n = 1, id = 'cx') => until(() => r.from(id)[n - 1], `answer ${n} of ${id}`),
    idle: (id = 'cx') => until(() => { const { current, ending, queue } = r.runner.agents.get(id); return !current && !ending && !queue.length; }, `${id} to be done`),
    working: (id = 'cx') => until(() => r.runner.agents.get(id).current?.session?.canSteer, `${id} to work`),
    runs: () => r.runner.store.listRuns({ limit: 50 }).length,
    decided: (id) => { const a = r.runner.store.getApproval(id); return [a.status, a.decided_by, a.note]; },
  };
  for (const id of ids) await owner('POST', '/api/runner/agents', { id, provider: 'codex', command: [process.execPath, FAKE], hubTools: false, contextMessages: 0, approvalMode: 'auto-edits' });
  return r;
}
const QUESTION = '**Where do receipts go?**\n- Database\n- Files';

suite('its question in the room', { concurrency: 6 }, () => {
  test('is answered into the turn that asked, while that goes on', async (t) => {
    const r = await room(t);
    r.hold();
    const asked = await r.say(`@cx ${ASK}`);
    const card = await r.card();
    assert.deepEqual([card.channel, card.tool_name, card.expires_at, r.runner.liveRuns()[0].status], ['general', 'AskUserQuestion', '', 'running'], 'it works on, and nothing runs out');
    await r.working();
    await r.press(card, 'Files');
    const reply = await r.reply();
    assert.equal(reply.body, 'Where do receipts go? -> Files');
    assert.deepEqual([reply.meta.asks, reply.meta.approvals, r.runs()], [undefined, 0, 2], 'the answer was read in the same turn');
    const answer = r.from('human').at(-1);
    assert.deepEqual([answer.body, answer.reply_to, answer.to, answer.meta.answers], ['> Where do receipts go?\n\nFiles', asked.seq, ['cx'], [card.id]]);
    assert.deepEqual(r.decided(card.id), ['allowed', 'human', 'Files']);
    assert.equal((await r.press(card, 'Database')).ok, undefined, 'answered once');
  });

  test('stays open after its turn, with what it said, and the answer starts the next one with the same settings', async (t) => {
    const r = await room(t);
    const root = await r.say('A thread');
    await r.say(`@cx ${ASK}`, { reply_to: root.seq, overrides: { planMode: true, effort: 'high' } });
    const reply = await r.reply();
    const [card] = await r.open();
    assert.equal(reply.body, `I need your choice first.\n\n${QUESTION}`, 'other AIs read what it asks');
    assert.equal(reply.meta.thinking, 'I look at the task.');
    assert.deepEqual(reply.meta.asks, { ids: [card.id], text: QUESTION });
    await r.idle();
    await r.press(card, 'Files');
    assert.equal((await r.reply(2)).body, 'Where do receipts go? -> Files');
    const answer = r.from('human').at(-1);
    assert.equal(answer.reply_to, root.seq);
    assert.deepEqual([answer.meta.overrides.planMode, answer.meta.overrides.effort], [true, 'high']);
    assert.match(r.prompts().at(-1), /\[Mode: PLAN/);
    assert.equal((await r.open()).length, 0);
  });

  test('is all there is when Codex says nothing else', async (t) => {
    const r = await room(t);
    await r.say(`@cx JUST ${ASK}`);
    assert.equal((await r.reply()).body, QUESTION);
    assert.equal((await r.open()).length, 1);
  });

  test('is all there is of a turn that says nothing, also when it was answered or skipped', async (t) => {
    const r = await room(t, { steers: '' });
    r.hold();
    await r.say(`@cx JUST ${ASK}`);
    await r.skip(await r.card());
    r.release();
    assert.deepEqual([(await r.reply()).body, (await r.reply()).meta.asks], [QUESTION, undefined]);
  });

  test('is not said again when it is settled and Codex posted its result with a tool', async (t) => {
    const r = await room(t, { steers: '' });
    r.hold();
    await r.say(`@cx JUST ${ASK}`);
    await r.skip(await r.card());
    r.db.postMessage({ channel: 'general', sender: 'cx', body: 'Done. The notes are in files now.' });
    r.release();
    await r.idle();
    assert.deepEqual(r.from('cx').map((m) => m.body), ['Done. The notes are in files now.']);
  });

  test('leaves nothing out of the reply that its thoughts could not hold', async (t) => {
    const r = await room(t);
    await r.say(`@cx LONG ${ASK}`);
    const { body, meta } = await r.reply();
    assert.ok(body.length > 5000 && body.endsWith(`That was all.\n\nI need your choice first.\n\n${QUESTION}`), body.slice(-200));
    assert.equal(meta.thinking, undefined);
  });

  test('keeps its card when the answer cannot reach the AI', async (t) => {
    const r = await room(t);
    await r.say(`@cx ${ASK}`);
    await r.reply();
    await r.idle();
    const card = await r.card(), answer = async () => [(await r.press(card, 'Files')).error, r.from('human').length, (await r.open()).length];
    await r.owner('PATCH', '/api/runner/agents/cx', { enabled: false });
    assert.deepEqual(await answer(), ['@cx is switched off. Switch it on, then answer.', 1, 1]);
    await r.owner('PATCH', '/api/runner/agents/cx', { enabled: true });
    const busy = r.runner.agents.get('cx').recentRuns;
    busy.push(...Array(8).fill(Date.now()));
    assert.deepEqual(await answer(), ['@cx has had 8 messages in a minute. Answer again shortly.', 1, 1]);
    r.runner.agents.get('cx').recentRuns = [];
    assert.deepEqual(await answer(), [undefined, 2, 0]);
    assert.equal((await r.reply(2)).body, 'Where do receipts go? -> Files');
  });

  test('is still open after a restart', async (t) => {
    const r = await room(t);
    await r.say(`@cx ${ASK}`);
    assert.match((await r.reply()).body, /^I need your choice first\./);
    await r.idle();
    await r.restart();
    const [card] = await r.open();
    await r.press(card, 'Files');
    assert.equal((await r.reply(2)).body, 'Where do receipts go? -> Files');
    // One that was asked in a turn the restart cut off is gone with it.
    r.hold();
    await r.say('@cx ASK: Which colour? | Blue | Green');
    const cut = await r.card();
    await r.restart();
    assert.deepEqual([await r.open(), r.decided(cut.id)[0]], [[], 'expired']);
  });

  test('is closed by what the owner writes, wherever and however, and by nobody else', async (t) => {
    const r = await room(t, { ids: ['cx', 'cy'] });
    await r.say(`@cx ${ASK}`);
    await r.reply();
    await r.idle();
    const card = await r.card();
    r.asOwner('@cx Look at the new pull request.');
    await r.reply(2);
    r.db.upsertAgent({ id: 'sam', display_name: 'Sam', status: 'online' });
    r.asOwner('@cx Database, I think.', { sender: 'sam', meta: {} });
    await r.reply(3);
    await r.program('@cx The nightly build is done.');
    await r.reply(4);
    await r.owner('PATCH', '/api/runner/agents/cx', { trigger: 'channel', role: 'keeper' });
    await r.say('@cy hello');
    await r.reply(1, 'cy');
    await r.reply(5);
    await r.idle();
    assert.deepEqual((await r.open()).map((a) => a.id), [card.id], 'not by a routine in the owner’s name, a program with the token, or what the owner tells another AI');
    await r.say('Files, like last time', { to: ['keeper'], reply_to: (await r.reply()).seq, overrides: { planMode: true } });
    const read = await r.reply(6);
    assert.match(read.body, /Files, like last time Your question to the owner is closed now\. If this message does not answer it and you still have to know, ask again\.$/);
    assert.deepEqual([await r.open(), r.decided(card.id)], [[], ['allowed', 'human', 'Files, like last time']]);
  });

  test('is closed by a message that Codex reads while it works', async (t) => {
    const r = await room(t);
    r.hold();
    await r.say(`@cx ${ASK}`);
    await r.card();
    await r.working();
    await r.say('@cx Files');
    assert.match((await r.reply()).body, /^Read: .*Files Your question to the owner is closed now\./s);
    assert.equal((await r.open()).length, 0);
  });

  test('can be skipped: Codex hears it while it works, and is left alone when it is done', async (t) => {
    const r = await room(t);
    r.hold();
    await r.say(`@cx ${ASK}`);
    const first = await r.card();
    await r.working();
    await r.skip(first);
    assert.equal((await r.reply()).body, 'Read: The owner closed this question without an answer: "Where do receipts go?" Go on without an answer where you can, else stop and say what is missing.');
    r.release();
    await r.say('@cx ASK: Which colour? | Blue | Green');
    await r.reply(2);
    await r.idle();
    const runs = r.runs();
    await r.skip(await r.card());
    await sleep(100);
    assert.deepEqual([await r.open(), r.runs()], [[], runs]);
  });

  test('goes with the turn that is stopped, the room and the AI', async (t) => {
    const r = await room(t, { ids: ['cx', 'cy'] });
    r.hold();
    await r.say(`@cx ${ASK}`);
    const stopped = await r.card();
    await r.owner('POST', '/api/runner/agents/cx/interrupt', {});
    await r.idle();
    assert.equal(r.decided(stopped.id)[0], 'expired');
    assert.equal((await r.reply()).body, `I look at the task.\n\n${QUESTION}\n\n_Interrupted._`, 'it can still be read');
    r.release();
    await r.say(`@cx ${ASK}!`);
    assert.equal((await r.reply(2)).body, `I look at the task.\n\nI need your choice first.\n\n${QUESTION}\n\n**Run failed:** stream disconnected`);
    assert.deepEqual([await r.open(), (await r.reply(2)).meta.asks], [[], undefined]);
    for (const [name, close] of [['shut', () => r.owner('PATCH', '/api/channels/shut', { archived: true })], ['side', () => r.owner('POST', '/api/channels/side/merge-back', {})], ['idle', () => r.owner('POST', '/api/channels/tidy', { archive_channels: ['idle'] })], ['left', () => r.owner('POST', '/api/channels/left/members', { agent: 'cx', action: 'kick' })], ['gone', () => r.owner('DELETE', '/api/channels/gone')], ['shop', () => r.owner('DELETE', '/api/runner/agents/cx')]]) {
      await r.owner('POST', '/api/channels', { name });
      await r.say(`@cx ASK: What about ${name}? | Yes | No`, { channel: name });
      assert.equal((await r.card()).channel, name);
      await until(() => r.from('cx', name).length, 'the reply');
      await r.idle();
      await close();
      assert.deepEqual(await r.open(), [], name);
    }
  });

  test('keeps nobody else from working, on the same sign-in too', async (t) => {
    const r = await room(t, { ids: ['cx', 'cy'] });
    await r.say(`@cx ${ASK}`);
    await r.reply();
    const first = await r.card();
    await r.say('@cy hello');
    assert.match((await r.reply(1, 'cy')).body, /me=cy/);
    await r.say('@cx hello');
    assert.match((await r.reply(2)).body, /^Read: /);
    assert.equal(r.decided(first.id)[0], 'allowed', 'the talk went on without it');

    // Only one works at a time. The one that waited goes on when the other is deleted, and what that asked is gone.
    r.hold();
    await r.say(`@cy ${ASK}`);
    const last = await r.card();
    await r.working('cy');
    await r.say('@cx hello again');
    await until(() => r.runner.agents.get('cx').queue.length, 'cx to wait');
    await r.owner('DELETE', '/api/runner/agents/cy');
    assert.match((await r.reply(3)).body, /me=cx/);
    assert.equal(r.decided(last.id)[0], 'expired');
  });

  test('is not asked twice: the answer from before goes to it, and one answer serves every AI that asks the same', async (t) => {
    const r = await room(t, { ids: ['cx', 'cy'] });
    const same = 'ASK: Which database should we use? | Postgres | SQLite';
    await r.say(`@cx ${same}`);
    await r.reply();
    await r.say(`@cy ${same}`);
    await r.reply(1, 'cy');
    await r.idle('cy');
    await r.press(await r.card(1), 'Postgres');
    assert.equal((await r.reply(2)).body, 'Which database should we use? -> Postgres');
    assert.equal((await r.reply(2, 'cy')).body, 'Which database should we use? -> Postgres');
    await r.idle('cy');

    // The answer is a message that the whole room reads: it goes into no other room, and under no other question.
    await r.owner('POST', '/api/channels', { name: 'team' });
    const mail = (ask) => `ASK: ${ask} | Mailgun | Postmark`;
    await r.say(`@cx ${mail('Which mail server should we use?')}`);
    await r.say(`@cy ${mail('Which mail server should the order mails use?')}`);
    await r.reply(3, 'cy');
    await r.idle('cy');
    await r.say(`@cy ${mail('Which mail server should we use?')}`, { channel: 'team' });
    await r.card(3);
    const cards = await r.open(), [mine] = cards.splice(cards.findIndex((a) => a.agent_id === 'cx'), 1);
    await r.press(mine, 'Mailgun, Anna runs it');
    await r.reply(4);
    assert.deepEqual((await r.open()).map((a) => a.id).sort(), cards.map((a) => a.id).sort());
    assert.equal(r.from('human', 'team').length, 1);
    await r.idle();
    r.hold();
    await r.say('@cx ASK: What database do you want to use? | Postgres | SQLite');
    assert.match((await r.reply(5)).body, /^What database do you want to use\? -> Postgres \(the owner's answer on .+ ask the same question once more and it goes to the owner\.$/);
    assert.equal((await r.open()).length, 2);
  });

  test('is asked after all when its turn is over before the answer from before gets there', async (t) => {
    const r = await room(t, { steers: 'late' });
    const same = 'ASK: Which database should we use? | Postgres | SQLite';
    await r.say(`@cx ${same}`);
    await r.reply();
    await r.idle();
    await r.press(await r.card(), 'Postgres');
    await r.reply(2);
    await r.idle();
    r.hold();
    await r.say(`@cx ${same}`);
    const { body, meta } = await r.reply(3), [card] = await r.open();
    assert.match(body, /\*\*Which database should we use\?\*\*/);
    assert.deepEqual(meta.asks?.ids, [card?.id]);
  });

  test('is a card as well when an older Codex takes nothing into its turn, and two answers are one message', async (t) => {
    const r = await room(t, { steers: '' });
    r.hold();
    await r.say('@cx ASK: Which @team colour? | *Blue* | Green && Which size?');
    const card = await r.card();
    await r.press(card, '*Blue*', 'L');
    r.release();
    assert.equal((await r.reply(2)).body, 'Which `@team` colour? -> *Blue*; Which size? -> L');
    assert.deepEqual(r.db.getMessage(r.from('human').at(-1).seq).mentions.filter((m) => m !== 'cx'), []);
  });

  test('is text in a sealed answer, where a card would tell it too early', async (t) => {
    const r = await room(t, { ids: ['cx', 'cy'] });
    await r.say(`@cx @cy ${ASK}`, { to: ['cx', 'cy'], require_blind_round: true });
    for (const id of ['cx', 'cy']) assert.equal((await r.reply(1, id)).body, `I need your choice first.\n\n${QUESTION}`);
    assert.deepEqual([(await r.open()).length, r.runner.store.listApprovals({}).length], [0, 0]);
  });

  test('is text in the answer to somebody outside, who gets no word of the room’s own rules for Codex', async (t) => {
    const r = await room(t);
    const outside = { service: 'slack', person: 'Mina', place: '#dev' };
    r.outside({ channel: 'general', sender: 'from-slack', to: ['cx'], body: ASK, client: 'slack', meta: { actor: 'outside', outside } });
    assert.equal((await r.reply()).body, `I need your choice first.\n\n${QUESTION}`);
    assert.equal((await r.open()).length, 0);
    await r.idle();
    await r.say('@cx hello', { overrides: { planMode: true } });
    await r.reply(2);
    await r.idle();
    await r.say('@cx hello');
    await r.reply(3);
    assert.deepEqual(r.prompts().map((p) => p.includes(WORKS_FIRST)), [false, false, true], 'not for others, not for a plan');
  });
});
