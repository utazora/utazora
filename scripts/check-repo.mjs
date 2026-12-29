#!/usr/bin/env node
/**
 * Zero-dependency repository integrity check (runs in CI on every PR):
 *   1. Verifies local Markdown links and image paths across README, SECURITY, CHANGELOG, CONTRIBUTING, docs/.
 *   2. Verifies README.md internal #anchor links resolve to real headings.
 *   3. Verifies zero inline style= or on*= attributes in HTML shells (strict CSP).
 *   4. Verifies version parity across package.json, src/config.mjs, desktop/, mobile/, and pty/.
 *   5. Checks the public installer links and Docker examples against the advertised release.
 *   6. Checks that every language of the app has a README that tells as much as the English one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function stripAngleBrackets(text) {
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '<') depth += 1;
    else if (ch === '>' && depth > 0) depth -= 1;
    else if (depth === 0) out += ch;
  }
  return out;
}

function githubSlug(heading) {
  return stripAngleBrackets(heading)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-');
}

function collectMarkdownFiles() {
  const files = ['README.md', 'SECURITY.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md']
    .map((f) => path.join(ROOT, f))
    .filter((p) => fs.existsSync(p));
  files.push(...translatedReadmes().map((file) => path.join(ROOT, file)));
  const docsDir = path.join(ROOT, 'docs');
  if (fs.existsSync(docsDir)) {
    for (const ent of fs.readdirSync(docsDir, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.endsWith('.md')) files.push(path.join(docsDir, ent.name));
    }
  }
  return files;
}

/** One short README for each language of the app. The Chinese one keeps its old place, because other sites link to it. */
function translatedReadmes() {
  return fs.readdirSync(path.join(ROOT, 'src/public/assets/lang')).filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -5)).map((code) => (code === 'zh-CN' ? 'README.zh-CN.md' : `docs/readme/README.${code}.md`));
}

/** What the app can do is told in every language, and every README leads to the others. */
function checkTranslatedReadmes() {
  const rows = (text) => (text.match(/^\| /gm) || []).length;
  const table = (text) => rows(text.split(/^## /m).find((part) => rows(part)) || '');
  const english = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const files = translatedReadmes();
  // The owner wants both to stay, whatever a redesign takes away.
  for (const file of ['README.md', ...files]) {
    const text = fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file), 'utf8') : '';
    if (!/<img[^>]+src="https:\/\/api\.star-history\.com\/[^"]*utazora\/utazora/.test(text)) errors.push(`${file}: no star history graph`);
    if (!/<img[^>]+src="https:\/\/contrib\.rocks\/image\?repo=utazora\/utazora/.test(text)) errors.push(`${file}: no faces of the contributors`);
  }
  for (const file of files) {
    if (!fs.existsSync(path.join(ROOT, file))) { errors.push(`${file}: missing, the app has this language`); continue; }
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (table(text) !== table(english)) errors.push(`${file}: ${table(text)} rows in the first table, README.md has ${table(english)}`);
    if (!english.includes(`"./${file}"`)) errors.push(`README.md: no link to ${file}`);
    const lost = files.filter((other) => other !== file && !text.includes(`${path.basename(other)}"`));
    if (lost.length) errors.push(`${file}: no link to ${lost.join(', ')}`);
  }
}

function checkLinksAndAnchors() {
  const mdFiles = collectMarkdownFiles();
  for (const file of mdFiles) {
    const relFile = path.relative(ROOT, file);
    const raw = fs.readFileSync(file, 'utf8');
    // Strip fenced code blocks so example snippets aren't treated as live links
    const stripped = raw.replace(/```[\s\S]*?```/g, '');

    const headingSlugs = new Set();
    const slugCounts = new Map();
    for (const m of stripped.matchAll(/^#{1,6}\s+(.+)$/gm)) {
      const base = githubSlug(m[1]);
      const seen = slugCounts.get(base) || 0;
      slugCounts.set(base, seen + 1);
      headingSlugs.add(seen === 0 ? base : `${base}-${seen}`);
    }

    const targets = [];
    for (const m of stripped.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      targets.push(m[1]);
    }
    for (const m of stripped.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      targets.push(m[1]);
    }

    for (const rawTarget of targets) {
      if (!rawTarget || /^(?:https?:|mailto:|data:|sidecar:|file:)/i.test(rawTarget)) continue;
      if (rawTarget.startsWith('#')) {
        if (relFile === 'README.md') {
          const anchor = decodeURIComponent(rawTarget.slice(1)).toLowerCase();
          if (!headingSlugs.has(anchor)) {
            errors.push(`${relFile}: broken heading anchor "${rawTarget}"`);
          }
        }
        continue;
      }
      const [filePart] = rawTarget.split('#');
      if (!filePart) continue;
      const resolved = path.resolve(path.dirname(file), decodeURIComponent(filePart));
      if (!fs.existsSync(resolved)) {
        errors.push(`${relFile}: broken local path "${rawTarget}"`);
      }
    }
  }
}

function checkHtmlStrictCsp() {
  const htmlFiles = ['src/public/index.html', 'src/public/notice.html', 'mobile/welcome/index.html', 'desktop/welcome/index.html', 'docs/index.html', 'docs/404.html', 'docs/compare.html', 'docs/phone.html', 'docs/claude-code-and-codex.html', 'docs/vs/orca.html'];
  for (const rel of htmlFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const html = fs.readFileSync(full, 'utf8');
    if (/\sstyle=/i.test(html)) errors.push(`${rel}: inline style= attribute violates strict CSP`);
    if (/\son[a-z]+=/i.test(html)) errors.push(`${rel}: inline on*= event handler violates strict CSP`);
  }
}

function checkCssVariables() {
  const cssFiles = [
    'src/public/assets/app.css',
    'desktop/welcome/startup.css',
    'mobile/welcome/welcome.css',
    'docs/site.css',
    ['docs/guide.css', 'docs/site.css'],
  ];
  for (const file of cssFiles) {
    const [rel, base] = [file].flat(); // the second one is loaded before it
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const css = fs.readFileSync(full, 'utf8');
    // A bracket lost in a merge puts everything after it inside another rule, and nothing else notices.
    let depth = 0;
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, (c) => (c.startsWith('/* ===') ? '§' : '') + c.replace(/[^\n]/g, '')).replace(/"[^"\n]*"/g, '""');
    for (const [i, line] of bare.split('\n').entries()) {
      if (line.startsWith('§') && depth) { errors.push(`${rel}:${i + 1} a section starts inside another rule: a closing bracket is missing above it`); break; }
      for (const c of line) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
      if (depth < 0) { errors.push(`${rel}:${i + 1} has a closing bracket too many`); break; }
    }
    if (depth > 0) errors.push(`${rel} ends with ${depth} open brackets`);
    const defs = new Set([...(base ? fs.readFileSync(path.join(ROOT, base), 'utf8') + css : css).matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)(?:,[^)]+)?\)/gi)) {
      const name = m[1];
      if (!defs.has(name)) {
        const line = css.slice(0, m.index).split('\n').length;
        errors.push(`${rel}:${line}: undefined CSS custom property ${name}`);
      }
    }
  }
}

function checkVersionParity() {
  const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const cfgMatch = fs.readFileSync(path.join(ROOT, 'src/config.mjs'), 'utf8').match(/export const VERSION = '([^']+)'/);
  const cfgVer = cfgMatch ? cfgMatch[1] : null;
  const deskTauri = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop/tauri.conf.json'), 'utf8')).version;
  const deskCargo = fs.readFileSync(path.join(ROOT, 'desktop/Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const mobTauri = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/tauri.conf.json'), 'utf8')).version;
  const mobCargo = fs.readFileSync(path.join(ROOT, 'mobile/Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const ptyCargo = fs.readFileSync(path.join(ROOT, 'pty/Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];

  const versions = {
    'package.json': pkgVer,
    'src/config.mjs': cfgVer,
    'desktop/tauri.conf.json': deskTauri,
    'desktop/Cargo.toml': deskCargo,
    'mobile/tauri.conf.json': mobTauri,
    'mobile/Cargo.toml': mobCargo,
    'pty/Cargo.toml': ptyCargo,
  };
  // Android refuses a lower number than the one it has, and 5.1.0 was 5001000. So this one has its own count.
  const [major, minor, patch] = pkgVer.split('.').map(Number);
  const code = 10_000_000 + major * 1_000_000 + minor * 1000 + patch;
  const mobCode = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/tauri.conf.json'), 'utf8')).bundle.android?.versionCode;
  if (mobCode !== code) errors.push(`mobile/tauri.conf.json: versionCode is ${mobCode}, expected ${code}`);
  for (const [k, v] of Object.entries(versions)) {
    if (v !== pkgVer) errors.push(`Version mismatch: ${k} is "${v}", expected "${pkgVer}"`);
  }
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  if (!new RegExp(`^## \\[${pkgVer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'm').test(changelog)) {
    errors.push(`CHANGELOG.md: missing "## [${pkgVer}]" section matching package.json version`);
  }
}

// A release can be staged in package.json while the site still serves the previous build.
// Keep normal CI offline. After publishing, --published also checks GitHub's actual assets.
async function checkDownloads() {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const repo = 'utazora/utazora';
  const releases = `https://github.com/${repo}/releases`;
  const home = read('docs/index.html');
  const tag = home.match(/\/releases\/tag\/(v\d+\.\d+\.\d+)"/)?.[1];
  if (!tag) {
    errors.push('docs/index.html: missing release tag');
    return;
  }
  const version = tag.slice(1);
  const links = [...home.matchAll(/href="([^"]+\/releases\/download\/[^"]+)"/g)].map(m => m[1]);
  const files = ['x64-setup.exe', 'x64_en-US.msi', 'universal.dmg', 'amd64.deb', 'amd64.AppImage']
    .map(suffix => `Utazora_${version}_${suffix}`).concat('SHA256SUMS.txt');
  const expected = files.map(file => `${releases}/download/${tag}/${file}`);
  if (links.length !== expected.length || expected.some(url => !links.includes(url))) {
    errors.push(`docs/index.html: expected all five ${tag} installers and their checksums exactly once`);
  }
  for (const file of ['docs/index.html', 'docs/vs/orca.html', 'README.md']) {
    const content = read(file);
    // Only the current announcement and download links matter in the README.
    const current = file.endsWith('.md')
      ? content.split(/\r?\n/).filter(line => /\[(?:New in |Download v|version \d)/.test(line)).join('\n')
      : content;
    const tags = [...current.matchAll(/(?:href="|\]\()([^"\s)]+\/releases\/tag\/[^"\s)]+)/g)]
      .map(m => m[1]).filter(url => url.includes(`/${repo}/releases/tag/`));
    if (!tags.length || tags.some(url => url !== `${releases}/tag/${tag}`)) {
      errors.push(`${file}: expected release link for ${tag}`);
    }
  }
  for (const file of ['docs/index.html', 'README.md']) {
    const images = read(file).split(/[\s`'"]+/).filter(word => word.includes(`/${repo}:`));
    if (!images.length || images.some(image => image !== `ghcr.io/${repo}:${version}`)) {
      errors.push(`${file}: expected the Docker image for ${version}`);
    }
  }
  if (!process.argv.includes('--published')) return;
  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=30`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`GitHub release lookup failed (HTTP ${response.status})`);
  const release = (await response.json()).find(r => r.tag_name === tag);
  if (!release) return void errors.push(`GitHub has no public release ${tag}`);
  const assets = new Set(release.assets.filter(a => a.state === 'uploaded' && a.size > 0).map(a => a.browser_download_url));
  for (const url of links) {
    if (!assets.has(url)) errors.push(`docs/index.html: not in the release: ${url}`);
  }
}

/** The pages of the site are written by a script, and every link inside the site leads somewhere. */
function checkSite() {
  const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-site.mjs'), '--check'], { encoding: 'utf8' });
  if (built.status) errors.push(...built.stderr.trim().split('\n'));
  const docs = path.join(ROOT, 'docs');
  const home = fs.readFileSync(path.join(docs, 'index.html'), 'utf8');
  for (const name of fs.readdirSync(docs, { recursive: true }).filter((n) => n.endsWith('.html'))) {
    for (const [, target, anchor] of fs.readFileSync(path.join(docs, name), 'utf8').matchAll(/(?:href|src|srcset)="\/([^"#?]*)[^"#]*(?:#([^"]*))?"/g)) {
      if (target && !fs.existsSync(path.join(docs, target)) && !fs.existsSync(path.join(docs, `${target}.html`))) errors.push(`docs/${name}: /${target} is not there`);
      if (!target && anchor && !home.includes(`id="${anchor}"`)) errors.push(`docs/${name}: the first page has no #${anchor}`);
    }
  }
}

checkSite();
checkLinksAndAnchors();
checkTranslatedReadmes();
checkHtmlStrictCsp();
checkCssVariables();
checkVersionParity();
await checkDownloads();

if (errors.length) {
  console.error(`Repository integrity check FAILED (${errors.length} issue(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('Repository integrity check OK (links, README anchors, strict CSP HTML, CSS tokens, 7-file version parity, downloads).');
