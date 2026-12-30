// One AI looks at what another one changed. The verdict holds for the files as they were, and two AIs
// that check each other by themselves always stop.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { MAX_ROUNDS, createChecks, printOf, verdictOf } from '../src/checks.mjs';
import { HubDB } from '../src/db.mjs';
import { aboutOf, isQuiet, isSaidByButton, renderAsked, renderCheck, renderVerdict } from '../src/public/assets/check-ui.js';
import { createHubServer } from '../src/server.mjs';

const TOKEN = 'ahub_test_token_checks_0123456789abcdef0123456789';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeoutMs = 45_000) { // a full Mac at GitHub took 12 s for one step
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(15)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`timed out waiting for ${label}`);
}

/** Checks without a server and without files. */
const plain = (db, more = {}) => createChecks({
  db, human: 'human', env: process.env,
  room: { post: (m) => ({ message: db.postMessage(m), delivery: { undelivered: m.to.includes('nobody-home') ? [{ agent: 'nobody-home', reason: 'offline_no_auto_wake' }] : [] } }), changed() {}, callable: (id) => id || '', checkerOf: () => '', another: () => '', owes: () => true, runs: () => false, stepsOf: (m) => m.meta?.timeline || [], diffOf: () => null, folderOf: () => '', changesOf: () => null, elsewhere: () => false, ...more },
});

/** A room with `writer`, who changes app.js on every turn (or does what `writes` says), and `reader`, who says what `answers` holds. `reader` runs before it answers. */
async function room(t, { answers = [], reader = null, writes = null, hears = false } = {}) {
  const dataDir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-checks-'));
  const rootDir = path.join(dataDir, 'project');
  fs.mkdirSync(rootDir);
  const file = path.join(rootDir, 'app.js');
  fs.writeFileSync(file, 'one\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: rootDir, stdio: 'ignore' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'first');
  let edits = 0;
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, rootDir, token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false, automationsAutoStart: false,
    runnerSessionFactory: (_provider, opts) => {
      const session = Object.assign(new EventEmitter(), {
        persistent: true, alive: true, supportsLiveOverride: () => true, interrupt: () => true,
        async stop() { session.alive = false; },
        sendTurn() {
          queueMicrotask(async () => {
            let text = 'I changed app.js.';
            const uses = (name) => session.emit('tool', { id: `${name}${edits}`, name, input: { file_path: file }, summary: 'app.js' });
            if (opts.config.id === 'writer' && writes) text = await writes({ file, uses, rootDir }) || text;
            else if (opts.config.id === 'writer') { uses('Edit'); fs.appendFileSync(file, `edit ${++edits}\n`); }
            else { text = answers.shift() ?? 'READY'; await reader?.({ file, uses }); }
            if (typeof text === 'object') { // its plan allows nothing more for an hour
              const resetsAt = new Date(Date.now() + 3_600_000).toISOString(), window = { id: 'five_hour', label: '5-hour', resetsAt };
              session.emit('limits', { windows: [{ ...window, used: 100 }], reached: { ...window, at: new Date().toISOString() } });
              return session.emit('turn_end', { ok: false, resultText: '', costUsd: 0, usage: null, sessionId: 's', error: 'usage limit reached', limitReached: true, denials: [] });
            }
            session.emit('text', { delta: text });
            session.emit('turn_end', { ok: true, resultText: '', costUsd: 0, usage: null, sessionId: 's', error: null, denials: [] });
          });
        },
      });
      return session;
    },
  });
  const { url } = await hub.listen();
  t.after(async () => {
    await hub.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const request = async (method, route, body, headers) => {
    const res = await fetch(`${url}${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  const { cookie } = await request('POST', '/api/auth/login', { token: TOKEN });
  const owner = (method, route, body) => request(method, route, body, { Cookie: cookie });
  for (const id of ['writer', 'reader']) {
    const made = await owner('POST', '/api/runner/agents', { id, provider: 'claude', command: [process.execPath, 'x'], hubTools: false, contextMessages: 0, cwd: rootDir, ...(hears && id === 'writer' ? { trigger: 'channel' } : {}) });
    assert.ok(made.status < 300, JSON.stringify(made.json));
  }
  const from = (sender) => hub.db.readMessages({ channel: 'general', limit: 200 }).filter((m) => m.sender === sender && !m.meta?.managed_notice);
  const r = {
    hub, file, owner, request, from,
    message: (seq) => hub.db.getMessage(seq),
    /** The writer's reply to a new order. */
    async change() {
      const before = from('writer').length;
      await owner('POST', '/api/messages', { channel: 'general', sender: 'human', body: '@writer change it' });
      return until(() => from('writer')[before]?.meta.diff_files && from('writer')[before], 'the change');
    },
    settled: (seq, state) => until(() => hub.db.getMessage(seq).meta.check?.state === state && hub.db.getMessage(seq), `check ${state} on #${seq}`),
  };
  return r;
}

suite('one AI checks what another one changed', { concurrency: 4 }, () => {
  test('a verdict is read from the start of an answer and never made up', () => {
    for (const [text, verdict] of [
      ['READY', 'ready'], ['**READY** Nothing to add.', 'ready'], ['Ready. All 12 tests pass.', 'ready'], ['@human READY\nfine', 'ready'], ['✅ READY', 'ready'], ['Verdict: ready', 'ready'],
      ['I read both files.\n\n**CHANGES NEEDED**\n- app.js:3', 'changes'], ['# Changes needed', 'changes'], ['NOT READY: app.js:3 throws', 'changes'], ['Not ready yet', 'changes'], ['Ready to merge.', 'ready'],
      ['', ''], ['Ready to check #3, I start with app.js.', ''], ['It looks good to me', ''], ['I am ready to start.', ''], ['Already fixed', ''], ['The changes needed some time', ''], ['ALREADY DONE', ''],
    ]) assert.equal(verdictOf(text), verdict, JSON.stringify(text));
  });

  test('the check names no other AI by @, and READY holds until a checked file changes', async (t) => {
    const r = await room(t, { answers: ['READY. I ran the tests.'] });
    const change = await r.change();
    assert.deepEqual([change.meta.diff_files, change.meta.diff_file_list.map((f) => f.path)], [1, ['app.js']], 'the reply says what it changed');
    const asked = await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    assert.equal(asked.status, 201);
    assert.deepEqual(asked.json.message.to, ['reader']);
    assert.deepEqual(asked.json.message.mentions, ['reader'], 'the writer is not called as well');
    assert.match(asked.json.message.body, /edit nothing/);
    const checked = await r.settled(change.seq, 'ready');
    const answer = r.message(checked.meta.check.answer);
    assert.equal(answer.sender, 'reader');
    assert.equal(answer.meta.verdict.of, change.seq);

    await r.owner('POST', '/api/checks/refresh', { channel: 'general' });
    assert.equal(r.message(change.seq).meta.check.stale, undefined, 'the same files keep the seal');
    fs.appendFileSync(r.file, 'by hand\n');
    await r.owner('POST', '/api/checks/refresh', { channel: 'general' });
    assert.equal(r.message(change.seq).meta.check.stale, true);
    assert.equal(r.from('writer').length, 1, 'nobody else was started');
  });

  test('a later change by any AI ends the seal without anybody looking', async (t) => {
    const r = await room(t);
    const first = await r.change();
    await r.owner('POST', '/api/checks', { seq: first.seq, checker: 'reader' });
    await r.settled(first.seq, 'ready');
    await r.change();
    await until(() => r.message(first.seq).meta.check.stale, 'the seal to end');
  });

  test('what was found goes back to the writer on one press, and only once it was found', async (t) => {
    const r = await room(t, { answers: ['CHANGES NEEDED\n- app.js:2 is wrong'] });
    const change = await r.change();
    assert.equal((await r.owner('POST', '/api/checks/fix', { seq: change.seq })).status, 404);
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    const { meta } = await r.settled(change.seq, 'changes');
    await sleep(100);
    assert.equal(r.from('writer').length, 1, 'nothing starts by itself');
    const fix = await r.owner('POST', '/api/checks/fix', { seq: meta.check.answer });
    assert.equal(fix.status, 201);
    assert.deepEqual(fix.json.message.mentions, ['writer']);
    await until(() => r.from('writer').length === 2, 'the fix');
    assert.equal(r.message(meta.check.answer).meta.verdict.fix, fix.json.message.seq);
    assert.equal(r.from('reader').length, 1, 'the second look waits for you');
    await until(() => r.message(change.seq).meta.check.fixed, 'the finding to be closed');
    assert.equal(r.message(change.seq).meta.check.reply, r.from('writer').at(-1).seq);
  });

  test('a fix that failed can be asked for again', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    const checks = plain(db);
    const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.' });
    const asked = await checks.ask(work.seq, { checker: 'reader' });
    const found = db.postMessage({ channel: 'general', sender: 'reader', body: 'CHANGES NEEDED', reply_to: asked.seq });
    checks.onMessage(found);
    await checks.idle();
    const reply = async (meta, body = 'x') => {
      const fix = await checks.fix(found.seq);
      assert.equal(db.getMessage(work.seq).meta.check.fix, fix.seq);
      checks.onMessage(db.postMessage({ channel: 'general', sender: 'writer', body, reply_to: fix.seq, meta: { managed: true, trigger_seq: fix.seq, ...meta } }));
      await checks.idle();
      return db.getMessage(work.seq).meta.check;
    };
    assert.equal((await reply({ status: 'error' })).reply, undefined);
    assert.equal(db.getMessage(found.seq).meta.verdict.fix, 0, 'the button is back');
    const { fixed, reply: seq, fix } = await reply({ status: 'done' }, 'That is no mistake, because ...');
    assert.ok(seq && fixed === false, 'an answer without a change is no fix');
    assert.deepEqual([db.getMessage(found.seq).meta.verdict.fix, db.getMessage(found.seq).meta.verdict.reply], [fix, seq], 'the button that costs money is gone');
  });

  test('its own second try closes a finding as well', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    let owes = true;
    const checks = plain(db, { owes: () => owes });
    const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.' });
    const say = async (sender, body, meta) => { const m = db.postMessage({ channel: 'general', sender, body, meta }); checks.onMessage(m); await checks.idle(); return m; };
    const asked = await checks.ask(work.seq, { checker: 'reader' });
    owes = false;
    await say('reader', 'x', { managed: true, status: 'error', trigger_seq: asked.seq });
    assert.equal(db.getMessage(work.seq).meta.check.state, 'failed');
    owes = true; // Retry was pressed on the failed answer
    checks.onRuns();
    await checks.idle();
    assert.equal(db.getMessage(work.seq).meta.check.state, 'asked', 'no button that asks a second time');
    const found = await say('reader', 'CHANGES NEEDED', { managed: true, status: 'done', trigger_seq: asked.seq });
    const fix = await checks.fix(found.seq);
    await say('writer', 'x', { managed: true, status: 'error', trigger_seq: fix.seq });
    const done = await say('writer', 'Fixed.', { managed: true, status: 'done', trigger_seq: fix.seq });
    const { verdict } = db.getMessage(found.seq).meta;
    assert.deepEqual([verdict.fix, verdict.reply], [fix.seq, done.seq]);
  });

  test('an AI that hears everything leaves a check to the one who was asked', async (t) => {
    const r = await room(t, { hears: true, reader: () => sleep(300) });
    const change = await r.change();
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    const { check } = (await r.settled(change.seq, 'ready')).meta;
    assert.equal(r.message(check.answer).sender, 'reader');
    assert.equal(r.from('writer').length, 1, 'the author does not answer for the checker');
  });

  test('what the checker says while it works is not its verdict, and one it gave before its last word counts', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    const checks = plain(db, { runs: () => true });
    const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.' });
    const asked = await checks.ask(work.seq, { checker: 'reader' });
    const said = [['READY to look at it', work.seq], ['CHANGES NEEDED: app.js:2', asked.seq]].map(([body, reply_to]) => db.postMessage({ channel: 'general', sender: 'reader', body, reply_to }));
    for (const m of said) checks.onMessage(m);
    checks.onMessage(db.postMessage({ channel: 'general', sender: 'writer', body: 'READY', meta: { managed: true, status: 'done', trigger_seq: asked.seq } }));
    await checks.idle();
    assert.equal(db.getMessage(work.seq).meta.check.state, 'asked', 'and nobody seals their own work');
    checks.onMessage(db.postMessage({ channel: 'general', sender: 'reader', body: 'I have posted what I found.', meta: { managed: true, status: 'done', trigger_seq: asked.seq } }));
    await checks.idle();
    const { check } = db.getMessage(work.seq).meta;
    assert.deepEqual([check.state, check.answer], ['changes', said[1].seq]);
  });

  test('an AI in its own app can be asked again, and says which of two changes it means', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    const checks = plain(db, { owes: () => null });
    const [top, one, two] = ['Go', 'Done.', 'Also done.'].map((body, i) => db.postMessage({ channel: 'general', sender: i ? 'writer' : 'human', body, reply_to: i ? 1 : undefined }));
    const first = await checks.ask(one.seq, { checker: 'reader' });
    assert.equal((await checks.ask(one.seq, { checker: 'reader' })).seq, first.seq, 'pressed twice');
    db.db.prepare("UPDATE messages SET created_at = '2026-01-01T00:00:00.000Z' WHERE seq = ?").run(first.seq);
    assert.notEqual((await checks.ask(one.seq, { checker: 'reader' })).seq, first.seq, 'it may never answer');
    await checks.ask(two.seq, { checker: 'reader' });
    const states = async (body) => {
      checks.onMessage(db.postMessage({ channel: 'general', sender: 'reader', body, reply_to: top.seq }));
      await checks.idle();
      return [one, two].map((m) => db.getMessage(m.seq).meta.check.state);
    };
    assert.deepEqual(await states('READY'), ['asked', 'asked'], 'no seal on a guess');
    assert.deepEqual(await states(`READY, #${two.seq} is fine.`), ['asked', 'ready']);
    assert.deepEqual(await states('READY'), ['ready', 'ready'], 'only one is left');
  });

  test('a check that waits for a plan ends when you cancel the wait', async (t) => {
    const r = await room(t, { answers: [{}] });
    const change = await r.change();
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    const wait = await until(async () => (await r.owner('GET', '/api/runner/agents/reader')).json.agent.state.plan_limits?.waits?.[0], 'the wait');
    assert.equal(r.message(change.seq).meta.check.state, 'asked');
    await r.owner('POST', `/api/runner/limit-waits/${wait.id}`, { action: 'cancel' });
    await r.settled(change.seq, 'stopped');
  });

  test('files in a new folder are part of the change, and what you edit yourself is not', async (t) => {
    let turn = 0;
    const r = await room(t, { writes: ({ uses, rootDir, file }) => {
      if (++turn === 1) { uses('Write'); fs.mkdirSync(path.join(rootDir, 'cart')); fs.writeFileSync(path.join(rootDir, 'cart', 'total.js'), '1\n'); return ''; }
      uses('Read');
      fs.appendFileSync(file, 'by hand, while it reads\n');
      return 'It is fine.';
    } });
    const change = await r.change();
    assert.deepEqual(change.meta.diff_file_list.map((f) => f.path), ['cart/total.js']);
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    await r.settled(change.seq, 'ready');
    fs.appendFileSync(path.join(path.dirname(r.file), 'cart', 'total.js'), '2\n');
    await r.owner('POST', '/api/checks/refresh', { channel: 'general' });
    assert.equal(r.message(change.seq).meta.check.stale, true);
    await r.owner('PATCH', '/api/channels/general', { checker: 'reader' });
    await r.change();
    await sleep(200);
    assert.equal(r.from('reader').length, 1, 'nothing is checked that no AI changed');
  });

  test('a reply that the AI posted itself is checked like any other', async (t) => {
    const say = 'I changed app.js so that the total counts how many of an item are in the cart.';
    let post;
    const r = await room(t, { writes: ({ uses, file }) => { uses('Edit'); fs.appendFileSync(file, 'edit\n'); post(); return say; } });
    post = () => r.hub.runtime.postAndBroadcast({ channel: 'general', sender: 'writer', body: say, client: 'mcp' });
    await r.owner('PATCH', '/api/channels/general', { checker: 'reader' });
    const change = await r.change();
    assert.ok(!change.meta.managed && change.meta.run_id);
    await r.settled(change.seq, 'ready');
  });

  test('when the checker of a room changes files itself, another AI of the room looks', async (t) => {
    const r = await room(t);
    await r.owner('POST', '/api/messages', { channel: 'general', sender: 'human', body: '@reader hello' });
    await until(() => r.from('reader').length === 1, 'the hello');
    await r.owner('PATCH', '/api/channels/general', { checker: 'writer' });
    const change = await r.change();
    await r.settled(change.seq, 'ready');
    assert.equal(r.message(change.seq).meta.check.by, 'reader');
  });

  test('a checker who edits gets no seal', async (t) => {
    const r = await room(t, { answers: ['READY, I fixed a typo.'], reader: ({ file, uses }) => { uses('Edit'); fs.appendFileSync(file, 'typo\n'); } });
    const change = await r.change();
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    await r.settled(change.seq, 'edited');
  });

  test('a check that never gets its answer says so, and a second try still counts', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    let owes = true;
    const checks = plain(db, { owes: () => owes });
    const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.' });
    const check = () => db.getMessage(work.seq).meta.check;
    const [one, two] = await Promise.all([1, 2].map(() => checks.ask(work.seq, { checker: 'reader' })));
    assert.equal(one.seq, two.seq, 'pressed twice is asked once');
    assert.equal(one.delivery_mode, 'queue', 'it must not slip into what the checker is doing');
    checks.onRuns();
    await checks.idle();
    assert.equal(check().state, 'asked');
    owes = false; // stopped before it said a word
    checks.onRuns({ trigger_seq: one.seq, message_seq: null });
    await checks.idle();
    assert.equal(check().state, 'stopped');
    checks.onMessage(db.postMessage({ channel: 'general', sender: 'reader', body: 'READY', reply_to: work.seq, meta: { managed: true, status: 'done', trigger_seq: one.seq } }));
    await checks.idle();
    assert.equal(check().state, 'ready');

    await checks.ask(work.seq, { checker: 'nobody-home' });
    assert.equal(check().state, 'failed', 'and at once when nobody gets it');
  });

  test('only what the person asked for is checked by itself', async (t) => {
    const asked = async (from, { reply = {} } = {}) => {
      const db = new HubDB(':memory:');
      t.after(() => db.close());
      const checks = plain(db, { checkerOf: () => 'reader' });
      const q = db.postMessage({ channel: 'general', sender: 'human', body: '@writer change it', ...from });
      const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.', reply_to: q.seq, meta: { managed: true, status: 'done', trigger_seq: q.seq, diff_file_list: ['app.js'], run_id: 'run', timeline: [{ type: 'tool', name: 'Bash' }], ...reply } });
      checks.onMessage(work);
      await checks.idle();
      return db.getMessage(work.seq).meta.check?.by || '';
    };
    const mine = { meta: { actor: 'human', human: true } };
    assert.equal(await asked(mine), 'reader');
    assert.equal(await asked({ sender: 'sam', meta: { actor: 'teammate', human_teammate: true } }), '', 'an invited teammate would get the rights of the person');
    assert.equal(await asked({ sender: 'reader', meta: { managed: true } }), '', 'two AIs that call each other would never stop');
    assert.equal(await asked({ meta: { ...mine.meta, own_checker: true } }), '', 'a hand-over brings its own checker');
    assert.equal(await asked(mine, { reply: { diff_shared: true } }), '', 'another AI in the same folder made the change');
    assert.equal(await asked(mine, { reply: { diff_shared: true, timeline: [{ type: 'tool', name: 'Edit' }] } }), 'reader');
    assert.equal(await asked(mine, { reply: { timeline: [{ type: 'tool', name: 'Read' }] } }), '', 'it only read, so you changed the file yourself');
  });

  test('an answer that calls the author sends the findings back itself', async (t) => {
    const r = await room(t, { answers: ['CHANGES NEEDED @writer app.js:2 is wrong'] });
    const change = await r.change();
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    await until(() => r.message(change.seq).meta.check.fixed, 'the fix');
    assert.equal(r.from('human').filter((m) => m.meta.fixes).length, 0, 'nothing is asked twice');
  });

  test('a room that always checks starts by itself and stops after two rounds', async (t) => {
    const r = await room(t, { answers: Array(9).fill('CHANGES NEEDED: app.js:2') });
    assert.equal((await r.owner('PATCH', '/api/channels/general', { checker: 'reader' })).json.channel.checker, 'reader');
    const change = await r.change();
    await until(() => r.from('reader').length === MAX_ROUNDS && r.from('writer').length === MAX_ROUNDS, 'both rounds');
    await sleep(400);
    assert.equal(r.from('reader').length, MAX_ROUNDS);
    assert.equal(r.from('writer').length, MAX_ROUNDS, 'the last word is yours');
    const { check } = r.message(change.seq).meta;
    assert.equal(check.round, 1);
    assert.ok(check.fixed && check.reply === r.from('writer').at(-1).seq, 'the first finding is closed');
    const mine = r.from('human').filter((m) => m.meta.by_itself);
    assert.equal(mine.length, 3, 'two checks and one fix');
    assert.ok(mine.every((m) => !m.subject), 'the button says it, in your language');

    await r.owner('PATCH', '/api/channels/general', { checker: '' });
    await r.change();
    await sleep(200);
    assert.equal(r.from('reader').length, MAX_ROUNDS, 'switched off is off');
  });

  test('only the person can switch it on, and nobody checks their own work', async (t) => {
    const r = await room(t);
    const change = await r.change();
    const bearer = { Authorization: `Bearer ${TOKEN}`, 'X-Agent-Id': 'reader' };
    assert.equal((await r.request('PATCH', '/api/channels/general', { checker: 'reader' }, bearer)).status, 403);
    assert.equal((await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'writer' })).status, 400);
    assert.equal((await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'nobody-here' })).status, 400);
    assert.equal((await r.owner('POST', '/api/checks', { seq: 99999, checker: 'reader' })).status, 404);
    const mine = r.from('human')[0];
    assert.equal((await r.owner('POST', '/api/checks', { seq: mine.seq, checker: 'reader' })).status, 404);
  });

  test('an AI in its own app answers in the thread, and its first word is not the verdict', async (t) => {
    const r = await room(t);
    r.hub.db.upsertAgent({ id: 'outsider', display_name: 'Outsider' });
    const change = await r.change();
    const { json } = await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'outsider' });
    assert.equal(json.message.reply_to, change.reply_to ?? change.seq);
    const answer = (body) => r.request('POST', '/api/messages', { channel: 'general', sender: 'outsider', body, reply_to: json.message.seq }, { Authorization: `Bearer ${TOKEN}` });
    await answer('Looking at it now.');
    await sleep(50);
    assert.equal(r.message(change.seq).meta.check.state, 'asked', 'a first word is not the verdict');
    await answer('READY');
    await r.settled(change.seq, 'ready');
  });

  test('an open question outlives a restart', async (t) => {
    const db = new HubDB(':memory:');
    t.after(() => db.close());
    const work = db.postMessage({ channel: 'general', sender: 'writer', body: 'Done.' });
    const before = plain(db);
    const asked = await before.ask(work.seq, { checker: 'reader' });
    await before.close();
    const after = plain(db);
    after.onMessage(db.postMessage({ channel: 'general', sender: 'reader', body: 'READY', reply_to: asked.seq }));
    await after.idle();
    assert.equal(db.getMessage(work.seq).meta.check.state, 'ready');
  });

  test('a missing file is part of what was checked', async (t) => {
    const dir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-print-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'a'), '1');
    const before = await printOf(dir, ['a', 'b']);
    assert.equal(await printOf(dir, ['b', 'a']), before);
    fs.writeFileSync(path.join(dir, 'b'), '');
    assert.notEqual(await printOf(dir, ['a', 'b']), before);
  });
});

test('the line below a reply says how its check stands and offers the one next step', () => {
  const names = { reader: 'Codex', writer: 'Claude' };
  const line = (meta, options = {}) => renderCheck({ seq: 7, channel: 'general', sender: 'writer', meta }, { nameOf: (id) => names[id] || id, seal: '<seal>', ...options });
  const text = (html) => html.replace('<seal>', '[seal] ').replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const check = (state, more = {}) => ({ check: { by: 'reader', state, ask: 8, answer: 9, ...more } });
  const codex = { id: 'reader', name: 'Codex' };

  assert.equal(line({}), '');
  assert.equal(text(line({}, { checker: codex })), 'Ask Codex to check');
  assert.equal(line({}, { checker: codex, owner: false }), '', 'an invited teammate cannot spend');
  assert.equal(text(line(check('asked', { answer: undefined }))), 'Codex is checking it');
  assert.equal(text(line(check('ready'))), '[seal] Checked by Codex');
  assert.equal(text(line(check('ready', { stale: true }))), '[seal] Files changed after this check Check again');
  assert.equal(text(line(check('ready', { stale: true }), { newest: false })), '[seal]', 'the newer change has a line of its own');
  assert.equal(text(line(check('changes'))), 'Codex found something to fix');
  assert.equal(text(line(check('changes', { fix: 10 }))), 'Codex found something to fix', 'who fixes it stands below what was found');
  assert.equal(text(line(check('changes', { fix: 10, reply: 11, fixed: true }))), 'Fixed');
  assert.equal(text(line(check('changes', { fix: 10, reply: 11, fixed: false }))), 'Claude has answered');
  assert.equal(text(line(check('failed', { answer: undefined }), { checker: codex })), 'Codex could not check it Ask Codex to check');
  assert.equal(text(line(check('stopped', { answer: undefined }), { checker: codex })), 'Check stopped Ask Codex to check');
  assert.equal(text(line(check('answered'))), 'Codex gave no clear answer');
  assert.equal(text(line({ verdict: { of: 5, state: 'changes', author: 'writer' } })), 'Ask Claude to fix it');
  assert.equal(text(line({ verdict: { of: 5, state: 'changes', author: 'writer', fix: 10 } })), 'Claude is fixing it');
  assert.equal(line({ verdict: { of: 5, state: 'changes', author: 'writer', fix: 10, reply: 11 } }), '');
  assert.doesNotMatch(line(check('ready'), { nameOf: () => '<img src=x>' }), /<img/);
});

test('a verdict reads as words, names what it is about, and the request stays in the thread', () => {
  const verdict = (body, state = 'changes') => renderVerdict({ body, meta: { verdict: { of: 3, state } } }, (text) => `[${text}]`);
  assert.equal(verdict('CHANGES NEEDED: app.js:2 is wrong'), '<p class="verdict-word">Needs changes</p>[app.js:2 is wrong]');
  assert.equal(verdict('**READY.** I ran the tests.', 'ready'), '<p class="verdict-word">Looks good</p>[I ran the tests.]');
  assert.equal(verdict('READY', 'ready'), '<p class="verdict-word">Looks good</p>');
  assert.equal(verdict('I looked.\nREADY', 'ready'), '', 'the word further down stays where it is');
  assert.equal(renderVerdict({ body: 'READY to go', meta: {} }, String), '');

  const room = [{ seq: 3, sender: 'writer' }, { seq: 4, meta: { checks: 3 } }, { seq: 5, meta: { trigger_seq: 4, verdict: { of: 3 } } }, { seq: 6, meta: { fixes: { seq: 5 } } }, { seq: 7, meta: { trigger_seq: 6 } }];
  const find = (seq) => room.find((m) => m.seq === seq);
  assert.deepEqual([5, 7, 3].map((seq) => aboutOf(find(seq), find)?.seq ?? null), [3, 5, null]);
  assert.deepEqual(room.filter(isSaidByButton).map((m) => m.seq), [4, 6]);
});

test('the room leaves out what the button said and an automatic check that found nothing', () => {
  const now = new Date().toISOString();
  const all = [{ seq: 1, meta: { checks: 9, by_itself: true } }, { seq: 2, meta: { checks: 9 } }];
  const quiet = (meta, created_at = now) => isQuiet({ seq: 5, created_at, meta }, (seq) => all.find((m) => m.seq === seq));
  assert.equal(quiet({ fixes: { seq: 3 } }), true);
  assert.equal(quiet({ verdict: { state: 'ready', auto: true } }), true);
  assert.equal(quiet({ verdict: { state: 'ready' } }), false, 'you asked, so you get the answer');
  assert.equal(quiet({ verdict: { state: 'changes', auto: true } }), false);
  assert.equal(quiet({ managed: true, status: 'done', trigger_seq: 1 }), true, 'its verdict follows in a moment');
  assert.equal(quiet({ managed: true, status: 'done', trigger_seq: 1 }, '2026-01-01T00:00:00Z'), false, 'and if none follows, it shows');
  assert.equal(quiet({ managed: true, status: 'done', trigger_seq: 2 }), false);
  const asked = (meta) => renderAsked({ body: '@reader Please check', to: ['reader'], meta }, (text) => `[${text}]`, () => 'Codex');
  assert.equal(asked({ checks: 9 }), '<details class="msg-asked"><summary>Ask Codex to check</summary>[@reader Please check]</details>');
  assert.match(asked({ checks: 9, by_itself: true }), /Codex checks every change/);
});
