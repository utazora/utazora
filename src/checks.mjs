// "Have it checked": one AI looks at what another one changed, edits nothing and says whether it is right.
// The verdict stays on the checked reply. It holds for the files as they were, so a later edit ends it.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveGitRoot, statusError } from './git.mjs';

/** Checked by itself, a change is looked at twice at most. After that the person decides, so two AIs never argue on your bill. */
export const MAX_ROUNDS = 2;
const KEEP = 200;
const NAMED_FILES = 12;
const MAX_HASHED = 5 * 1024 * 1024;
const STORE = 'checks_v1';
const BY_ITSELF = 'Started by itself';

const VERDICT = /^(?:VERDICT|RESULT)?[\s:]*(READY|CHANGES NEEDED|NOT READY)\b/;
const named = (files) => files.slice(0, NAMED_FILES).map((f) => `\`${f}\``).join(', ') + (files.length > NAMED_FILES ? ` and ${files.length - NAMED_FILES} more` : '');
const bare = (line) => line.replace(/^(?:@[\w.-]+[,:]?\s+)+/, '').replace(/^[^\p{L}]+/u, '');

/** 'ready', 'changes', or '' when the answer does not say. Small letters count in the first line only. */
export function verdictOf(text) {
  const lines = String(text || '').split('\n').map(bare).filter(Boolean);
  const m = lines.length && (VERDICT.exec(lines[0].toUpperCase()) || lines.map((l) => VERDICT.exec(l)).find(Boolean));
  return m ? (m[1] === 'READY' ? 'ready' : 'changes') : '';
}

const changedFiles = (m) => (Array.isArray(m?.meta?.diff_file_list) ? m.meta.diff_file_list : []).map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean);

/** One value for the content of these files. A missing file counts as such. */
export async function printOf(root, files) {
  const hash = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    const full = path.resolve(root, f);
    const st = await fs.stat(full).catch(() => null);
    hash.update(`\n${f}\n`);
    if (!st?.isFile()) hash.update('gone');
    else hash.update(st.size > MAX_HASHED ? `${st.size} ${st.mtimeMs}` : await fs.readFile(full).catch(() => 'closed'));
  }
  return hash.digest('hex');
}

/**
 * `room`: post(message), changed(message), callable(raw) => a handle that can be called or '', checkerOf(channel) => handle or '',
 * folderOf(message) => where its files are, changesOf(message) => what its run changed (or a promise of it), elsewhere(agent, folder) => whether
 * that AI works in another folder.
 */
export function createChecks({ db, human, room, env }) {
  const meta = db.db.prepare('SELECT value FROM hub_meta WHERE key = ?');
  const put = db.db.prepare('INSERT INTO hub_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  let saved = {};
  try { saved = JSON.parse(meta.get(STORE)?.value || '{}'); } catch { /* starts empty */ }
  const asks = new Map(saved.asks || []); // the number of the question => { of, by, round, seal }
  const seals = new Map(saved.seals || []); // the number of the checked reply => { root, files, print }: the files as they were when the check began
  let closed = false;
  let work = Promise.resolve();

  function save() {
    for (const map of [asks, seals]) while (map.size > KEEP) map.delete(map.keys().next().value);
    put.run(STORE, JSON.stringify({ asks: [...asks], seals: [...seals] }));
  }
  /** One after another: a verdict and an edit that arrive together must not overtake each other. */
  const later = (job) => { work = work.then(() => (closed ? null : job())).catch(() => {}); return work; };

  function patch(seq, value) {
    const updated = db.patchMessageMeta(seq, value);
    if (updated) room.changed(updated);
    return updated;
  }

  const isAi = (m) => Boolean(m && !m.deleted_at && !m.meta?.outside && ![human, 'system'].includes(m.sender));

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
    const m = db.getMessage(Number(seq));
    if (!isAi(m) || m.meta?.blind_sealed) throw statusError(404, 'There is nothing to check in this message.');
    const by = room.callable(checker);
    if (!by) throw statusError(400, 'Choose an AI in this room.');
    if (by === m.sender) throw statusError(400, 'Choose another AI to check the work.');
    const seal = await sealFor(m);
    const files = seal?.files || changedFiles(m), folder = room.folderOf(m);
    const { message } = room.post({
      channel: m.channel, sender: human, to: [by], reply_to: m.reply_to ?? m.seq, kind: 'chat',
      subject: byItself ? BY_ITSELF : '',
      body: [
        // Without the @, so that the one who wrote it is not called as well.
        `@${by} Please check what ${m.sender} ${files.length ? 'changed' : 'says'} in #${m.seq}.`,
        files.length ? `${files.length > 1 ? 'The files are' : 'The file is'} ${named(files)}${folder && room.elsewhere(by, folder) ? ` in ${folder}` : ''}.` : '',
        files.length ? 'Read the changes and run the tests that cover them, but edit nothing.' : 'Look it up where you can, but edit nothing.',
        'Start your answer with READY or CHANGES NEEDED. Then name only what is wrong or risky, with file and line.',
      ].filter(Boolean).join(' '),
      meta: { actor: 'human', human: true, checks: m.seq, ...(byItself ? { by_itself: true } : {}) }, wake: true, client: 'web',
    });
    for (const [n, a] of asks) if (a.of === m.seq) asks.delete(n);
    asks.set(message.seq, { of: m.seq, by, round, seal });
    seals.delete(m.seq);
    save();
    patch(m.seq, { check: { by, state: 'asked', ask: message.seq, round } });
    return message;
  }

  /** Sends the findings back to the AI that wrote the change. */
  function fix(seq, { byItself = false } = {}) {
    const answer = db.getMessage(Number(seq));
    const verdict = answer?.meta?.verdict;
    const m = verdict?.state === 'changes' ? db.getMessage(verdict.of) : null;
    if (!isAi(answer) || !isAi(m)) throw statusError(404, 'There is nothing to fix in this message.');
    if (!room.callable(m.sender)) throw statusError(400, 'Choose an AI in this room.');
    const { message } = room.post({
      channel: m.channel, sender: human, to: [m.sender], reply_to: m.reply_to ?? m.seq, kind: 'chat', subject: byItself ? BY_ITSELF : '',
      body: `@${m.sender} Please fix what ${answer.sender} found in #${answer.seq}, then say what you changed. If a point is wrong, say why instead.`,
      meta: { actor: 'human', human: true, fixes: { seq: answer.seq, round: verdict.round }, ...(byItself ? { by_itself: true } : {}) }, wake: true, client: 'web',
    });
    patch(answer.seq, { verdict: { ...verdict, fix: message.seq } });
    return message;
  }

  /** The question this message answers, if any. An AI in its own app answers in the thread, without a run. */
  function askOf(m) {
    if (m.meta?.managed) return asks.has(m.meta.trigger_seq) ? m.meta.trigger_seq : 0;
    if (!verdictOf(m.body)) return 0;
    for (const [n, a] of [...asks].reverse()) {
      const q = a.by === m.sender ? db.getMessage(n) : null;
      if (q && q.channel === m.channel && m.seq > n && [n, a.of, q.reply_to].includes(m.reply_to)) return n;
    }
    return 0;
  }

  async function settle(m, askSeq) {
    const { of, by, round, seal } = asks.get(askSeq);
    if (m.meta?.limit) return; // It answers by itself once its plan allows it again.
    const checked = db.getMessage(of);
    asks.delete(askSeq);
    if (checked?.meta?.check?.ask !== askSeq) return save();
    const failed = ['error', 'interrupted'].includes(m.meta?.status);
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
    // An answer that calls the author has already sent it back.
    if (state === 'changes' && round < MAX_ROUNDS && room.checkerOf(m.channel) === by && !m.mentions?.includes(checked.sender)) fix(m.seq, { byItself: true });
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

  return {
    ask, fix,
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
      const checker = from?.checks || m.meta.status !== 'done' || m.meta.blind_round_id ? '' : room.checkerOf(m.channel);
      if (!checker || checker === m.sender || !room.callable(checker)) return;
      const round = (from?.fixes?.round || from?.verdict?.round || 0) + 1;
      if (round <= MAX_ROUNDS) later(() => ask(m.seq, { checker, byItself: true, round }));
    },
    /** For the room on screen: files also change without any AI. */
    refresh: (channel) => later(() => recheck([...seals.keys()].filter((seq) => db.getMessage(seq)?.channel === channel))),
    idle: () => work,
    async close() { closed = true; await work; },
  };
}
