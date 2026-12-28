// The replay: one HTML file with a conversation in it, made to be shared. It opens without the app, without a
// network and without JavaScript, and it can play the conversation back from the first call to the last answer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { REPO_URL } from './config.mjs';
import { emblemFor, iconSvg } from './public/assets/icons.js';
import { renderMarkdown } from './public/assets/markdown.js';
import { agentHueClass } from './public/assets/mentions.js';

const HOME = REPO_URL;
const asset = (name) => new URL(`./public/assets/${name}`, import.meta.url);
// A browser reads \r\n as \n before it checks the hash of the style.
const read = (name) => fs.readFileSync(asset(name), 'utf8').replaceAll('\r\n', '\n');
const dataUri = (type, name) => `data:${type};base64,${fs.readFileSync(asset(name)).toString('base64')}`;
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('base64');

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c]);
const JSON_ESC = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const embedJson = (value) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => JSON_ESC[c]);

/** The rules of app.css a reply needs, and its colours, so that a replay always looks like the room. */
const WANTED = /^(?:(?:\[data-theme(?:="dark")?\],\s*)?:root|\[data-theme="light"\]|\.hue-[\w-]+|(?::is\()?\.(?:msg-body|md-|is-(?:note|tip|important|warning|caution|done)\b|code-block|hl-|dg\b|dg-|diagram-view|ai-logo)[^{]*)$/;
function rulesFor(css) {
  const out = [];
  let depth = 0, start = 0, open = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{' && !depth++) open = i;
    else if (text[i] === '}' && !--depth) {
      if (WANTED.test(text.slice(start, open).trim())) out.push(text.slice(start, i + 1).trim());
      start = i + 1;
    }
  }
  return out.join('\n');
}

const OWN_STYLE = `
* { box-sizing: border-box; }
html { color-scheme: dark; scroll-behavior: smooth; }
html[data-theme="light"] { color-scheme: light; }
body { margin: 0; padding-bottom: 130px; background: var(--bg-canvas); color: var(--text-primary); font: 15px/1.6 var(--sans); -webkit-font-smoothing: antialiased; }
:root { --sans: Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif; --font-sans: var(--sans); --font-mono: ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Consolas, monospace; }
button { font: inherit; color: inherit; cursor: pointer; }
:focus-visible { outline: 2px solid var(--text-primary); outline-offset: 3px; }
.icon { width: 17px; height: 17px; }
.cover { display: grid; grid-template-columns: minmax(0, 1fr) min(300px, 34vw); align-items: center; gap: 32px; max-width: 860px; margin: 0 auto; padding: 56px 24px 36px; }
.cover h1 { margin: 0; font-size: clamp(32px, 6vw, 52px); line-height: 1.08; letter-spacing: -.03em; overflow-wrap: anywhere; }
.cover p { margin: 12px 0 0; color: var(--text-secondary); }
.painting { position: relative; aspect-ratio: 880 / 852; background: var(--dragon) center / contain no-repeat; }
.sun { position: absolute; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--accent); color: #fff; transition: transform 140ms ease-out; }
.sun:hover { transform: scale(1.06); }
.sun:active { transform: scale(.94); }
.sun svg { width: 46%; height: 46%; fill: currentColor; }
.sun .pause, .is-playing .sun .play { display: none; }
.is-playing .sun .pause { display: block; }
.sun::after { content: ""; position: absolute; inset: 0; border: 1.5px solid var(--accent); border-radius: 50%; opacity: 0; pointer-events: none; }
.sun.is-ringing::after { animation: ring 1100ms cubic-bezier(.16, .8, .3, 1); }
.painting .sun { left: 19.4%; top: 50.5%; width: 17.9%; aspect-ratio: 1; }
@keyframes ring { from { opacity: .9; transform: none; } to { opacity: 0; transform: scale(3.2); } }
.talk { max-width: 860px; margin: 0 auto; padding: 0 24px; }
.said { position: relative; padding: 18px 0 18px 54px; scroll-margin: 24px 0 140px; }
.said + .said { border-top: 1px solid var(--border); }
.said[hidden] { display: none; }
.said.is-new { animation: arrive 360ms cubic-bezier(.16, .8, .3, 1); }
@keyframes arrive { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
.said[data-day]::before { content: attr(data-day); display: block; margin: 6px 0 20px -54px; color: var(--text-muted); font-size: 13px; }
.face { display: grid; place-items: center; width: 38px; height: 38px; border: 1px solid var(--border-strong); border-radius: 50%; background: var(--bg-surface); color: var(--agent-hue, var(--text-secondary)); }
.said > .face { float: left; margin-left: -54px; }
.who { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; margin-bottom: 5px; }
.who b { font-weight: 650; }
.who a, .who span { color: var(--text-muted); font-size: 13px; text-decoration: none; }
.who a:hover { color: var(--text-primary); }
.said h2 { margin: 0 0 6px; font-size: 16px; }
.mention-tag { color: var(--agent-hue); font-weight: 600; }
.msg-body a { color: var(--blue); text-underline-offset: 3px; overflow-wrap: anywhere; }
.files { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; color: var(--text-secondary); font: 12.5px var(--font-mono); }
.files li { padding: 3px 9px; border: 1px solid var(--border); border-radius: 6px; overflow-wrap: anywhere; }
.verdict { margin: 12px 0 0; padding-left: 12px; border-left: 2px solid var(--amber); color: var(--text-secondary); }
.verdict.is-approved { border-color: var(--green); }
.verdict.is-rejected { border-color: var(--red); }
.aside { padding: 12px 0 12px 54px; color: var(--text-muted); font-size: 13px; }
.nothing { padding: 40px 0; color: var(--text-muted); }
.made { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; max-width: 812px; margin: 36px auto 0; padding: 22px 0 0; border-top: 1px solid var(--border); color: var(--text-muted); font-size: 13px; }
.made a { display: inline-flex; align-items: center; gap: 10px; color: var(--text-primary); font-weight: 600; text-decoration: none; }
.made a:hover { text-decoration: underline; text-underline-offset: 3px; }
.brand-mark { width: 28px; height: 28px; }
.player { position: fixed; z-index: 2; inset: auto 0 0; display: flex; align-items: center; gap: 18px; padding: 14px max(24px, calc(50vw - 406px)) calc(14px + env(safe-area-inset-bottom)); border-top: 1px solid var(--border); background: var(--bg-rail); }
.player .sun { position: relative; flex: none; width: 46px; height: 46px; }
.faces { display: flex; gap: 8px; min-width: 0; }
.faces .face { position: relative; width: 34px; height: 34px; border-color: transparent; }
.faces .icon { width: 16px; height: 16px; }
.faces svg.turn { position: absolute; inset: -4px; transform: rotate(-90deg); fill: none; stroke-width: 2; stroke-linecap: round; pointer-events: none; }
.turn circle { stroke: var(--border-strong); }
.turn circle + circle { stroke: var(--agent-hue, var(--text-primary)); stroke-dasharray: 100; stroke-dashoffset: 100; transition: stroke-dashoffset 500ms cubic-bezier(.16, .8, .3, 1); }
.is-called .turn circle + circle { stroke-dashoffset: 78; }
.is-speaking .turn circle + circle { stroke-dashoffset: 0; }
.player input { flex: 1; min-width: 60px; height: 24px; accent-color: var(--text-primary); }
.count { min-width: 62px; color: var(--text-secondary); font-size: 13px; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.plain { flex: none; min-width: 38px; height: 38px; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: 8px; background: none; font-size: 13px; font-weight: 600; }
.plain:hover { background: var(--bg-surface-hover); }
.plain .icon { display: block; margin: 0 auto; }
@media (max-width: 720px) {
  body { padding-bottom: 170px; }
  .cover { grid-template-columns: 1fr; gap: 20px; padding: 28px 18px 20px; }
  .painting { grid-row: 1; width: min(230px, 62vw); }
  .talk { padding: 0 18px; }
  .said { padding-left: 0; }
  .said > .face { width: 30px; height: 30px; margin: 0 10px 0 0; }
  .said[data-day]::before { margin-left: 0; }
  .said > :not(.face, .who) { clear: left; }
  .who { min-height: 30px; align-items: center; }
  .aside { padding-left: 0; }
  .made { margin-inline: 18px; }
  .player { flex-wrap: wrap; gap: 10px 14px; padding: 12px 18px calc(12px + env(safe-area-inset-bottom)); }
  .faces { order: -1; flex: 1 0 100%; padding: 4px; overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } html { scroll-behavior: auto; } }
@media print { .player, .sun svg { display: none; } body { padding: 0; } .said { break-inside: avoid; } }
`;

const SCRIPT = `(() => {
  const root = document.documentElement;
  const light = matchMedia("(prefers-color-scheme: light)");
  const paint = (on) => { if (on) root.dataset.theme = "light"; else root.removeAttribute("data-theme"); };
  paint(light.matches);
  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    const said = Array.from(document.querySelectorAll(".talk > [data-from]"));
    const faces = new Map(Array.from(document.querySelectorAll(".faces .face"), (el) => [el.dataset.id, el]));
    const { messages } = JSON.parse($("replay-data").textContent);
    const suns = Array.from(document.querySelectorAll(".sun")), at = $("at"), count = $("count"), speedBtn = $("speed");
    const lang = navigator.language;
    let day = "";
    for (const el of document.querySelectorAll("time")) {
      const date = new Date(el.dateTime);
      if (isNaN(date)) continue;
      const on = date.toLocaleDateString(lang, { dateStyle: "long" });
      el.title = date.toLocaleString(lang, { dateStyle: "full", timeStyle: "short" });
      el.textContent = el.dataset.show === "day" ? on : date.toLocaleTimeString(lang, { timeStyle: "short" });
      const message = el.closest("[data-from]");
      if (message && on !== day) message.dataset.day = day = on;
    }

    let shown = said.length, speed = 1, timer = 0;
    const show = (next, { arrive = false } = {}) => {
      shown = Math.max(0, Math.min(said.length, next));
      said.forEach((el, i) => { el.hidden = i >= shown; el.classList.toggle("is-new", arrive && i === shown - 1); });
      at.value = String(shown);
      count.textContent = shown + " / " + said.length;
      // Who was called has a part of a ring until the answer closes it.
      const called = new Set();
      let speaking = "";
      for (const m of messages.slice(0, shown)) {
        called.delete(speaking = m.sender);
        for (const id of [...m.to, ...m.mentions]) if (id !== m.sender) called.add(id);
      }
      for (const [id, el] of faces) {
        el.classList.toggle("is-speaking", id === speaking && shown < said.length + (timer ? 1 : 0));
        el.classList.toggle("is-called", id !== speaking && called.has(id));
      }
      if (!arrive || !shown) return;
      const el = said[shown - 1];
      el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.6 ? "start" : "nearest" });
      for (const sun of suns) { sun.classList.remove("is-ringing"); void sun.offsetWidth; sun.classList.add("is-ringing"); }
    };
    const say = () => { for (const sun of suns) sun.setAttribute("aria-label", timer ? "Pause" : "Play the conversation"); root.classList.toggle("is-playing", Boolean(timer)); };
    const stop = () => { clearTimeout(timer); timer = 0; say(); };
    // Longer messages stay longer, so that a person can read along.
    const step = () => {
      show(shown + 1, { arrive: true });
      if (shown >= said.length) { timer = setTimeout(() => { stop(); show(shown); }, 1200); return; }
      const read = Math.min(4200, 900 + (messages[shown - 1].body || "").length * 14);
      timer = setTimeout(step, read / speed);
    };
    const play = () => {
      if (timer) return stop();
      if (!said.length) return;
      if (shown >= said.length) show(0);
      timer = 1; say(); step();
    };
    for (const sun of suns) sun.addEventListener("click", play);
    at.addEventListener("input", () => { stop(); show(Number(at.value)); if (shown) said[shown - 1].scrollIntoView({ block: "nearest" }); });
    speedBtn.addEventListener("click", () => {
      speed = speed >= 4 ? 1 : speed * 2;
      speedBtn.textContent = speed + "\\u00d7";
      speedBtn.setAttribute("aria-label", "Speed " + speed + " times");
    });
    $("theme").addEventListener("click", () => paint(!root.dataset.theme));
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("button, a, input")) return;
      if (e.key === " ") { e.preventDefault(); play(); }
      else if (e.key === "ArrowRight") { stop(); show(shown + 1, { arrive: true }); }
      else if (e.key === "ArrowLeft") { stop(); show(shown - 1); }
    });
    show(said.length);
    say();
  });
})();`;

let style = '';
const styleOnce = () => (style ||= [
  rulesFor(read('app.css')),
  OWN_STYLE.trim(),
  `:root { --dragon: url("${dataUri('image/webp', 'dragon-dark.webp')}"); }`,
  `[data-theme="light"] { --dragon: url("${dataUri('image/webp', 'dragon-light.webp')}"); }`,
].join('\n'));

const logos = new Map();
/** The logo of an AI without a file next to it: the picture travels in the page. */
function face(agent) {
  const id = String(agent.id);
  const name = id === 'human' || agent.metadata?.teammate ? 'person' : emblemFor(agent) || 'bot';
  if (!logos.has(name)) {
    logos.set(name, iconSvg(name).replace(/href="\/assets\/([\w-]+\.svg)"/, (_, file) => `href="${dataUri('image/svg+xml', file)}"`));
  }
  return logos.get(name);
}

/** Buttons of the app do nothing in a file. A message number becomes a link, a file name text, a picture its address. */
const settle = (html, seqs) => html
  .replace(/<button[^>]*data-jump-seq="(\d+)"[^>]*>(#\d+)<\/button>/g, (_, seq, text) => (seqs.has(Number(seq)) ? `<a href="#m${seq}">${text}</a>` : text))
  .replace(/<button[^>]*class="md-file[^"]*"[^>]*>([\s\S]*?)<\/button>/g, '<span class="md-file">$1</span>')
  .replace(/<button[^>]*class="md-image-btn"[^>]*data-show-image="([^"]*)" data-image-alt="([^"]*)"[^>]*>[\s\S]*?<\/button>/g,
    (_, url, alt) => (/^https?:\/\//.test(url) ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${alt || url}</a>` : alt))
  .replace(/<button[\s\S]*?<\/button>/g, '');

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SUN = `<svg class="play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><svg class="pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>`;
const VERDICTS = { approved: 'Approved', changes_requested: 'Changes requested', rejected: 'Rejected' };

/**
 * @param {{ exported_at: string, hub_name: string, scope: string, agents: object[], messages: object[] }} data
 *   Exactly what the file may hold. Everything in it was redacted by the caller.
 * @param {{ title: string, people: object[] }} options `people` are the agents with their app, for the logos.
 */
export function renderReplay(data, { title, people }) {
  const { messages } = data;
  const known = new Map(people.map((agent) => [agent.id, agent]));
  const named = new Map(data.agents.map((agent) => [agent.id, agent.display_name]));
  const agentOf = (id) => known.get(id) || { id };
  const nameOf = (id) => {
    const name = named.get(id) || id;
    return name === id ? name.charAt(0).toUpperCase() + name.slice(1) : name;
  };
  const senders = new Map(messages.map((m) => [m.seq, m.sender]));
  const ids = [...new Set([...known.keys(), ...senders.values()])];
  const speakers = [...new Set(messages.flatMap((m) => [m.sender, ...m.to, ...m.mentions]))].filter((id) => !['system', 'all', 'here'].includes(id));

  const talk = messages.map((m, i) => {
    const time = `<time datetime="${esc(m.created_at)}">${esc(String(m.created_at).slice(11, 16))}</time>`;
    const from = `data-from="${esc(m.sender)}" id="m${Number(m.seq)}"`;
    if (m.sender === 'system') return `<div class="aside" ${from}>${esc(m.subject || m.body)} ${time}</div>`;
    const before = m.reply_to && messages[i - 1]?.seq !== m.reply_to ? senders.get(m.reply_to) : '';
    const verdict = m.kind === 'proposal' || m.proposal_status
      ? `<p class="verdict is-${esc(m.proposal_status || 'pending')}">${VERDICTS[m.proposal_status] || 'Waiting for a decision'}${m.proposal_decided_by ? ` by ${esc(nameOf(m.proposal_decided_by))}` : ''}${m.proposal_decision_note ? `. ${esc(m.proposal_decision_note)}` : ''}</p>` : '';
    return `<article class="said ${agentHueClass(m.sender)}" ${from}>
  <span class="face" aria-hidden="true">${face(agentOf(m.sender))}</span>
  <div class="who"><b>${esc(nameOf(m.sender))}</b><a href="#m${Number(m.seq)}">${time}</a>${before ? `<a href="#m${Number(m.reply_to)}">Answers ${esc(nameOf(before))}</a>` : ''}${m.ack_required ? `<span>Asked for a confirmation, ${m.acks.length} so far</span>` : ''}</div>
  ${m.subject ? `<h2>${esc(m.subject)}</h2>` : ''}<div class="msg-body">${settle(renderMarkdown(m.body, ids), senders)}</div>
  ${m.files.length ? `<ul class="files">${m.files.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}${verdict}
</article>`;
  }).join('\n');

  const css = styleOnce();
  const csp = `default-src 'none'; style-src 'sha256-${sha256(css)}'; script-src 'sha256-${sha256(SCRIPT)}'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  const mark = fs.readFileSync(new URL('./public/favicon.svg', import.meta.url), 'utf8').trim();
  const first = messages[0]?.created_at || data.exported_at;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(mark)}">
<title>${esc(title)}</title>
<style>${css}</style>
<script>${SCRIPT}</script>
</head>
<body>
<header class="cover">
  <div>
    <h1>${esc(data.scope)}</h1>
    <p>${plural(messages.length, 'message')}, <time data-show="day" datetime="${esc(first)}">${esc(first.slice(0, 10))}</time></p>
    <p>${speakers.slice(0, 12).map((id) => esc(nameOf(id))).join(', ')}</p>
  </div>
  <div class="painting"><button type="button" class="sun" aria-label="Play the conversation">${SUN}</button></div>
</header>
<main class="talk">
${talk || '<p class="nothing">Nobody has said anything here yet.</p>'}
</main>
<footer class="made"><a href="${HOME}" target="_blank" rel="noopener noreferrer">${mark.replace('<svg ', '<svg class="brand-mark" width="28" height="28" aria-hidden="true" ')}Made with Utazora</a><span>Known key and token formats were taken out.</span></footer>
<nav class="player" aria-label="Replay">
  <button type="button" class="sun" aria-label="Play the conversation">${SUN}</button>
  <div class="faces">${speakers.slice(0, 8).map((id) => `<span class="face ${agentHueClass(id)}" data-id="${esc(id)}" title="${esc(nameOf(id))}">${face(agentOf(id))}<svg class="turn" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.915"/><circle cx="18" cy="18" r="15.915"/></svg></span>`).join('')}</div>
  <input type="range" id="at" min="0" max="${messages.length}" value="${messages.length}" aria-label="Place in the conversation">
  <span id="count" class="count">${messages.length} / ${messages.length}</span>
  <button type="button" id="speed" class="plain" aria-label="Speed 1 times">1×</button>
  <button type="button" id="theme" class="plain" aria-label="Light or dark">${iconSvg('moon')}</button>
</nav>
<script id="replay-data" type="application/json">${embedJson(data)}</script>
</body>
</html>`;
}
