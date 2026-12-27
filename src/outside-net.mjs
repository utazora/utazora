// What the Slack and the Discord connection share: requests that wait when they are told to, and one socket at a time.

const MAX_WAIT_MS = 10 * 60_000;

/** A problem that trying again does not solve. `state` is what Settings shows. */
export const linkError = (state, detail) => Object.assign(new Error(detail), { state });

/** Resolves after `ms`, or rejects at once when the connection is stopped. */
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(Object.assign(new Error('stopped'), { later: true })); };
    if (signal?.aborted) return reject(Object.assign(new Error('stopped'), { later: true }));
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, Math.max(0, ms));
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** 1, 2, 4 … seconds up to five minutes, each a little shorter or longer so that many rooms do not come back at once. */
export const backoff = (attempt, base = 1000) => Math.min(300 * base, base * 2 ** Math.min(attempt, 9)) * (0.75 + Math.random() * 0.5);

const isLoopback = (host) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

/** The address of the vendor's API. Anything but https is allowed only on this computer, for tests. */
export function apiBase(raw, fallback) {
  const url = new URL(raw || fallback);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) throw new Error('The API address must use https');
  return url.href.replace(/\/+$/, '');
}

/** The vendor names the socket to open. Only its own hosts count, because the token is sent there. */
export function socketUrl(raw, api, hosts) {
  const url = new URL(raw);
  const local = isLoopback(new URL(api).hostname);
  if (local ? !isLoopback(url.hostname) : url.protocol !== 'wss:' || !hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
    throw new Error('The service named an address outside its own domain');
  }
  return url;
}

/**
 * One request. Waits out 429 for as long as the service says, and tries again when the network or the service fails.
 * Returns { status, headers, json }. With `once`, the first answer counts.
 */
export async function request(url, { method = 'GET', headers = {}, body, signal, tries = 5, base = 1000, once = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    const last = once || attempt + 1 >= tries;
    let res = null;
    let json = null;
    try {
      const limit = AbortSignal.timeout(20_000);
      res = await fetch(url, { method, headers, body, redirect: 'error', signal: signal ? AbortSignal.any([signal, limit]) : limit });
      json = await res.json().catch(() => null);
    } catch {
      if (signal?.aborted) throw Object.assign(new Error('stopped'), { later: true });
      if (last) throw Object.assign(new Error('No connection'), { later: !once });
    }
    const limited = res?.status === 429;
    if (res && !limited && res.status < 500) return { status: res.status, headers: res.headers, json };
    if (res && last) return { status: res.status, headers: res.headers, json };
    const told = limited ? Number(json?.retry_after ?? res.headers.get('retry-after')) : NaN;
    await pause(Number.isFinite(told) && told >= 0 ? Math.min(MAX_WAIT_MS, told * base) : backoff(attempt, base), signal);
  }
}

/** A socket that says once that it closed, whichever way it did. */
export function openSocket(url, { onMessage, onClose, openMs = 15_000 }) {
  const ws = new WebSocket(url);
  let done = false;
  const close = (code) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    onClose(code);
  };
  const timer = setTimeout(() => { ws.close(); close(0); }, openMs);
  ws.onopen = () => clearTimeout(timer);
  ws.onmessage = ({ data }) => {
    if (done || typeof data !== 'string') return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    onMessage(msg);
  };
  ws.onerror = () => {};
  ws.onclose = ({ code }) => close(code);
  return {
    send: (value) => { if (ws.readyState === 1) ws.send(JSON.stringify(value)); },
    /** `code` tells the service whether to keep the session. The other side may be gone, so nobody waits for it. */
    close: (code = 1000) => { try { ws.close(code); } catch { /* not open yet */ } close(code); },
    /** Ends it without a word to `onClose`. */
    drop: () => { done = true; clearTimeout(timer); try { ws.close(1000); } catch { /* not open yet */ } },
    get open() { return !done && ws.readyState === 1; },
  };
}

/** Cuts a text into parts of at most `limit` characters, at a line or a space, and closes and reopens a code block at each cut. */
export function splitText(text, limit, maxParts = 8) {
  const parts = [];
  let rest = String(text || '').trim();
  let fence = '';
  while (rest) {
    const open = fence ? `${fence}\n` : '';
    if (open.length + rest.length <= limit) { parts.push(open + rest); break; }
    const room = limit - open.length - 4;
    let cut = rest.lastIndexOf('\n', room);
    if (cut < room / 2) cut = Math.max(cut, rest.lastIndexOf(' ', room));
    if (cut < room / 2) cut = room;
    if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
    const piece = rest.slice(0, cut);
    for (const [line] of piece.matchAll(/^[ \t]*```.*$/gm)) fence = fence ? '' : line.trim().slice(0, 40);
    parts.push(`${open}${piece.trimEnd()}${fence ? '\n```' : ''}`);
    rest = rest.slice(cut).replace(/^[ \t]*\n|^ /, '');
  }
  return parts.length > maxParts ? [...parts.slice(0, maxParts - 1), 'The rest of this answer is in the room.'] : parts;
}
