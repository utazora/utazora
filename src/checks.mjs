// "Have it checked": one AI looks at what another one changed, edits nothing and says whether it is right.
// The verdict stays on the checked reply. It holds for the files as they were, so a later edit ends it.
import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveGitRoot, statusError } from './git.mjs';

/** Checked by itself, a change is looked at twice at most. After that the person decides, so two AIs never argue on your bill. */
export const MAX_ROUNDS = 2;
const KEEP = 200;
const NAMED_FILES = 12;
const MAX_HASHED = 5 * 1024 * 1024;
const STORE = 'checks_v1';
const BY_ITSELF = 'Automatic check';

const VERDICT = /^(?:VERDICT|RESULT)?[\s:]*(READY|CHANGES NEEDED|NOT READY)\b/;
const named = (files) => files.slice(0, NAMED_FILES).map((f) => `\`${f}\``).join(', ') + (files.length > NAMED_FILES ? ` and ${files.length - NAMED_FILES} more` : '');
const bare = (line) => line.replace(/^(?:@[\w.-]+[,:]?\s+)+/, '').replace(/^[^\p{L}]+/u, '');

/** 'ready', 'changes', or '' when the answer does not say. Small letters count in the first line only. */
export function verdictOf(text) {
  const lines = String(text || '').split('\n').map(bare).filter(Boolean);
  const m = lines.length && (VERDICT.exec(lines[0].toUpperCase()) || lines.map((l) => VERDICT.exec(l)).find(Boolean));
  return m ? (m[1] === 'READY' ? 'ready' : 'changes') : '';
}

/** When two AIs worked in one folder at once, Git cannot tell whose change it was. There a run has to show an edit of its own. */
const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const wrote = (m) => !m.meta?.diff_shared || Boolean(m.meta.timeline?.some((e) => e.file_edit || EDITS.has(e.name)));

const changedFiles = (m) => (Array.isArray(m?.meta?.diff_file_list) ? m.meta.diff_file_list : []).map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean);

/** Opened once, so size and content belong to the same file. Without waiting, or a named pipe would hold everything up. */
async function contentOf(file) {
  const open = await fs.open(file, constants.O_RDONLY | (constants.O_NONBLOCK || 0)).catch((err) => (err.code === 'ENOENT' ? 'gone' : 'closed'));
  if (typeof open === 'string') return open;
  try {
    const st = await open.stat();
    if (!st.isFile()) return 'gone';
    return st.size > MAX_HASHED ? `${st.size} ${st.mtimeMs}` : await open.readFile();
  } catch { return 'closed'; } finally { await open.close().catch(() => {}); }
}

/** One value for the content of these files. A missing file counts as such. */
export async function printOf(root, files) {
  const hash = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    hash.update(`\n${f}\n`);
    hash.update(await contentOf(path.resolve(root, f)));
  }
  return hash.digest('hex');
}

/**
 * `room`: post(message), changed(message), callable(raw) => a handle that can be called or '', checkerOf(channel) => handle or '',
 * another(channel, author) => a second AI of this room or '', owes(agent, seq) => whether that AI still has to answer that message,
 * folderOf(message) => where its files are, changesOf(message) => what its run changed (or a promise of it), elsewhere(agent, folder) => whether
 * that AI works in another folder.
 */
export function createChecks({ db, human, room, env }) {
  const meta = db.db.prepare('SELECT value FROM hub_meta WHERE key = ?');
  const put = db.db.prepare('INSERT INTO hub_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  let saved = {};
  try { saved = JSON.parse(meta.get(STORE)?.value || '{}'); } catch { /* starts empty */ }
  const asks = new Map(saved.asks || []); // the number of a question => { of, by, round, seal, auto, open }, or { of, by, fix, open } when the author was asked to fix it
  const seals = new Map(saved.seals || []); // the number of the checked reply => { root, files, print }: the files as they were when the check began
  let closed = false;
  let work = Promise.resolve();

  function save() {
    for (const map of [asks, seals]) while (map.size > KEEP) map.delete(map.keys().next().value);
    put.run(STORE, JSON.stringify({ asks: [...asks], seals: [...seals] }));
  }
  /** One after another: a verdict and an edit that arrive together must not overtake each other. */
  const later = (job) => { work = work.then(() => (closed ? null : job())).catch(() => {}); return work; };
  /** The same, for a caller who waits for the result. */
  const inTurn = (job) => { const done = work.then(job); work = done.catch(() => {}); return done; };

  function patch(seq, value) {
    const updated = db.patchMessageMeta(seq, value);
    if (updated) room.changed(updated);
    return updated;
  }

  const isAi = (m) => Boolean(m && !m.deleted_at && !m.meta?.outside && ![human, 'system'].includes(m.sender));

  const isOwn = (m) => Boolean(m && m.sender === human && m.meta?.actor === 'human' && !m.meta.source);
  /** Whether the person set this reply off, directly or through a check. Only then may more start by itself: what an invited teammate or another AI asked for
   * would get the person's rights that way, and two AIs that call each other would never stop. */
  function isMine(m) {
    const from = db.getMessage(m?.meta?.trigger_seq);
    return isOwn(from) || Boolean(from?.meta?.verdict && from.meta.verdict.of < m.seq && isMine(db.getMessage(from.meta.verdict.of)));
  }

  /** Nobody works on this question any more. The entry stays, because a second try answers the same question. */
  function giveUp(n, a) {
    a.open = false;
    const check = db.getMessage(a.of)?.meta?.check, verdict = a.fix ? db.getMessage(a.fix)?.meta?.verdict : null;
    if (verdict?.fix === n) patch(a.fix, { verdict: { ...verdict, fix: 0 } });
    if (check?.fix === n) patch(a.of, { check: { ...check, fix: 0 } });
    else if (check?.ask === n && check.state === 'asked') patch(a.of, { check: { ...check, state: 'failed' } });
  }
  /** Finds the questions that were stopped, taken off the queue, lost in a restart or never delivered. */
  function sweep() {
    const lost = [...asks].filter(([n, a]) => a.open && !room.owes(a.by, n));
    for (const [n, a] of lost) giveUp(n, a);
    if (lost.length) save();
  }
  function send(message, a) {
    const { message: sent, delivery } = room.post({ ...message, sender: human, to: [a.by], kind: 'chat', delivery_mode: 'queue', wake: true, client: 'web' });
    asks.set(sent.seq, { ...a, open: true });
    return { sent, missed: () => { if (delivery?.undelivered?.some((u) => u.agent === a.by) || !room.owes(a.by, sent.seq)) { giveUp(sent.seq, asks.get(sent.seq)); save(); } } };
  }

  async function filesOf(m) {
    const all = (await room.changesOf(m))?.files?.map((f) => f.path);
    return all?.length ? all : changedFiles(m);
  }
  async function sealFor(m) {
    const files = await filesOf(m);
    const folder = room.folderOf(m);
    const { root } = files.length && folder ? await resolveGitRoot(folder, { env }).catch(() => ({})) : {};
    return root ? { root, files, print: await printOf(root, files) } : null;
  }

  async function ask(seq, { checker, byItself = false, round = 1 }) {
    const find = () => {
      const found = db.getMessage(Number(seq));
      if (!isAi(found) || found.meta?.blind_sealed || !db.getChannel(found.channel)) throw statusError(404, 'There is nothing to check in this message.');
      return found;
    };
    let m = find();
    const by = room.callable(checker);
    if (!by) throw statusError(400, 'Choose an AI in this room.');
    if (by === m.sender) throw statusError(400, 'Choose another AI to check the work.');
    const { check } = m.meta || {};
    if (check?.state === 'asked' && check.by === by && asks.get(check.ask)?.open) return db.getMessage(check.ask); // pressed twice
    const seal = await sealFor(m);
    m = find(); // Reading the files took a moment.
    if (byItself && !room.checkerOf(m.channel)) return null;
    const files = seal?.files || changedFiles(m), folder = room.folderOf(m);
    for (const [n, a] of asks) if (a.of === m.seq) asks.delete(n);
    const { sent, missed } = send({
      channel: m.channel, reply_to: m.reply_to ?? m.seq, subject: byItself ? BY_ITSELF : '',
      body: [
        // Without the @, so that the one who wrote it is not called as well.
        `@${by} Please check what ${m.sender} ${files.length ? 'changed' : 'says'} in #${m.seq}.`,
        files.length ? `${files.length > 1 ? 'The files are' : 'The file is'} ${named(files)}${folder && room.elsewhere(by, folder) ? ` in ${folder}` : ''}.` : '',
        files.length ? 'Read the changes and run the tests that cover them, but edit nothing.' : 'Look it up where you can, but edit nothing.',
        'Start your answer with READY or CHANGES NEEDED. Then name only what is wrong or risky, with file and line.',
      ].filter(Boolean).join(' '),
      meta: { actor: 'human', human: true, checks: m.seq, ...(byItself ? { by_itself: true } : {}) },
    }, { of: m.seq, by, round, seal, auto: byItself });
    seals.delete(m.seq);
    save();
    patch(m.seq, { check: { by, state: 'asked', ask: sent.seq, round } });
    missed();
    return sent;
  }

  /** Sends the findings back to the AI that wrote the change. */
  function fix(seq, { byItself = false } = {}) {
    const answer = db.getMessage(Number(seq));
    const verdict = answer?.meta?.verdict;
    const m = verdict?.state === 'changes' ? db.getMessage(verdict.of) : null;
    if (!isAi(answer) || !isAi(m)) throw statusError(404, 'There is nothing to fix in this message.');
    if (verdict.fix && asks.get(verdict.fix)?.open) return db.getMessage(verdict.fix); // pressed twice
    if (!room.callable(m.sender)) throw statusError(400, 'Choose an AI in this room.');
    const { sent, missed } = send({
      channel: m.channel, reply_to: m.reply_to ?? m.seq, subject: byItself ? BY_ITSELF : '',
      body: `@${m.sender} Please fix what ${answer.sender} found in #${answer.seq}, then say what you changed. If a point is wrong, say why instead.`,
      meta: { actor: 'human', human: true, fixes: { seq: answer.seq, round: verdict.round }, ...(byItself ? { by_itself: true } : {}) },
    }, { of: m.seq, by: m.sender, fix: answer.seq });
    waitForFix(answer, sent.seq);
    missed();
    return sent;
  }

  /** The author works on what `answer` found, asked by message `n`. */
  function waitForFix(answer, n) {
    const { verdict } = db.getMessage(answer.seq).meta, check = db.getMessage(verdict.of)?.meta?.check;
    for (const [other, a] of asks) if (a.fix === answer.seq && other !== n) asks.delete(other);
    save();
    patch(answer.seq, { verdict: { ...verdict, fix: n } });
    if (check?.answer === answer.seq) patch(verdict.of, { check: { ...check, fix: n } });
  }

  /** The question this message answers, if any. An AI in its own app answers in the thread, without a run. */
  function askOf(m) {
    if (m.meta?.managed) return asks.has(m.meta.trigger_seq) ? m.meta.trigger_seq : 0;
    const says = verdictOf(m.body);
    for (const [n, a] of [...asks].reverse()) {
      const q = a.by === m.sender && (says || a.fix) ? db.getMessage(n) : null;
      if (q && q.channel === m.channel && m.seq > n && [n, a.of, q.reply_to].includes(m.reply_to)) return n;
    }
    return 0;
  }

  /** The author has answered: what was found is fixed, or was no mistake. */
  async function settleFix(m, { of, fix: answerSeq }) {
    const fixed = Boolean((await filesOf(m)).length) && wrote(m);
    const check = db.getMessage(of)?.meta?.check;
    if (check?.answer === answerSeq) patch(of, { check: { ...check, reply: m.seq, fixed } });
  }

  async function settle(m, askSeq) {
    const asked = asks.get(askSeq);
    if (!asked || m.meta?.limit) return; // It answers by itself once its plan allows it again.
    const { of, by, round, seal, auto } = asked;
    const checked = db.getMessage(of);
    const failed = ['error', 'interrupted'].includes(m.meta?.status);
    asks.delete(askSeq);
    if (failed) asks.set(askSeq, { ...asked, open: false }); // Its second try answers the same question.
    if (asked.fix) {
      if (failed) giveUp(askSeq, asks.get(askSeq));
      save();
      return failed ? null : settleFix(m, asked);
    }
    if (checked?.meta?.check?.ask !== askSeq) return save();
    let state = failed ? 'failed' : verdictOf(m.body) || 'answered';
    // Whoever edits while checking has made a change that nobody checked. What running the tests leaves behind is no edit.
    const did = await room.changesOf(m);
    if (state === 'ready' && !did?.shared && did?.files?.some((f) => !f.untracked || seal?.files.includes(f.path))) state = 'edited';
    if (state === 'ready' || state === 'changes') patch(m.seq, { verdict: { of, state, round, author: checked.sender } });
    // A file that changed while it was read is not what was checked.
    const stale = state === 'ready' && seal && (await printOf(seal.root, seal.files)) !== seal.print;
    if (state === 'ready' && seal && !stale) seals.set(of, seal);
    save();
    patch(of, { check: { by, state, ask: askSeq, answer: m.seq, round, at: new Date().toISOString(), ...(stale ? { stale } : {}) } });
    if (state !== 'changes') return;
    if (m.mentions?.includes(checked.sender)) { // An answer that calls the author has already sent it back.
      if (!room.owes(checked.sender, m.seq)) return;
      asks.set(m.seq, { of, by: checked.sender, fix: m.seq, open: true });
      return waitForFix(m, m.seq);
    }
    const always = room.checkerOf(m.channel);
    if (round < MAX_ROUNDS && always && (auto || always === by) && isMine(checked)) fix(m.seq, { byItself: true });
  }

  /** Ends the verdicts whose files are no longer the same. */
  async function recheck(seqs = [...seals.keys()]) {
    for (const seq of seqs) {
      const s = seals.get(seq);
      if (!s || (await printOf(s.root, s.files)) === s.print) continue;
      seals.delete(seq);
      save();
      const check = db.getMessage(seq)?.meta?.check;
      if (check?.state === 'ready') patch(seq, { check: { ...check, stale: true } });
    }
  }

  later(sweep); // What the last start of the app left open.
  return {
    ask: (seq, how) => inTurn(() => ask(seq, how)),
    fix: (seq) => inTurn(() => fix(seq)),
    /** Called for every new message, once it is in the room. */
    onMessage(m) {
      if (closed || !isAi(m)) return;
      const n = askOf(m);
      if (n) later(() => settle(m, n));
      if (changedFiles(m).length) this.onChanges(m);
    },
    /** Called once it is known which files a reply changed. */
    onChanges(m) {
      if (closed || !isAi(m) || !m.meta?.managed) return;
      if (seals.size) later(() => recheck());
      const from = db.getMessage(m.meta.trigger_seq)?.meta;
      let checker = from?.checks || from?.own_checker || m.meta.status !== 'done' || m.meta.blind_round_id || !wrote(m) || !isMine(m) ? '' : room.checkerOf(m.channel);
      if (checker === m.sender) checker = room.another(m.channel, m.sender); // Nobody checks their own work.
      if (!checker || !room.callable(checker)) return;
      const round = (from?.fixes?.round || from?.verdict?.round || 0) + 1;
      if (round <= MAX_ROUNDS) later(() => ask(m.seq, { checker, byItself: true, round }));
    },
    /** A run has ended or a queue has changed. `message_seq` is what the AI posted itself when it had nothing to add at the end. */
    onRuns({ trigger_seq: n, message_seq: at } = {}) {
      if (closed || ![...asks.values()].some((a) => a.open)) return;
      later(() => {
        const m = at && asks.get(n)?.open ? db.getMessage(at) : null;
        return m && !m.meta?.managed ? settle(m, n) : sweep();
      });
    },
    /** For the room on screen: files also change without any AI. */
    refresh: (channel) => later(() => recheck([...seals.keys()].filter((seq) => db.getMessage(seq)?.channel === channel))),
    idle: () => work,
    async close() { closed = true; await work; },
  };
}
