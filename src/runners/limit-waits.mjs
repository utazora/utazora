// Remembers what each plan reported, and the turns a used-up plan cut off: they go on by themselves once the limit has reset.
// A turn is started by claiming its row in the database, so a restart or a second timer can never start it twice.
import { accountKey, freshReading, isSecondAccount, mergeReading, opensAt, planOf, stopsWholePlan } from './plan-limits.mjs';

const MIN = 60_000;
/** Vendors open a limit on the minute. Starting a moment later avoids a turn that fails again. */
const GRACE_MS = 30_000;
/** Longer than this nobody expects a turn to start by itself, so the person is asked instead. */
const LONGEST_WAIT_MS = 24 * 60 * MIN;
const MAX_WAIT_MS = 35 * LONGEST_WAIT_MS;
/** One message is tried again this often at most. */
const MAX_STARTS = 3;
const KEEP_CLOSED_MS = 30 * LONGEST_WAIT_MS;
const OPEN = ['waiting', 'off'];

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

export class LimitWaits {
  /**
   * `host` is the runner manager: agent(id), message(seq), blocked(st, msg) => '' | 'later' | 'gone', start(st, msg, hop),
   * ask(st) => what the CLI says about its limits right now, or null, and changed().
   */
  constructor({ store, baseEnv, host, clock = {} }) {
    Object.assign(this, { store, baseEnv, host, closed: false, timer: null, ticking: null });
    this.now = clock.now || (() => Date.now());
    /** Unlike the time of day this never jumps when somebody sets the clock. */
    this.steady = clock.steady || (() => performance.now());
    this.pollMs = clock.pollMs || 30_000;
    this.armed = new Map();
    this.readings = new Map();
    for (const [account, saved] of store.listPlanLimits()) {
      const reading = freshReading(saved, this.now());
      if (reading) this.readings.set(account, reading);
      else store.savePlanLimits(account, null);
    }
    store.forgetLimitWaits(iso(this.now() - KEEP_CLOSED_MS));
    for (const row of store.limitWaits(['started'])) {
      // It was queued when the app closed, so it never ran. A turn that did run is reported as interrupted, and stays so.
      if (store.getRun(row.run_id)?.status === 'not_started' && Date.parse(row.updated_at) > this.now() - LONGEST_WAIT_MS) store.updateLimitWait(row.id, { status: 'waiting' });
    }
    this.#schedule();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  // ---------------- Readings ----------------

  reading(config) { return freshReading(this.readings.get(accountKey(config, this.baseEnv)), this.now()); }

  record(config, update) {
    if (!update || this.closed || !planOf(config)?.reports) return;
    const account = accountKey(config, this.baseEnv);
    const before = this.#said(config);
    const reading = mergeReading(this.readings.get(account), update, this.now());
    this.readings.set(account, reading);
    this.store.savePlanLimits(account, reading);
    // The weekly limit can turn out to be used up as well, after the 5-hour one stopped the turn.
    const opens = reading.reached && opensAt(reading);
    if (opens) this.#postpone(account, opens);
    if (JSON.stringify(this.#said(config)) !== JSON.stringify(before)) this.host.changed();
  }

  /** An account that is gone. One that is added later in a folder of the same name starts with nothing known. */
  forget(config) {
    const account = accountKey(config, this.baseEnv);
    if (this.readings.delete(account)) this.store.savePlanLimits(account, null);
  }

  #said(config) {
    const reading = this.reading(config);
    return {
      windows: (reading?.windows || []).filter((w) => w.used != null).map(({ id, label, used, resetsAt }) => ({ id, label, used: Math.round(used), resetsAt })),
      reached: reading?.reached ? { label: reading.reached.label, opensAt: iso(opensAt(reading)) } : null,
      paid: Boolean(reading?.paid),
    };
  }

  /** What the screen shows for one agent. Null when it is paid by use and has no plan. */
  view({ config, config: { uid } }) {
    const plan = planOf(config);
    if (!plan) return null;
    const waits = new Map();
    for (const row of this.store.limitWaits(OPEN, uid)) {
      const first = waits.get(row.notice_seq);
      if (first) {
        first.messages += 1;
        if (row.status === 'waiting') Object.assign(first, { status: 'waiting', startAt: first.startAt || row.start_at });
      } else waits.set(row.notice_seq, { id: row.id, notice: row.notice_seq, channel: row.channel, status: row.status, opensAt: row.opens_at, startAt: row.start_at, messages: 1 });
    }
    return { ...plan, ...this.#said(config), at: this.reading(config)?.at || null, waits: [...waits.values()] };
  }

  /** The limit that stopped a turn, as its CLI reported it. Null when only the error text talks about one. */
  hitBy(config, looksLikeLimit) {
    const reading = looksLikeLimit && planOf(config)?.reports ? this.reading(config) : null;
    if (!reading?.reached) return null;
    return { name: planOf(config).name, label: reading.reached.label, opensAt: opensAt(reading), wholePlan: stopsWholePlan(reading.reached) };
  }

  /** Whether another agent may take the work of one that hit its limit: not on a used-up plan, and not on a second account of the same vendor. */
  mayTakeOver(from, to) {
    if (stopsWholePlan(this.reading(to)?.reached)) return false;
    return !(this.reading(from)?.reached && isSecondAccount(from, to, this.baseEnv));
  }

  /** Every turn that waits for this account waits at least until then. */
  #postpone(account, opens) {
    for (const row of this.store.limitWaits(['waiting'])) {
      if (row.account !== account || Date.parse(row.opens_at) >= opens) continue;
      const soon = opens - this.now() <= LONGEST_WAIT_MS;
      this.store.updateLimitWait(row.id, { opens_at: iso(opens), start_at: soon ? iso(opens + GRACE_MS) : null, status: soon ? 'waiting' : 'off' });
    }
  }

  // ---------------- Waiting turns ----------------

  /** The message that already told this room about the limit, so it is said once. */
  toldAt(uid, channel, waitId) {
    const own = waitId ? this.store.getLimitWait(waitId)?.notice_seq : null;
    return own ?? this.store.limitWaits(['waiting'], uid).find((r) => r.channel === channel)?.notice_seq ?? null;
  }

  /** Keeps the turn a limit cut off. `carry` is what the message itself does not say, such as the context of a hand-over. */
  hold(config, { msg, hop, waitId = '', noticeSeq, worked, carry = {} }, hit) {
    const account = accountKey(config, this.baseEnv);
    const now = this.now();
    const prev = this.store.getLimitWait(waitId) || this.store.limitWaits(OPEN, config.uid).find((r) => r.trigger_seq === msg.seq);
    const soon = Boolean(hit.opensAt) && hit.opensAt - now <= LONGEST_WAIT_MS;
    const when = { account, label: hit.label, opens_at: iso(hit.opensAt), start_at: soon ? iso(hit.opensAt + GRACE_MS) : null };
    const status = soon && (prev?.attempts || 0) < MAX_STARTS ? 'waiting' : 'off';
    const carry_json = JSON.stringify({ ...carry, worked: Boolean(worked || (prev && parse(prev.carry_json).worked)) });
    if (prev) this.store.updateLimitWait(prev.id, { ...when, status, notice_seq: noticeSeq, carry_json, run_id: '' });
    else this.store.addLimitWait({ agent_id: config.id, instance_uid: config.uid, channel: msg.channel, trigger_seq: msg.seq, notice_seq: noticeSeq, hop: hop || 0, ...when, status, carry_json });
    if (hit.wholePlan && hit.opensAt) this.#postpone(account, hit.opensAt);
    this.#schedule();
  }

  /** The turn ran to its end, so nothing is left to wait for. */
  done(waitId) { if (waitId) this.store.updateLimitWait(waitId, { status: 'done' }); }

  /** The work went to somebody else, or was started by hand. Another thread of the same room keeps waiting. */
  drop(uid, { channel = null, thread = null, seq = null }) {
    const rootOf = (row) => this.host.message(row.trigger_seq)?.reply_to ?? row.trigger_seq;
    for (const row of this.store.limitWaits(OPEN, uid)) {
      if ((channel && row.channel === channel && (!thread || rootOf(row) === thread)) || (seq && row.trigger_seq === seq)) this.store.updateLimitWait(row.id, { status: 'gone' });
    }
  }

  /** Stopping an agent also stops what it was going to do later. The person can still switch it on again. */
  stop(uid) {
    const waiting = this.store.limitWaits(['waiting'], uid);
    for (const row of waiting) this.store.updateLimitWait(row.id, { status: 'off' });
    if (waiting.length) this.host.changed();
  }

  /** `cancel` stops the countdown under a message. `go` starts it again, or starts the turn now when the limit is open or its time unknown. */
  act(id, action) {
    const row = this.store.getLimitWait(id);
    if (!row || !OPEN.includes(row.status)) return false;
    const now = this.now();
    for (const r of this.store.limitWaits(OPEN, row.instance_uid).filter((x) => x.notice_seq === row.notice_seq)) {
      const opens = Date.parse(r.opens_at) || 0;
      if (action === 'cancel') this.store.updateLimitWait(r.id, { status: 'off' });
      else {
        // Started now, by a person, it is a turn like any other. Started later it is not, and may only use the plan.
        const carry_json = JSON.stringify({ ...parse(r.carry_json), byHand: opens <= now });
        this.store.updateLimitWait(r.id, { status: 'waiting', attempts: 0, start_at: iso(opens > now ? opens + GRACE_MS : now), carry_json });
      }
    }
    this.host.changed();
    this.tick();
    return true;
  }

  #schedule() {
    clearTimeout(this.timer);
    if (this.closed) return;
    const starts = this.store.limitWaits(['waiting']).map((r) => Date.parse(r.start_at) || 0);
    if (!starts.length) return;
    this.timer = setTimeout(() => this.tick(), Math.max(50, Math.min(this.pollMs, Math.min(...starts.filter((t) => t > this.now()), Infinity) - this.now())));
    this.timer.unref?.();
  }

  /** Looks at every waiting turn, one look at a time. */
  tick() {
    this.again = true;
    this.ticking ??= this.#look().finally(() => {
      this.ticking = null;
      if (this.again) this.tick();
      else this.#schedule();
    });
    return this.ticking;
  }

  async #look() {
    while (this.again && !this.closed) {
      this.again = false;
      for (const row of this.store.limitWaits(['waiting'])) {
        // One turn that cannot be started must not hold up the others. It is looked at again.
        if (!this.closed) await this.#consider(row).catch(() => {});
      }
    }
    this.again = false;
  }

  #isDue(row) {
    const start = Date.parse(row.start_at) || 0;
    const left = start - this.now();
    let armed = this.armed.get(row.id);
    if (armed?.start !== start) this.armed.set(row.id, armed = { start, left, from: this.steady() });
    // The clock may be set back while it waits, so the time that really went by counts too.
    if (left > 0 && this.steady() - armed.from < armed.left) return left > MAX_WAIT_MS ? null : false;
    return left < -LONGEST_WAIT_MS ? null : true;
  }

  async #consider(row) {
    const patch = (values) => { this.store.updateLimitWait(row.id, values); this.host.changed(); };
    const due = this.#isDue(row);
    if (due === null) return patch({ status: 'off' });
    if (!due) return;
    const st = this.host.agent(row.agent_id);
    const saved = this.host.message(row.trigger_seq);
    if (!st || st.config.uid !== row.instance_uid || !saved || saved.deleted_at) return patch({ status: 'gone' });
    const blocked = () => this.host.blocked(st, saved);
    if (blocked()) return blocked() === 'gone' ? patch({ status: 'gone' }) : undefined;

    const { worked, body, byHand, ...carried } = parse(row.carry_json);
    const said = await this.host.ask(st);
    if (this.closed || this.store.getLimitWait(row.id)?.status !== 'waiting' || blocked()) return;
    const reading = this.reading(st.config);
    const opens = said?.ordinary === true ? null : opensAt(reading);
    // Only a limit that ends later than the one it waited for. With the clock set back, that one still seems to lie ahead.
    if (said?.reached || opens > (Date.parse(row.opens_at) || 0)) {
      const again = opens && opens - this.now() <= LONGEST_WAIT_MS && row.attempts < MAX_STARTS;
      return patch({ status: again ? 'waiting' : 'off', opens_at: iso(opens), start_at: again ? iso(opens + GRACE_MS) : null, attempts: row.attempts + 1, carry_json: JSON.stringify({ ...carried, worked, body }) });
    }
    // Bought credits would pay for this turn. Only the person decides that.
    if (said?.credits && said.ordinary !== true && !byHand) return patch({ status: 'off' });

    if (!this.store.claimLimitWait(row.id)) return;
    this.armed.delete(row.id);
    const msg = { ...saved, ...(body ? { body } : {}), meta: { ...(saved.meta || {}), ...carried, _limit_wait: row.id, _limit_by_hand: Boolean(byHand), _limit_worked: Boolean(worked) } };
    const res = this.host.start(st, msg, row.hop);
    patch(res?.queued ? { run_id: res.run_id, attempts: row.attempts + 1 } : { status: 'waiting' });
  }
}
