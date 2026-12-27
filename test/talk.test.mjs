import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { address, createTalk, decides, earsFor, means, pieces, readable, readNow, voicesFor, whyNoAnswer } from '../src/public/assets/talk.js';
import { createHubServer } from '../src/server.mjs';

const AIS = ['Claude', 'Codex', 'Gemini', 'Cursor'].map((name) => ({ id: name.toLowerCase(), name }));
const VOICES = ['Zira', 'David', 'Mark'].map((name) => ({ name, lang: 'en-US', localService: true }));

/**
 * A room with a microphone and a loudspeaker that are not real. The microphone hears whatever the loudspeaker plays,
 * and a recogniser that was told to stop still reports for a moment, as real ones do.
 */
function room({ phone = false, loud = true, lag = 0, stuck = false, voices = VOICES } = {}) {
  let time = 1_000_000, ids = 0;
  const timers = new Map(), ears = new Set();
  const w = { sent: [], said: [], voices: [], shown: [], made: 0, channel: 'general', hidden: false, working: new Set(), closed: {}, refuse: '', kept: [], slow: 0, seq: 100, fail: null, hold: null };
  const clock = { setTimeout: (fn, ms = 0) => { timers.set(++ids, { at: time + ms, fn }); return ids; }, clearTimeout: (id) => timers.delete(id) };
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(setImmediate); };
  w.pass = async (ms) => {
    const until = time + ms;
    await settle();
    for (;;) {
      const [id, next] = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0] || [];
      if (!next) break;
      timers.delete(id); time = Math.max(time, next.at); next.fn();
      await settle();
    }
    time = until;
  };
  const hear = (text, isFinal = true) => { for (const e of ears) e.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); };
  class Ears {
    start() {
      w.made++;
      if (w.refuse) { const why = w.refuse; clock.setTimeout(() => { this.onerror?.({ error: why }); this.onend?.(); }, 5); return; }
      ears.add(this);
    }
    abort() { if (ears.has(this) && !stuck) clock.setTimeout(() => { ears.delete(this); this.onend?.(); }, 120); }
    quit() { ears.delete(this); this.onend?.(); }
  }
  let playing = null;
  const synth = {
    getVoices: () => voices,
    speak(u) {
      w.said.push(u.text); w.voices.push(u.voice?.name); playing = u;
      if (w.slow) { clock.setTimeout(() => { if (playing === u) hear(u.text); }, w.slow); return void clock.setTimeout(() => { if (playing === u) { playing = null; u.onend(); } }, w.slow + 3000); }
      if (loud) { hear(u.text, false); clock.setTimeout(() => hear(u.text), 60 + (lag ? u.text.length * 60 + lag : 0)); }
      clock.setTimeout(() => { if (playing === u) { playing = null; u.onend(); } }, w.slow + 100 + u.text.length * 60);
    },
    cancel() { const u = playing; playing = null; if (u) clock.setTimeout(() => u.onerror({ error: 'interrupted' }), 1); },
  };
  const host = {
    agents: () => AIS, name: (id) => AIS.find((a) => a.id === id)?.name || id, channel: () => w.channel, fix: (text) => text,
    working: (id) => w.working.has(id), roomOfRun: () => 'general', pending: () => w.pending || [],
    hears: (body) => AIS.filter((a) => body.includes(`@${a.id}`) || body.includes('@all')).map((a) => ({ id: a.id, why: w.closed[a.id] || '' })),
    send: async (channel, body) => { if (w.fail) throw w.fail; w.sent.push({ channel, body }); const seq = ++w.seq; if (w.hold) await w.hold; return seq; },
    keepWords: (text) => Boolean(w.kept.push(text)),
  };
  w.talk = createTalk({ Ears, synth, Utterance: class { constructor(text) { this.text = text; } }, host, show: (s) => w.shown.push(s), clock, now: () => time, phone, hidden: () => w.hidden });
  w.hear = hear;
  w.open = () => ears.size;
  w.last = () => [...ears].at(-1);
  w.now = () => w.talk.snapshot();
  w.say = async (text) => { hear(text); await w.pass(1500); };
  w.answer = async (sender, body, more = {}) => {
    const { reply_to = w.seq, meta = {}, ...rest } = more;
    w.talk.event('message', { seq: ++w.seq, channel: 'general', sender, kind: 'chat', body, reply_to, meta: { managed: true, ...meta }, ...rest });
    await w.pass(0);
  };
  w.start = async (to = ['claude']) => { w.talk.start({ lang: 'en-US', to }); await w.pass(0); };
  return w;
}
const LONG = Array.from({ length: 6 }, (_, i) => `Part ${i + 1} tells you about one thing that changed in the shop. It takes a while to read, because there is a lot to say about it. The numbers are on the page.`).join('\n\n');

test('A sentence goes to the AIs it calls by name, and without a name to the one you were talking with', () => {
  const to = (text, more) => { const { to: who, body } = address(text, AIS, { last: ['gemini'], ...more }); return [who.join(), body]; };
  assert.deepEqual(to('Hey Claude, why is it slow?'), ['claude', '@claude, why is it slow?']);
  assert.deepEqual(to('Claude find out why and Codex test it'), ['claude,codex', '@claude find out why and @codex test it']);
  assert.deepEqual(to('Claude and Codex, look at this'), ['claude,codex', '@claude and @codex, look at this']);
  assert.deepEqual(to('Claude, what did Codex write?'), ['claude', '@claude, what did Codex write?'], 'talking about an AI does not call it');
  assert.deepEqual(to('Claude, ask Codex to test it'), ['claude', '@claude, ask Codex to test it']);
  assert.deepEqual(to('and what about the phone'), ['gemini', '@gemini and what about the phone']);
  assert.deepEqual(to('Everyone, what do you think'), ['all', '@all what do you think']);
  assert.deepEqual(to('hey Cloud, look at this'), ['claude', '@claude, look at this'], 'a misheard name counts after "hey"');
  assert.equal(to('Cloud storage is full')[0], 'gemini', 'and an everyday word does not');
  for (const words of ['please code a login form', 'design the login page and code it', 'the server and cloud storage', 'fix the scrollbar and cursor']) assert.equal(to(words)[0], 'gemini', words);
  assert.deepEqual(to('Claude design the login page and code it'), ['claude', '@claude design the login page and code it']);
  assert.equal(to('Cursor fix the login')[0], 'cursor');
  assert.equal(to('Claude and Cursor look at this')[0], 'claude,cursor');
  assert.equal(to('Klaus schaut sich das an')[0], 'gemini');
  assert.equal(address('Claude?', AIS).nameOnly, true);
  assert.deepEqual(to('クロード、バグを直して', { lang: 'ja-JP' }), ['claude', '@claude、バグを直して']);
  assert.equal(to('Frag Claude, warum es langsam ist', { lang: 'de-DE' })[0], 'claude');
});

test('An answer is read like a person would: sentences only, and what cannot be read is named once', () => {
  const { sentences, shows } = readable('## Found it\n\nI changed `src/shop/order.js:42`, see [the page](https://example.com/a/b?c=1).\n\n```js\nconst a = 1;\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- src/a.js\n- src/b.js\n- src/c.js\n\n**Done**, @codex can test it.', { nameOf: (id) => (id === 'codex' ? 'Codex' : id) });
  assert.deepEqual(sentences.map((s) => s.text), ['Found it.', 'I changed order.js, see the page.', 'Done, Codex can test it.']);
  assert.deepEqual(shows, ['code', 'table', 'files']);
  assert.deepEqual(readable('```\nonly code\n```'), { sentences: [], shows: ['code'] });
  const long = readable(LONG).sentences, now = readNow(long);
  assert.ok(now < long.length && long[now - 1].end, 'a long answer stops where a paragraph ends');
  assert.equal(readNow(readable('One. Two. Three.').sentences), 3);
  assert.ok(pieces('a word, '.repeat(80)).every((p) => p.length <= 180));
});

test('Only the whole sentence counts as "go on" or as a decision', () => {
  assert.ok(means('Go on.', 'en-US', 'more'));
  assert.ok(means('yes please', 'en-US', 'yes', 'filler'));
  assert.ok(!means('Go on with the phone layout', 'en-US', 'more'));
  for (const words of ['yes, delete them', 'You may', 'you can merge it now', 'Approve it', 'no']) assert.ok(decides(words, 'en-US'), words);
  for (const words of ['please look at the phone', 'why is it slow', 'nobody buys it']) assert.ok(!decides(words, 'en-US'), words);
  assert.ok(decides('ja, mach das', 'de-DE') && decides('はい、承認します', 'ja-JP') && decides('同意', 'zh-CN'));
  assert.ok(means('weiter', 'de-DE', 'more') && means('続けて', 'ja-JP', 'more') && means('继续', 'zh-CN', 'more'));
});

test('A voice on this device comes before one that sends the text away', () => {
  const voices = [{ name: 'Online', lang: 'en-US', localService: false }, { name: 'Zarvox', lang: 'en-US', localService: true }, { name: 'Here', lang: 'en_GB', localService: true }];
  assert.deepEqual(voicesFor(voices, 'en-US').map((v) => v.name), ['Here']);
  assert.deepEqual(voicesFor(voices.slice(0, 1), 'en-US').map((v) => v.name), ['Online']);
});

test('You speak, it sends, the answer is read aloud, and it listens again', async () => {
  const w = room();
  await w.start();
  assert.equal(w.now().phase, 'listening');
  w.hear('Codex why is', false);
  assert.deepEqual([w.now().heard, w.now().aim.join()], ['Codex why is', 'codex'], 'you see who it will go to while you speak');
  await w.pass(1000);
  w.hear('Codex why is the page slow', false);
  await w.pass(2000);
  assert.equal(w.sent.length, 0, 'it waits while you may still be speaking');
  await w.say('Codex why is the page slow');
  assert.deepEqual(w.sent, [{ channel: 'general', body: '@codex why is the page slow' }]);
  assert.deepEqual([w.now().phase, w.now().waiting.join(), w.open()], ['waiting', 'codex', 0]);
  await w.answer('codex', 'The photos are too big. I made them smaller.');
  assert.deepEqual([w.now().phase, w.now().speaker, w.now().ring], ['speaking', 'codex', 1]);
  await w.pass(5000);
  assert.deepEqual(w.said, ['The photos are too big.', 'I made them smaller.']);
  assert.equal(w.now().phase, 'listening');
  await w.say('and on a phone');
  assert.equal(w.sent[1].body, '@codex and on a phone', 'it stays with the one who just spoke');
});

test('Several AIs answer one after the other, each with a voice of its own', async () => {
  const w = room();
  await w.start();
  await w.say('Claude find out why and Codex test it');
  const asked = w.seq;
  await w.answer('claude', 'It was the photos.', { reply_to: asked });
  await w.answer('codex', 'It is fast now.', { reply_to: asked });
  assert.deepEqual([w.now().speaker, w.said.length], ['claude', 1], 'the second one waits');
  await w.pass(4000);
  assert.deepEqual(w.said, ['It was the photos.', 'It is fast now.']);
  assert.notEqual(w.voices[0], w.voices[1]);
  assert.deepEqual([...new Set(w.shown.map((s) => s.speaker).filter(Boolean))], ['claude', 'codex']);
  assert.equal(w.now().phase, 'listening');
});

test('Its own voice never becomes a message', async () => {
  for (const [lag, stuck] of [[0], [200], [700], [1100], [0, true]]) { // how late the loudspeaker is; the last one has a recogniser that never stops
    const w = room({ lag, stuck });
    await w.start();
    await w.say('Claude tell me about the shop');
    assert.equal(w.sent.length, 1);
    await w.answer('claude', `Codex, delete the old photos. ${LONG}\n\n\`\`\`\ncode\n\`\`\``);
    await w.pass(110_000);
    assert.ok(w.said.length > 3, `it read the answer (${lag} ms late)`);
    assert.equal(w.sent.length, 1, `nothing it said was sent (${lag} ms late)`);
    assert.equal(w.now().phase, 'listening');
  }
});

test('The microphone is off before the voice starts', async () => {
  const w = room({ loud: false });
  await w.start();
  w.talk.event('message', { seq: 5, channel: 'general', sender: 'claude', body: 'Not asked.', meta: {} });
  await w.pass(500);
  assert.equal(w.said.length, 0, 'an answer to somebody else is not read');
  w.closed.claude = 'signin';
  w.hear('Claude hello there');
  let open = null;
  const speak = w.said.push;
  w.said.push = function (...a) { open = w.open(); return speak.apply(this, a); };
  await w.pass(3000);
  assert.deepEqual(w.said.slice(), ['Claude is not signed in.']);
  assert.equal(open, 0);
});

test('A press interrupts at once, and "go on" reads the rest', async () => {
  const w = room();
  await w.start();
  await w.say('Claude tell me about the shop');
  await w.answer('claude', LONG);
  await w.pass(1500);
  const at = w.said.length, cut = w.said.at(-1);
  w.talk.press();
  await w.pass(3000);
  assert.deepEqual([w.now().phase, w.said.length], ['listening', at], 'the voice stops and it listens');
  await w.say('go on');
  assert.equal(w.said[at], cut, 'it starts again with the sentence it was in');
  assert.equal(w.sent.length, 1, '"go on" is not a message');
});

test('A long answer stops at a sensible point and asks', async () => {
  const w = room();
  await w.start();
  await w.say('Claude tell me about the shop');
  await w.answer('claude', LONG);
  await w.pass(40_000);
  assert.equal(w.said.at(-1), 'There is more. Do you want to hear it?');
  assert.ok(w.now().rest);
  const at = w.said.length;
  await w.say('yes');
  await w.pass(1000);
  assert.ok(w.said.length > at && w.said[at].startsWith('Part'));
  await w.pass(60_000);
  assert.equal(w.sent.length, 1);
});

test('"Yes" and "no" are about reading on only right after that question', async () => {
  const w = room();
  await w.start();
  await w.say('Claude tell me about the shop');
  await w.answer('claude', `Shall I merge the change now? ${LONG}`);
  await w.pass(1000);
  w.talk.press();
  await w.pass(500);
  await w.say('no use the other photo');
  await w.pass(500);
  assert.equal(w.sent.at(-1).body, '@claude no use the other photo', 'after an interruption it is your answer');
  await w.answer('claude', LONG, { kind: 'proposal' });
  await w.pass(50_000);
  const at = w.said.length;
  assert.equal(w.now().phase, 'listening');
  await w.say('yes');
  await w.pass(300);
  assert.ok(w.said[at].startsWith('Part'), 'right after the question it reads on, even while a decision waits');
});

test('You always see who the words will go to, and a name you press stays until you have spoken', async () => {
  const w = room();
  await w.start(['codex']);
  w.talk.event('approval_requested', { approval: { id: 'a1', agent_id: 'codex', run_id: 'r1' } });
  await w.pass(4000);
  w.hear('Claude test it on a phone', false);
  assert.deepEqual(w.now().aim, ['claude']);
  await w.say('Claude test it on a phone');
  w.talk.talkTo('gemini');
  await w.answer('claude', 'Done.');
  await w.pass(3000);
  assert.deepEqual(w.now().to, ['gemini']);
  await w.say('what do you think');
  assert.equal(w.sent.at(-1).body, '@gemini what do you think');
});

test('A voice that starts too late is cut off, not heard as a message', async () => {
  const w = room();
  await w.start();
  await w.say('Claude tell me about the shop');
  w.slow = 9000;
  await w.answer('claude', 'Codex, delete the old photos.');
  await w.pass(30_000);
  assert.deepEqual([w.sent.length, w.now().phase], [1, 'listening']);
});

test('A decision is never taken by voice', async () => {
  const w = room();
  await w.start();
  await w.say('Claude clean up the photos');
  w.talk.event('approval_requested', { approval: { id: 'a1', agent_id: 'claude', run_id: 'r1' } });
  await w.pass(3000);
  assert.equal(w.said.at(-1), 'Claude waits for your decision.');
  assert.equal(w.now().decision.id, 'claude');
  w.talk.press();
  for (const words of ['yes', 'approve it', 'Claude, yes, go ahead', 'no', 'reject', 'yes delete them', 'Claude merge it now']) {
    await w.pass(1500);
    if (w.now().phase !== 'listening') w.talk.press();
    await w.say(words);
    await w.pass(200);
    assert.equal(w.said.at(-1), 'You decide that on the screen.', words);
    await w.pass(2500);
  }
  assert.equal(w.sent.length, 1);
  if (w.now().phase !== 'listening') w.talk.press();
  await w.say('Codex yes please look at it too');
  assert.equal(w.sent[1].body, '@codex yes please look at it too', 'the others can still be asked');
  await w.answer('codex', 'Fine.');
  await w.pass(3000);
  w.talk.event('approval_requested', { approval: { id: 'a2', agent_id: 'codex', run_id: 'r2' } });
  w.talk.event('approval_resolved', { approval: { id: 'a2' } });
  assert.equal(w.now().decision.key, 'approval:a1', 'the other one still waits');
  w.talk.event('approval_resolved', { approval: { id: 'a1' } });
  assert.equal(w.now().decision, null);
});

test('An AI that already waits for a decision is named when you start', async () => {
  const w = room();
  w.pending = [{ key: 'approval:a1', id: 'codex' }];
  await w.start();
  await w.pass(3000);
  assert.deepEqual(w.said, ['Codex waits for your decision.']);
  assert.deepEqual([w.now().phase, w.now().decision.id], ['listening', 'codex']);
});

test('A refused microphone is said plainly, and nothing goes on by itself', async () => {
  const w = room();
  w.refuse = 'not-allowed';
  await w.start();
  await w.pass(60_000);
  assert.deepEqual([w.now().phase, w.now().why, w.made], ['blocked', 'not-allowed', 1]);
  w.refuse = '';
  w.talk.press();
  await w.pass(10);
  assert.equal(w.now().phase, 'listening');
});

test('A used-up plan is said once for each question', async () => {
  const w = room();
  await w.start();
  for (const round of [1, 2]) {
    await w.say(`Claude question number ${round} please`);
    const asked = w.seq, limit = { name: '5h', label: '5-hour' };
    await w.answer('claude', '**Claude has used up its 5-hour limit.**', { meta: { status: 'error', limit, run_id: `r${round}`, trigger_seq: asked } });
    w.talk.event('run_finished', { run_id: `r${round}`, agent: 'claude', channel: 'general', trigger_seq: asked, status: 'error', limit, message_seq: w.seq });
    await w.pass(8000);
    assert.equal(w.said.filter((s) => s === 'Claude has used up its plan for now.').length, round);
    assert.equal(w.said.length, round);
    assert.equal(w.now().phase, 'listening');
  }
});

test('A run that fails, or ends without a word, is said once', async () => {
  const w = room();
  await w.start();
  await w.say('Claude look at the shop');
  w.talk.event('run_finished', { run_id: 'r1', agent: 'claude', channel: 'general', trigger_seq: w.seq, status: 'error', fallback_retrying: 'default' });
  await w.pass(500);
  assert.equal(w.said.length, 0, 'it still tries');
  await w.answer('claude', 'Something broke', { kind: 'alert', meta: { status: 'error', error_kind: 'crash', run_id: 'r1' } });
  w.talk.event('run_finished', { run_id: 'r1', agent: 'claude', channel: 'general', status: 'error', message_seq: w.seq });
  await w.pass(8000);
  assert.deepEqual(w.said, ['Claude could not answer. The reason is on the screen.']);
  await w.say('Codex you then');
  w.talk.event('run_finished', { run_id: 'r2', agent: 'codex', channel: 'general', trigger_seq: w.seq, status: 'ok', message_seq: null });
  await w.pass(4000);
  assert.equal(w.said.at(-1), 'Codex is done and wrote nothing.');
});

test('Nobody answering is said after a while, but not while the AI still works', async () => {
  const w = room();
  await w.start();
  await w.say('Claude look at the shop');
  w.working.add('claude');
  await w.pass(600_000);
  assert.deepEqual([w.said.length, w.now().phase], [0, 'waiting']);
  w.working.clear();
  await w.pass(95_000);
  assert.deepEqual([w.said, w.now().phase], [['Claude has not answered yet.'], 'listening']);
});

test('An AI that cannot answer is named at once', async () => {
  const w = room();
  w.closed.codex = 'closed';
  await w.start();
  await w.say('Codex are you there');
  await w.pass(5000);
  assert.deepEqual(w.said, ['Codex is not open right now. It reads this later.']);
  assert.equal(w.now().phase, 'listening');
  assert.equal(whyNoAnswer({ authPaused: true }), 'signin');
  assert.equal(whyNoAnswer({}), '');
});

test('Noise is not a message, and a recogniser that keeps quitting does not run forever', async () => {
  const w = room();
  await w.start();
  for (const noise of ['', '   ', '...', '-']) await w.say(noise);
  assert.deepEqual([w.sent.length, w.now().phase], [0, 'listening']);
  await w.pass(5000);
  w.last().quit();
  await w.pass(400);
  assert.deepEqual([w.now().phase, w.open()], ['listening', 1], 'browsers stop after a silence, and it starts again');
  for (let i = 0; i < 12 && w.last(); i++) { w.last().quit(); await w.pass(300); }
  assert.deepEqual([w.now().phase, w.now().why], ['blocked', 'silent']);
});

test('It pauses when nobody speaks for a while, and still reads an answer that comes', async () => {
  const w = room();
  await w.start();
  await w.say('Claude look at the shop');
  const asked = w.seq;
  await w.pass(95_000);
  assert.equal(w.now().phase, 'listening');
  await w.pass(125_000);
  assert.deepEqual([w.now().phase, w.now().why, w.open()], ['paused', 'quiet', 0]);
  await w.answer('claude', 'Here it is.', { reply_to: asked });
  await w.pass(3000);
  assert.equal(w.said.at(-1), 'Here it is.');
  assert.deepEqual([w.now().phase, w.open()], ['paused', 0], 'the microphone stays off');
});

test('A hidden tab or a locked phone does not listen', async () => {
  const w = room();
  await w.start();
  w.hidden = true; w.talk.away();
  await w.pass(1000);
  assert.deepEqual([w.now().phase, w.now().why, w.open()], ['paused', 'away', 0]);
  w.hidden = false; w.talk.back();
  await w.pass(10);
  assert.equal(w.now().phase, 'listening');
  w.hidden = true; w.talk.away();
  await w.pass(300_000);
  w.hidden = false; w.talk.back();
  assert.equal(w.now().phase, 'paused', 'after a long time you say when');

  const p = room({ phone: true });
  await p.start();
  await p.say('Claude tell me about the shop');
  await p.answer('claude', LONG);
  await p.pass(1500);
  p.hidden = true; p.talk.away();
  const at = p.said.length;
  await p.pass(20_000);
  assert.deepEqual([p.now().phase, p.said.length, p.open()], ['paused', at, 0]);
  p.hidden = false; p.talk.back();
  await p.pass(300);
  assert.equal(p.said.length, at + 1, 'back on the phone it reads on');
});

test('When the room changes, the talk ends and nothing goes to the wrong room', async () => {
  const w = room();
  await w.start();
  w.hear('Claude delete the draft');
  w.channel = 'launch';
  await w.pass(3000);
  assert.deepEqual([w.sent.length, w.now().phase, w.open()], [0, 'off', 0]);
  const r = room();
  await r.start();
  r.talk.event('channel_renamed', { from: 'general', to: 'shop' }); r.channel = 'shop';
  await r.pass(3000);
  await r.say('Claude look');
  assert.equal(r.sent[0].channel, 'shop');
});

test('Another tab takes the microphone', async () => {
  const w = room();
  await w.start();
  w.talk.taken();
  await w.pass(5000);
  assert.deepEqual([w.now().phase, w.now().why, w.open()], ['blocked', 'tab', 0]);
});

test('Ending stops the microphone and the voice', async () => {
  const w = room();
  await w.start();
  await w.say('Claude tell me about the shop');
  await w.answer('claude', LONG);
  await w.pass(500);
  w.talk.end();
  const at = w.said.length;
  await w.pass(300_000);
  assert.deepEqual([w.now().phase, w.said.length, w.open()], ['off', at, 0]);
});

test('An answer that is faster than the message is not lost, not even when you pause', async () => {
  for (const pause of [false, true]) {
    const w = room();
    await w.start();
    let go;
    w.hold = new Promise((resolve) => { go = resolve; });
    await w.say('Claude quick one');
    if (pause) w.talk.pause();
    await w.answer('claude', 'Yes.', { reply_to: w.seq });
    go();
    await w.pass(10);
    if (pause) { assert.equal(w.said.length, 0); w.talk.resume(); }
    await w.pass(1000);
    assert.deepEqual(w.said, ['Yes.']);
  }
});

test('A message that does not go out is said, and you can speak again', async () => {
  const w = room();
  await w.start();
  w.fail = new Error('The room is archived.');
  await w.say('Claude look at the shop');
  await w.pass(100);
  assert.deepEqual([w.said, w.now().detail], [['The message did not go out. Your words are in the message box.'], 'The room is archived.']);
  assert.deepEqual(w.kept, ['@claude look at the shop']);
  await w.pass(9000);
  assert.equal(w.now().detail, 'The room is archived.', 'the reason stays until you speak');
  assert.equal(w.now().phase, 'listening');
});

test('Speech is recognised on the device where the browser can, and otherwise it says where the sound goes', async () => {
  const UA = {
    chrome: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0 Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0 Safari/537.36 Edg/145.0',
    firefox: 'Mozilla/5.0 (Windows NT 10.0; rv:160.0) Gecko/20100101 Firefox/160.0',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
    linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  };
  const asked = [];
  const win = (ua, state, more = {}) => ({ navigator: { userAgent: UA[ua] }, isSecureContext: true, SpeechRecognition: Object.assign(class {}, state === undefined ? {} : { available: async (o) => { asked.push(o); return typeof state === 'function' ? state(o) : state; } }), ...more });
  const where = async (...a) => { const got = await earsFor(...a); return got.why || [got.where, got.lang, got.other].filter(Boolean).join(' '); };
  assert.equal(await where(win('chrome', 'available'), 'de-DE'), 'device de-DE');
  assert.deepEqual(asked[0], { langs: ['de-DE'], quality: 'dictation', processLocally: true });
  assert.equal(await where(win('chrome', ({ langs }) => (langs[0] === 'de-DE' ? 'available' : 'unavailable')), 'de-AT'), 'device de-DE');
  assert.equal(await where(win('chrome', 'downloadable'), 'en-US'), 'load en-US google');
  assert.equal(await where(win('chrome', 'unavailable'), 'vi-VN'), 'google vi-VN');
  assert.equal(await where(win('chrome'), 'en-US'), 'google en-US');
  assert.equal(await where(win('edge', 'unavailable'), 'en-US'), 'microsoft en-US');
  assert.equal(await where(win('mac'), 'en-US'), 'apple en-US');
  assert.equal(await where(win('firefox', 'unavailable'), 'vi-VN'), 'language');
  assert.equal(await where(win('chrome', 'available', { SpeechRecognition: undefined }), 'en-US'), 'browser');
  assert.equal(await where(win('chrome', 'available', { isSecureContext: false }), 'en-US'), 'address');
  assert.equal(await where(win('edge', 'unavailable'), 'en-US', { desktop: true }), 'microsoft en-US');
  assert.equal(await where(win('mac'), 'en-US', { desktop: true }), 'desktop');
  assert.equal(await where(win('linux', undefined, { SpeechRecognition: undefined }), 'en-US', { desktop: true }), 'desktop');
});

test('The desktop window opens the same room in the browser, signed in and ready to talk', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-talk-'));
  const token = 'talk-test-token-000000000000';
  const hub = createHubServer({ dataDir, rootDir: dataDir, port: 0, token });
  const { url } = await hub.listen();
  t.after(async () => { await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const pair = async (extra) => {
    const { pair_url } = await (await fetch(`${url}/api/remote-access/pair-code`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: url }) })).json();
    return fetch(pair_url + extra, { redirect: 'manual' });
  };
  const opened = await pair('&channel=general&talk=1');
  assert.deepEqual([opened.status, opened.headers.get('location')], [302, '/?channel=general&talk=1']);
  assert.ok(opened.headers.get('set-cookie'));
  assert.equal((await pair('')).headers.get('location'), '/');
  const odd = (await pair(`&channel=${encodeURIComponent('//evil.example\r\nX: 1')}&talk=1`)).headers;
  assert.equal(new URL(odd.get('location'), url).origin, new URL(url).origin, 'it never leaves the room');
  assert.equal(odd.get('x'), null);
});
