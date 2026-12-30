// What many tests need: a folder of their own, a small Git project, waiting for something, and a room's live events.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const mkTmp = (prefix = 'ahub-test-') => fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), prefix));

// Windows sometimes lets go of a file a little late. That is no reason for a test to fail.
export function rmSafe(dir) {
  if (!dir) return;
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 120 }); } catch { /* the computer cleans its own temporary folder */ }
}

/** Asks again until `check` has an answer, and says what never came. The time is long because a full Mac at GitHub needs it. */
export async function until(check, what = 'something', ms = 45_000) {
  for (const end = Date.now() + ms; ; await sleep(15)) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Waited ${ms} ms for ${typeof what === 'function' ? what() : what}`);
  }
}

/** A Git project with one commit. `files`: path -> text. */
export function initTempGitRepo(dir, files) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-b', 'main');
  git('config', 'user.email', 'test@agent-hub.local');
  git('config', 'user.name', 'Utazora Test');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text, 'utf8');
  }
  git('add', '.');
  git('commit', '-m', 'init');
}

/** Listens to a room as the page does. `ready` is there once the room has said so. */
export function sseCollector(url, { token, cookie, headers } = {}) {
  const events = [];
  const waiting = new Set();
  const stop = new AbortController();
  let markReady;
  const ready = new Promise((r) => { markReady = r; });
  const heard = (ev) => {
    events.push(ev);
    if (ev.event === 'ready') markReady();
    for (const w of [...waiting]) if (w.pred(ev)) { waiting.delete(w); clearTimeout(w.timer); w.resolve(ev); }
  };
  (async () => {
    try {
      const res = await fetch(`${url}/events`, { headers: headers || (cookie ? { cookie } : { authorization: `Bearer ${token}` }), signal: stop.signal });
      const dec = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        for (let end; (end = buf.indexOf('\n\n')) >= 0;) {
          const lines = buf.slice(0, end).split('\n');
          buf = buf.slice(end + 2);
          const part = (name) => lines.filter((l) => l.startsWith(name)).map((l) => l.slice(name.length).trim()).join('\n');
          const data = part('data:');
          if (data) heard({ event: part('event:') || 'message', data: JSON.parse(data) });
        }
      }
    } catch { /* closed by the test */ } finally { markReady(); }
  })();
  return {
    events,
    ready,
    waitFor(pred, ms = 12_000, what = 'an event') {
      const seen = events.find(pred);
      if (seen) return Promise.resolve(seen);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve };
        w.timer = setTimeout(() => { waiting.delete(w); reject(new Error(`Waited ${ms} ms for ${what}. Heard: ${events.map((e) => e.event).slice(-15).join(', ')}`)); }, ms);
        waiting.add(w);
      });
    },
    close() { stop.abort(); for (const w of waiting) clearTimeout(w.timer); waiting.clear(); },
  };
}
