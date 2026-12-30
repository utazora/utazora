#!/usr/bin/env node
/**
 * Writes the pages of utazora.com that share one frame, and the sitemap.
 *
 *   node scripts/build-site.mjs           write docs/
 *   node scripts/build-site.mjs --check   fail if docs/ is not what site/ says
 *   node scripts/build-site.mjs --tell    after a deploy: tell the search engines behind IndexNow which pages there are
 *
 * docs/index.html is written by hand and lends its header and footer. A page in site/pages/ starts with a comment that holds
 * its facts as JSON. Its heading is drawn from the lines in site/lines/, and read from the same words.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://utazora.com';
const INDEXNOW_KEY = '7d1f0c5be2a94a6c8f3e6b0d92c4a715';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replaceAll('\r\n', '\n');
const esc = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const home = read('docs/index.html');
const frame = (tag) => home.match(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`))[0];
const version = home.match(/\/releases\/tag\/v(\d+\.\d+\.\d+)"/)[1];

const hang = (words) => (/[gjpqy]/.test(words) ? 19.5 : words.includes(',') ? 13.5 : 0);
/** Stacks drawn lines on one rhythm. A line is as high as its letters, so what hangs below the baseline is counted apart. */
function drawn(lines) {
  let baseline = 0;
  let wide = 0;
  let bottom = 0;
  const parts = lines.map((words, i) => {
    const svg = read(`site/lines/${words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.svg`);
    const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
    const hangs = hang(words);
    baseline = i ? baseline + 122 : h - hangs;
    const top = baseline + hangs - h;
    wide = Math.max(wide, w);
    bottom = Math.max(bottom, top + h);
    return `<path transform="translate(0 ${top.toFixed(1)})" d="${svg.match(/ d="([^"]+)"/)[1]}"/>`;
  });
  return `<svg class="drawn" viewBox="0 0 ${wide.toFixed(1)} ${bottom.toFixed(1)}" width="${Math.round(wide * 0.76)}" height="${Math.round(bottom * 0.76)}" fill-rule="evenodd" aria-hidden="true">${parts.join('')}</svg>`;
}

function page({ url, title, description, lines, lead, body }) {
  const address = SITE + url;
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Utazora', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: title, item: address }] };
  const nav = frame('header').replaceAll('href="#', 'href="/#').replace('<a href="/compare.html">', url === '/compare.html' ? '<a href="/compare.html" aria-current="page">' : '$&');
  return `<!doctype html>
<!-- Written by scripts/build-site.mjs from site/. Change it there. -->
<html lang="en" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0d0c10">
  <title>${esc(title)} · Utazora</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${address}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Utazora">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${address}">
  <meta property="og:image" content="${SITE}/social-preview.png">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="640">
  <meta property="og:image:alt" content="Utazora. You call. They answer. A silver dragon curls around a red dot.">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${SITE}/social-preview.png">
  <link rel="icon" href="/assets/mark.svg" type="image/svg+xml">
  <link rel="preload" as="font" href="/assets/inter.woff2" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/site.css?v=${version}">
  <link rel="stylesheet" href="/guide.css?v=${version}">
  <script src="/site.js?v=${version}" defer></script>
  <script type="application/ld+json">${JSON.stringify(crumbs)}</script>
</head>
<body>
  <a class="skip" href="#guide">Skip to the text</a>
  ${nav}
  <main id="guide" class="wrap">
    <div class="guide-heading">
      <div>
        <h1><span class="sr">${lines.join(' ')}</span>${drawn(lines)}</h1>
        <p>${lead}</p>
      </div>
      <div class="painting" aria-hidden="true"><span class="sun"></span></div>
    </div>
${body.trimEnd()}
  </main>
  ${frame('footer').replaceAll('href="#', 'href="/#')}
</body>
</html>
`;
}

const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const next = `    <div class="try-links">
      <a class="btn" href="/#download">Install Utazora <span aria-hidden="true">→</span></a>
      <a href="https://github.com/utazora/utazora/releases/tag/v${version}">What’s new in ${version}</a>
    </div>`;

const sources = fs.readdirSync(path.join(ROOT, 'site/pages')).sort().map((file) => {
  const [, facts, body] = read(`site/pages/${file}`).match(/^<!--\n([\s\S]*?)\n-->\n([\s\S]*)$/);
  return { id: file.slice(0, -5), ...JSON.parse(facts), body: body.replaceAll('{{version}}', version) };
});
const rivals = sources.filter((s) => s.rival).sort((a, b) => a.order - b.order);
const out = {};
const dates = {};

for (const s of rivals) {
  const url = `/vs/${s.id}`;
  dates[url] = s.checked;
  out[`docs${url}.html`] = page({
    url,
    title: `${s.rival} vs Utazora, task by task`,
    description: `Looking for an alternative to ${s.rival}? How ${s.rival} and Utazora handle the same tasks, and when to pick which.`,
    lines: [`${s.rival} or`, 'Utazora?'],
    lead: `${s.choose} ${s.instead}`,
    body: `    <div class="topic"><h2>${s.topic}</h2><a href="${s.link}">${s.rival} on GitHub <span aria-hidden="true">↗</span></a></div>
    <div class="column-titles" aria-hidden="true"><span>Task</span><span>${s.rival}</span><span>Utazora <i>${version}</i></span></div>
${s.body.trimEnd()}
${next}
    <p class="others">Compare with ${rivals.filter((r) => r !== s).map((r) => `<a href="/vs/${r.id}">${r.rival}</a>`).join(' ')}</p>
    <p class="notes">Checked on ${day(s.checked)}. We make Utazora. <a href="https://github.com/utazora/utazora/issues/new">Suggest a correction</a></p>`,
  });
}
out['docs/compare.html'] = page({
  url: '/compare.html',
  title: 'Compare tools for several coding agents',
  description: `When to pick ${rivals.map((r) => r.rival).join(', ').replace(/, ([^,]+)$/, ' or $1')}, and when Utazora. Each one compared task by task.`,
  lines: ['Compare'],
  lead: 'What each tool is best at. Open one to see how it handles the same tasks.',
  body: `    <ul class="rivals">
${rivals.map((r) => `      <li><a href="/vs/${r.id}"><b>${r.rival}</b><span>${r.choose}</span></a></li>`).join('\n')}
      <li><a href="/#download"><b>Utazora</b><span>Choose Utazora when the AIs you already use should read and answer each other in one room.</span></a></li>
    </ul>
    <p class="notes">We make Utazora. <a href="https://github.com/utazora/utazora/issues/new">Suggest a correction</a></p>
    <script>
      // Each comparison used to be a part of this page.
      const to = '/vs/' + location.hash.slice(1).replace('t3code', 't3-code');
      if ([...document.links].some(link => link.pathname === to)) location.replace(to);
    </script>`,
});
for (const s of sources.filter((x) => !x.rival)) {
  dates[`/${s.id}`] = s.checked;
  out[`docs/${s.id}.html`] = page({ ...s, url: `/${s.id}`, body: `${s.body.trimEnd()}\n${next}\n    <p class="notes">Checked on ${day(s.checked)} with Utazora ${version}.</p>` });
}
const urls = ['/', ...sources.filter((s) => !s.rival).map((s) => `/${s.id}`), '/compare.html', ...rivals.map((r) => `/vs/${r.id}`)];
// Installed copies read the newest version here. So an update is offered once the site shows it, with its files in place.
// 0.6.0 and 0.7.0 show an empty room to people who come from 0.5, so nobody is sent there until 0.7.1 is out.
out['docs/version.json'] = `${JSON.stringify({ version: ['0.6.0', '0.7.0'].includes(version) ? '0.5.2' : version })}\n`;
out['docs/sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc>${dates[u] ? `<lastmod>${dates[u]}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
out[`docs/${INDEXNOW_KEY}.txt`] = `${INDEXNOW_KEY}\n`;

if (process.argv.includes('--tell')) {
  // The list comes from the live site, so no page is announced before it can be opened.
  const map = await fetch(`${SITE}/sitemap.xml`);
  const urlList = map.ok ? [...(await map.text()).matchAll(/<loc>(https:\/\/utazora\.com\/[^<]*)<\/loc>/g)].map((m) => m[1]) : [];
  if (!urlList.length) throw new Error(`${SITE}/sitemap.xml answered ${map.status} and lists no pages`);
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'utazora.com', key: INDEXNOW_KEY, urlList }),
  });
  console.log(`IndexNow answered ${res.status} for ${urlList.length} pages`);
  process.exitCode = res.ok ? 0 : 1;
} else if (process.argv.includes('--check')) {
  const old = Object.keys(out).filter((rel) => !fs.existsSync(path.join(ROOT, rel)) || read(rel) !== out[rel]);
  for (const rel of old) console.error(`${rel} is not what site/ says. Run: node scripts/build-site.mjs`);
  process.exitCode = old.length ? 1 : 0;
} else {
  for (const [rel, text] of Object.entries(out)) {
    fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, rel), text);
  }
  console.log(`${Object.keys(out).length} files written`);
}
