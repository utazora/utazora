// Keeps an eye on the pull requests a person asked about, and says in the room what changed: once, and in plain words.
// It also carries out one decision for that person: merge this exact commit when the checks pass.
// Everything lives in the room's database, so a restart goes on where it stopped.
const PREFIX = 'pull_watch:';
const CHECKER = 'pull_checker:';
const MIN = 60_000;
export const MAX_WATCHES = 20;
/** Reads that fail one after another before it gives up and says so. */
const MAX_FAILED_READS = 8;
/** An AI that is started by itself may try this often before a person has to look. */
export const MAX_SELF_STARTS = 5;
/** Checks fail one by one. They are told together, but nobody waits longer than this for the last one. */
const GATHER_MS = 10 * MIN;
const DAY = 24 * 60 * MIN;
const KEEP_CHECKERS_MS = 7 * DAY;

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const name = (raw) => String(raw || '').replace(/[^\w.-]/g, '').slice(0, 40) || 'somebody';

/** Text from outside, shut in a code block: mentions in it call nobody, and it cannot break out. */
export const quoted = (text, max = 6000) => {
  const s = String(text || '').replace(/`{3,}/g, '~~~').trim();
  return `\`\`\`text\n${s.length > max ? `${s.slice(0, max)}… [cut]` : s}\n\`\`\``;
};

const inCode = (text) => `\`${String(text || '').replace(/[`\n]/g, '')}\``;
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const failing = (pull) => pull.checks.items.filter((c) => c.state === 'fail');
const people = (comments) => {
  const who = [...new Set(comments.map((c) => name(c.author)))];
  return who.length < 3 ? who.join(' and ') : `${who[0]} and ${who.length - 1} others`;
};
const spoken = (c) => {
  const words = c.text || { approved: 'Approved.', changes: 'Asked for changes.' }[c.verdict] || '';
  return `${name(c.author)}${c.where ? `, ${c.where}` : ''}:\n${words.slice(0, 1500)}`;
};

export class PullWatch {
  /**
   * `host` does what needs the room: isOpen(watch), read(watch) => the pull request, say(watch, { body, event }) => the message,
   * start(watch, message) puts the chosen AI on it, trusted(watch, comments) => names, merge(watch, plan), check(note, answer), changed(watch).
   */
  constructor({ db, host, now = () => Date.now(), pollMs = 2 * MIN }) {
    Object.assign(this, { db, host, now, pollMs, timer: null, closed: false, running: null });
    this.rows = new Map(this.#load(PREFIX).map((w) => [w.id, w]));
    for (const c of this.#load(CHECKER)) if (c.at < now() - KEEP_CHECKERS_MS) this.#drop(CHECKER + c.seq);
  }

  // ---------------- Storage ----------------

  #load(prefix) {
    return this.db.prepare('SELECT value FROM hub_meta WHERE substr(key, 1, ?) = ?').all(prefix.length, prefix).map((r) => parse(r.value)).filter(Boolean);
  }
  #put(key, value) { this.db.prepare('INSERT INTO hub_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)); }
  #drop(key) { this.db.prepare('DELETE FROM hub_meta WHERE key = ?').run(key); }
  #save(w) { if (this.rows.has(w.id)) this.#put(PREFIX + w.id, w); }

  // ---------------- What a person sets ----------------

  static id = (root, number) => `${String(root).replace(/\\/g, '/').toLowerCase()}#${number}`;

  view(root, number) {
    const w = this.rows.get(PullWatch.id(root, number));
    return w ? { on: true, channel: w.channel, agent: w.agent, checker: w.checker, merge: w.merge ? { method: w.merge.method, sha: w.merge.sha } : null } : { on: false, agent: '', checker: '', merge: null };
  }

  /** Starts watching, or changes how. What is there already is not news. */
  set(pull, { channel, cwd, agent, checker, merge }) {
    const id = PullWatch.id(pull.root, pull.number);
    let w = this.rows.get(id);
    if (!w) {
      if (this.rows.size >= MAX_WATCHES) throw Object.assign(new Error(`You are watching ${MAX_WATCHES} already. Stop one first.`), { status: 409 });
      w = { id, number: pull.number, cwd, channel, agent: '', checker: '', merge: null, starts: 0, misses: 0, quiet: 0 };
      this.rows.set(id, w);
      this.#remember(w, pull);
    }
    if (channel) w.channel = channel;
    if (cwd) w.cwd = cwd;
    if (agent !== undefined) Object.assign(w, { agent, starts: 0 });
    if (checker !== undefined) w.checker = checker;
    if (w.checker === w.agent) w.checker = '';
    if (merge !== undefined) w.merge = merge;
    w.next = this.now() + this.pollMs;
    this.#save(w);
    this.schedule();
    return this.view(pull.root, pull.number);
  }

  stop(root, number) { this.#end(this.rows.get(PullWatch.id(root, number))); }
  #end(w) {
    if (!w) return;
    this.rows.delete(w.id);
    this.#drop(PREFIX + w.id);
    this.schedule();
  }

  /** `checker` looks at the work once `doer` has answered in the thread that starts at `seq`. */
  awaitWork(note) { this.#put(CHECKER + note.seq, { ...note, at: this.now() }); }

  /** Called for every new message. The first real answer of the one who does the work calls the one who checks it. */
  onMessage(m) {
    if (this.closed || !m.reply_to || m.sender === 'system' || m.kind === 'status' || m.meta?.managed_notice) return;
    const row = this.db.prepare('SELECT value FROM hub_meta WHERE key = ?').get(CHECKER + m.reply_to);
    const note = row && parse(row.value);
    if (!note || note.doer !== m.sender || note.channel !== m.channel || ['error', 'interrupted'].includes(m.meta?.status)) return;
    this.#drop(CHECKER + m.reply_to);
    // The answer has to be in the room before anybody is asked about it.
    setImmediate(() => { if (!this.closed) this.host.check(note, m); });
  }

  // ---------------- Reading ----------------

  start() { this.started = true; this.schedule(); }
  /** A read that is under way gets a moment to end, but never holds the app open. */
  async close() {
    this.closed = true;
    clearTimeout(this.timer);
    if (this.running) await Promise.race([this.running.catch(() => {}), new Promise((done) => { setTimeout(done, 2000).unref?.(); })]);
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.closed || !this.started || !this.rows.size) return;
    const next = Math.min(...[...this.rows.values()].map((w) => w.next || 0));
    this.timer = setTimeout(() => { this.tick().catch(() => {}); }, Math.max(250, Math.min(next - this.now(), 5 * MIN)));
    this.timer.unref?.();
  }

  /** Reads what is due, one after another. */
  tick() {
    this.running ??= (async () => {
      for (const w of [...this.rows.values()]) {
        if (this.closed) return;
        if ((w.next || 0) <= this.now() && this.rows.get(w.id) === w) await this.#look(w);
      }
    })().finally(() => { this.running = null; this.schedule(); });
    return this.running;
  }

  /** Two minutes while something happens. A pull request nobody touches is read less and less often. */
  #pause(w) { return this.pollMs * (w.merge || w.quiet < 15 ? 1 : w.quiet < 60 ? 2.5 : 7.5); }

  static #check = (pull, c) => `${pull.sha.slice(0, 12)} ${c.name}`;

  #remember(w, pull) {
    const told = failing(pull).map((c) => PullWatch.#check(pull, c));
    Object.assign(w, {
      sha: pull.sha, ref: pull.ref, kind: pull.kind, url: pull.url, title: pull.title, since: this.now(),
      told, broken: told.length > 0, failedAt: 0, seen: pull.comments.map((c) => c.id),
    });
  }

  async #look(w) {
    if (!this.host.isOpen(w)) return this.#end(w); // Its room was archived or deleted.
    let pull;
    try { pull = await this.host.read(w); } catch (err) { pull = { available: false, reason: err.message, gone: err.status === 404 }; }
    if (this.closed || this.rows.get(w.id) !== w) return;
    if (!pull.available) {
      w.misses += 1;
      w.next = this.now() + this.pollMs * Math.min(w.misses, 5);
      if (!pull.gone && w.misses < MAX_FAILED_READS) return this.#save(w);
      this.#end(w);
      this.#say(w, 'stopped', `I stopped watching ${w.kind} ${w.number}, because it could not be read ${pull.gone ? 'any more' : `${MAX_FAILED_READS} times in a row`}.${w.merge ? ' It was not merged.' : ''}`, pull.reason);
      return this.host.changed(w);
    }
    w.misses = 0;
    const before = JSON.stringify([w.sha, w.told, w.seen]);
    try { await this.#compare(w, pull); } finally {
      w.quiet = before === JSON.stringify([w.sha, w.told, w.seen]) ? w.quiet + 1 : 0;
      if (this.rows.has(w.id)) { w.next = this.now() + (w.hurry ? Math.min(20_000, this.pollMs) : this.#pause(w)); this.#save(w); }
    }
  }

  async #compare(w, pull) {
    const label = `${pull.kind} ${pull.number}`; // Without "#", which would point at a message in the room.
    Object.assign(w, { title: pull.title, url: pull.url });
    if (pull.state !== 'open') {
      this.#end(w);
      this.#say(w, pull.state, pull.state === 'merged' ? `**${capital(label)} is merged into ${inCode(pull.base)}.**` : `**${capital(label)} was closed without merging.**`);
      return this.host.changed(w);
    }

    if (w.sha !== pull.sha) Object.assign(w, { sha: pull.sha, failedAt: 0 });
    const failed = failing(pull);

    // The person agreed to one commit. Anything else needs a new look, whoever pushed it.
    if (w.merge) {
      const why = w.merge.sha !== pull.sha ? 'new commits arrived after you agreed' : w.merge.base !== pull.base ? 'it now goes into another branch'
        : failed.length ? 'a check failed' : pull.merge.state === 'conflict' ? 'it conflicts with the other branch' : '';
      if (why) {
        w.merge = null;
        this.#say(w, 'held', `**I did not merge ${label}: ${why}.**`);
        this.host.changed(w);
      }
    }

    // Each failed check is told once for each commit, and again only when it ran again and failed again.
    const told = w.told.filter((k) => failed.some((c) => PullWatch.#check(pull, c) === k));
    const news = failed.filter((c) => !told.includes(PullWatch.#check(pull, c)));
    w.told = told;
    if (!news.length) w.failedAt = 0;
    else w.failedAt ||= this.now();
    if (news.length && (!pull.checks.pending || this.now() - w.failedAt >= GATHER_MS)) {
      Object.assign(w, { told: failed.map((c) => PullWatch.#check(pull, c)), broken: true, failedAt: 0 });
      this.#save(w); // Before it is said: a crash in between loses one line, and never repeats one.
      const msg = this.#say(w, 'checks', `**${news.length === 1 ? 'A check' : `${news.length} checks`} failed on ${label}.**`,
        [pull.title, ...news.slice(0, 12).map((c) => [c.name, c.link].filter(Boolean).join('\n'))].join('\n\n'));
      await this.#selfStart(w, msg);
    } else if (w.broken && pull.checks.state === 'pass') {
      w.broken = false;
      this.#save(w);
      this.#say(w, 'passed', `**The checks pass now on ${label}.**`);
    }

    const known = new Set(w.seen);
    // Only the latest comments are read. When one is deleted an old one moves up, and that is not news.
    const fresh = pull.comments.filter((c) => !known.has(c.id) && !(Date.parse(c.at) < w.since - DAY));
    if (fresh.length) {
      w.seen = [...w.seen, ...fresh.map((c) => c.id)].slice(-500);
      this.#save(w);
      const others = fresh.filter((c) => !c.mine);
      const wordless = others.length > 0 && others.every((c) => c.verdict === 'approved' && !c.text);
      if (wordless) this.#say(w, 'approved', `**${people(others)} approved ${label}.**`);
      else if (others.length) {
        const msg = this.#say(w, 'comments', `**${people(others)} wrote on ${label}.**`, [pull.title, ...others.slice(-10).map(spoken)].join('\n\n'));
        if (w.agent) {
          const trusted = await this.host.trusted(w, others);
          if (others.every((c) => trusted.has(c.author))) await this.#selfStart(w, msg);
        }
      }
    }

    w.hurry = false;
    if (w.merge && pull.checks.state === 'pass' && pull.merge.state === 'ready') {
      // A second round of checks can start a moment after the first one is done, so the same result has to show twice.
      if (w.merge.seen !== pull.checks.total) Object.assign(w, { hurry: true, merge: { ...w.merge, seen: pull.checks.total } });
      else await this.#merge(w, label);
    }
  }

  async #merge(w, label) {
    const plan = w.merge;
    w.merge = null; // One try. If it does not work, the person decides again.
    this.#save(w);
    try {
      const done = await this.host.merge(w, plan);
      if (done.merged) {
        this.#end(w);
        this.#say(w, 'merged', `**The checks passed, and ${label} is merged into ${inCode(plan.base)}.**`);
      } else this.#say(w, 'held', `**The checks passed on ${label}.** ${done.note || ''}`.trim());
    } catch (err) { this.#say(w, 'held', `**The checks passed on ${label}, but it could not be merged.**`, err.message); }
    this.host.changed(w);
  }

  #say(w, event, text, outside = '') {
    return this.host.say(w, { event, body: outside ? `${text}\n\n${quoted(outside)}` : text });
  }

  async #selfStart(w, msg) {
    if (!w.agent || !msg) return;
    if (w.starts >= MAX_SELF_STARTS) {
      const agent = w.agent;
      Object.assign(w, { agent: '', checker: '' });
      this.#say(w, 'stopped', `${agent} has tried ${MAX_SELF_STARTS} times on ${w.kind} ${w.number} by itself. Have a look before it goes on.`);
      return this.host.changed(w);
    }
    w.starts += 1;
    this.#save(w);
    await this.host.start(w, msg);
  }
}
