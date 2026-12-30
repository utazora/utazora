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
const MAX_IN_FOLDER = 500;
const STORE = 'checks_v1';
const TWICE_MS = 5000;

const VERDICT = /^(?:VERDICT|RESULT)?[\s:]*(READY|CHANGES NEEDED|NOT READY)\b(?! TO (?:BEGIN|CHECK|HELP|LOOK|READ|REVIEW|RUN|START|TEST)\b)/;
const named = (files) => files.slice(0, NAMED_FILES).map((f) => `\`${f}\``).join(', ') + (files.length > NAMED_FILES ? ` and ${files.length - NAMED_FILES} more` : '');
const bare = (line) => line.replace(/^(?:@[\w.-]+[,:]?\s+)+/, '').replace(/^[^\p{L}]+/u, '');

/** 'ready', 'changes', or '' when the answer does not say. Small letters count in the first line only. */
export function verdictOf(text) {
  const lines = String(text || '').split('\n').map(bare).filter(Boolean);
  const m = lines.length && (VERDICT.exec(lines[0].toUpperCase()) || lines.map((l) => VERDICT.exec(l)).find(Boolean));
  return m ? (m[1] === 'READY' ? 'ready' : 'changes') : '';
}

const EDITS = /^(?:(?:multi_?|notebook_?)?edit|write|(?:write|create|edit)_file|replace|str_replace\w*|(?:apply_)?patch|file_change)$/i;
const LOOKS = /^(?:mcp__agent[-_]hub__|hub_|read|grep|glob|ls$|list|search|find|web|fetch|todo|task[_A-Z]|think|plan|view|toolsearch)/i;
/** Whether the run itself edited a file with a tool for that. */
const edited = (steps, diff) => (diff?.source && diff.source !== 'git') || steps.some((e) => e.file_edit || EDITS.test(e.name));
/** Whether the run ran anything that can change a file. Without that, what changed meanwhile was changed by you. */
const couldWrite = (steps) => steps.some((e) => e.type === 'tool' && !LOOKS.test(e.name));

const changedFiles = (m) => (Array.isArray(m?.meta?.diff_file_list) ? m.meta.diff_file_list : []).map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean);

/** A folder that Git names as one entry, like another project inside this one. */
async function folderOf(dir) {
  const hash = crypto.createHash('sha256');
  let left = MAX_IN_FOLDER;
  const walk = async (at) => {
    for (const e of (await fs.readdir(at, { withFileTypes: true }).catch(() => [])).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (['.git', 'node_modules'].includes(e.name) || left-- <= 0) continue;
      hash.update(`\n${e.name}\n`);
      if (e.isDirectory()) await walk(path.join(at, e.name));
      else if (e.isFile()) hash.update(await contentOf(path.join(at, e.name)));
    }
  };
  await walk(dir);
  return hash.digest('hex');
}

/** Opened once, so size and content belong to the same file. Without waiting, or a named pipe would hold everything up. */
async function contentOf(file) {
  if (/[\\/]$/.test(file)) return folderOf(file);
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
    hash.update(await contentOf(path.resolve(root, f) + (f.endsWith('/') ? path.sep : '')));
  }
  return hash.digest('hex');
}

/**
 * `room`: post(message), changed(message), callable(raw) => a handle that can be called or '', checkerOf(channel) => handle or '',
 * another(channel, author) => a second AI of this room or '', owes(agent, seq) => whether that AI still has to answer that message, null when nobody can tell,
 * runs(agent) => whether the room runs that AI itself, stepsOf(message) => the tools its run used,
 * folderOf(message) => where its files are, changesOf(message) => what its run changed (or a promise of it), elsewhere(agent, folder) => whether
 * that AI works in another folder.
 */
export function createChecks({ db, human, room, env }) {
  const meta = db.db.prepare('SELECT value FROM hub_meta WHERE key = ?');
  const lastOf = db.db.prepare("SELECT seq FROM messages WHERE sender = ? AND seq > ? AND deleted_at IS NULL AND json_valid(meta_json) AND json_extract(meta_json, '$.trigger_seq') = ? AND json_extract(meta_json, '$.managed_notice') IS NULL ORDER BY seq DESC LIMIT 1");
  const saidIn = db.db.prepare("SELECT seq FROM messages WHERE sender = ? AND channel = ? AND seq > ? AND seq < ? AND reply_to IN (?, ?, ?) AND deleted_at IS NULL AND json_valid(meta_json) AND json_extract(meta_json, '$.managed') IS NULL ORDER BY seq DESC LIMIT 20");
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
  function giveUp(n, a, state = 'stopped') {
    a.open = false;
    const check = db.getMessage(a.of)?.meta?.check, verdict = a.fix ? db.getMessage(a.fix)?.meta?.verdict : null;
    if (verdict?.fix === n) patch(a.fix, { verdict: { ...verdict, fix: 0 } });
    if (check?.fix === n) patch(a.of, { check: { ...check, fix: 0 } });
    else if (check?.ask === n && check.state === 'asked') patch(a.of, { check: { ...check, state } });
  }
  /** Its second try has begun, or it waits for its plan again. */
  function takeUp(n, a) {
    a.open = true;
    const check = db.getMessage(a.of)?.meta?.check, verdict = a.fix ? db.getMessage(a.fix)?.meta?.verdict : null;
    if (verdict && !verdict.fix) patch(a.fix, { verdict: { ...verdict, fix: n } });
    if (a.fix && check?.answer === a.fix) patch(a.of, { check: { ...check, fix: n } });
    else if (check?.ask === n && ['failed', 'stopped'].includes(check.state)) patch(a.of, { check: { by: check.by, state: 'asked', ask: n, round: check.round } });
  }
  /** Finds the questions that were answered while nobody looked, stopped, taken off the queue, lost in a restart, never delivered, or taken up again. */
  async function sweep() {
    for (const [n, a] of [...asks]) {
      if (asks.get(n) !== a) continue; // settled or asked anew meanwhile
      const owes = room.owes(a.by, n);
      if (a.open && owes === false) {
        const m = db.getMessage(lastOf.get(a.by, n, n)?.seq);
        if (m && !m.meta?.limit) await settle(m, n);
        else giveUp(n, a);
      } else if (!a.open && owes) takeUp(n, a);
      else continue;
      save();
    }
  }
  /** A second press gets the question that is already on its way. An AI in its own app may never answer, so there you can ask again. */
  const onItsWay = (n, by) => Boolean(asks.get(n)?.open && (room.owes(by, n) || Date.now() - Date.parse(db.getMessage(n)?.created_at) < TWICE_MS));
  function send(message, a) {
    const { message: sent, delivery } = room.post({ ...message, sender: human, to: [a.by], kind: 'chat', delivery_mode: 'queue', wake: true, client: 'web' });
    asks.set(sent.seq, { ...a, open: true });
    return { sent, missed: () => { if (delivery?.undelivered?.some((u) => u.agent === a.by) || room.owes(a.by, sent.seq) === false) { giveUp(sent.seq, asks.get(sent.seq), 'failed'); save(); } } };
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
    if (check?.state === 'asked' && check.by === by && onItsWay(check.ask, by)) return db.getMessage(check.ask); // pressed twice
    const seal = await sealFor(m);
    m = find(); // Reading the files took a moment.
    if (byItself && !room.checkerOf(m.channel)) return null;
    const files = seal?.files || changedFiles(m), folder = room.folderOf(m);
    for (const [n, a] of asks) if (a.of === m.seq) asks.delete(n);
    const { sent, missed } = send({
      channel: m.channel, reply_to: m.reply_to ?? m.seq,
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
    if (verdict.fix && onItsWay(verdict.fix, m.sender)) return db.getMessage(verdict.fix); // pressed twice
    if (!room.callable(m.sender)) throw statusError(400, 'Choose an AI in this room.');
    const { sent, missed } = send({
      channel: m.channel, reply_to: m.reply_to ?? m.seq,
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

  /** The question this message answers, if any. What an AI of the room says while it still works is no answer yet, and an AI in its own app answers without a run. */
  function askOf(m) {
    if (m.meta?.managed) return asks.get(m.meta.trigger_seq)?.by === m.sender ? m.meta.trigger_seq : 0;
    if (room.runs(m.sender)) return 0;
    const says = verdictOf(m.body), here = [];
    for (const [n, a] of asks) {
      const q = a.by === m.sender && m.seq > n && (says || a.fix) ? db.getMessage(n) : null;
      if (q && q.channel === m.channel && [n, a.of, q.reply_to].includes(m.reply_to)) here.push({ n, a });
    }
    if (here.length < 2) return here[0]?.n || 0;
    // Asked about several changes in one thread, it has to say which one it means.
    const meant = here.filter(({ n, a }) => m.reply_to === n || new RegExp(`#(?:${n}|${a.fix || a.of})\\b`).test(m.body));
    return meant.length === 1 ? meant[0].n : 0;
  }

  /** An AI can give its verdict in the thread and end with something else. In capitals only: "Ready to go" is said quickly. */
  function verdictBefore(m, askSeq, of) {
    const seqs = saidIn.all(m.sender, m.channel, askSeq, m.seq, askSeq, of, db.getMessage(askSeq)?.reply_to ?? of);
    return seqs.map((r) => db.getMessage(r.seq)).find((said) => said && VERDICT.test(bare(said.body.trim())));
  }

  /** The author has answered: what was found is fixed, or was no mistake. */
  async function settleFix(m, askSeq, { of, fix: answerSeq }) {
    const fixed = Boolean((await filesOf(m)).length) && ownsChange(m);
    const check = db.getMessage(of)?.meta?.check, verdict = db.getMessage(answerSeq)?.meta?.verdict;
    if (verdict) patch(answerSeq, { verdict: { ...verdict, fix: askSeq, reply: m.seq } });
    if (check?.answer === answerSeq) patch(of, { check: { ...check, fix: askSeq, reply: m.seq, fixed } });
  }

  /** Whether what changed during this run is the work of this AI. When two worked in one folder at once, Git cannot tell, so there it has to show an edit of its own. */
  function ownsChange(m) {
    const steps = room.stepsOf(m);
    return !m.meta?.run_id || edited(steps, room.diffOf(m)) || (!m.meta.diff_shared && couldWrite(steps));
  }

  async function settle(last, askSeq) {
    const asked = asks.get(askSeq);
    if (!asked || last.sender !== asked.by || last.meta?.limit) return; // With a limit it answers by itself once its plan allows it again.
    const { of, by, round, seal, auto } = asked;
    const checked = db.getMessage(of);
    const failed = { error: 'failed', interrupted: 'stopped' }[last.meta?.status];
    asks.delete(askSeq);
    if (failed) asks.set(askSeq, { ...asked, open: false }); // Its second try answers the same question.
    if (asked.fix) {
      if (failed) giveUp(askSeq, asks.get(askSeq));
      save();
      return failed ? null : settleFix(last, askSeq, asked);
    }
    const m = failed || verdictOf(last.body) ? last : verdictBefore(last, askSeq, of) || last;
    if (checked?.meta?.check?.ask !== askSeq) { // Somebody else was asked meanwhile.
      if (!failed) patch(m.seq, { verdict: { of, state: 'answered', round } });
      return save();
    }
    let state = failed || verdictOf(m.body) || 'answered';
    // Whoever edits while checking has made a change that nobody checked. What running the tests leaves behind is no edit.
    const did = await room.changesOf(last);
    if (state === 'ready' && !did?.shared && edited(room.stepsOf(last), did) && did?.files?.some((f) => !f.untracked || seal?.files.includes(f.path))) state = 'edited';
    if (!failed) patch(m.seq, { verdict: { of, state, round, author: checked.sender, ...(auto ? { auto } : {}) } });
    // A file that changed while it was read is not what was checked.
    const stale = state === 'ready' && seal && (await printOf(seal.root, seal.files)) !== seal.print;
    if (state === 'ready' && seal && !stale) seals.set(of, seal);
    save();
    patch(of, { check: { by, state, ask: askSeq, answer: m.seq, round, at: new Date().toISOString(), ...(auto ? { auto } : {}), ...(stale ? { stale } : {}) } });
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
    ask: (seq, how) => inTurn(async () => { await sweep(); return ask(seq, how); }),
    fix: (seq) => inTurn(async () => { await sweep(); return fix(seq); }),
    /** Called for every new message, once it is in the room. */
    onMessage(m) {
      if (closed || !isAi(m)) return;
      const n = askOf(m);
      if (n) later(() => settle(m, n));
      if (changedFiles(m).length) this.onChanges(m);
    },
    /** Called once it is known which files a reply changed. */
    onChanges(m) {
      if (closed || !isAi(m) || !m.meta?.run_id) return;
      if (seals.size) later(() => recheck());
      const from = db.getMessage(m.meta.trigger_seq)?.meta;
      let checker = from?.checks || from?.own_checker || (m.meta.status || 'done') !== 'done' || m.meta.blind_round_id || !ownsChange(m) || !isMine(m) ? '' : room.checkerOf(m.channel);
      if (checker === m.sender) checker = room.another(m.channel, m.sender); // Nobody checks their own work.
      if (!checker || !room.callable(checker)) return;
      const round = (from?.fixes?.round || from?.verdict?.round || 0) + 1;
      if (round <= MAX_ROUNDS) later(() => ask(m.seq, { checker, byItself: true, round }));
    },
    /** A run has ended or a queue has changed. `message_seq` is what the AI posted itself when it had nothing to add at the end. */
    onRuns({ trigger_seq: n, message_seq: at } = {}) {
      if (closed || !asks.size) return;
      later(async () => {
        const m = at && asks.has(n) ? db.getMessage(at) : null;
        if (m && !m.meta?.managed) await settle(m, n);
        await sweep();
      });
    },
    /** For the room on screen: files also change without any AI. */
    refresh: (channel) => later(() => recheck([...seals.keys()].filter((seq) => db.getMessage(seq)?.channel === channel))),
    idle: () => work,
    async close() { closed = true; await work; },
  };
}
