// Collects every text the app shows and compares it with the dictionaries in src/public/assets/lang.
//   node scripts/languages.mjs            what each language still lacks; also writes lang/ready.js, the languages Settings offers
//   node scripts/languages.mjs ja         the missing texts of one language, as JSON to fill in
//   node scripts/languages.mjs --keys     every text
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { INLINE, LANGUAGES, oneLine } from '../src/public/assets/i18n.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'public');
const STRING = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const LITERAL = new Set(['script', 'style', 'svg', 'code', 'pre', 'kbd', 'textarea']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', middot: '·', hellip: '…', times: '×', rarr: '→', larr: '←', mdash: '—', ndash: '–', '#39': "'" };
const decode = (text) => text.replace(/&(#?\w+);/g, (all, name) => ENTITIES[name] ?? all);
const unquote = (literal) => Function(`return ${literal}`)();

/** The texts of t(), tn() and plural() in one source file. A text that is put together at run time cannot be translated. */
export function textsInCode(code, file = '') {
  const found = [], bad = [];
  for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.$])t\(\s*(${STRING}|[^\s])`, 'g'))) {
    if (m[1].length > 1) found.push(unquote(m[1]));
    else if (m[1] !== ')') bad.push(`${file}: t(${code.slice(m.index + 2, m.index + 60).split('\n')[0]}`);
  }
  for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.$])tn\([^'"\`\n]*?,\s*(${STRING}),\s*(${STRING})`, 'g'))) found.push(`${unquote(m[1])}|${unquote(m[2])}`);
  for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.$])plural\([^'"\`\n]*?,\s*(${STRING})(?:,\s*(${STRING}))?\s*\)`, 'g'))) {
    const one = unquote(m[1]);
    found.push(`{n} ${one}|{n} ${m[2] ? unquote(m[2]) : `${one}s`}`);
  }
  return { found, bad };
}

/** Takes out until nothing is left to take out, so what stands around a piece cannot become a new one. */
const without = (text, pattern) => {
  for (let before = ''; before !== text;) { before = text; text = text.replace(pattern, ''); }
  return text;
};

/** The same texts as translatePage() in i18n.js looks up, read from the file. */
export function textsInPage(html) {
  const found = [];
  const body = without(html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')), /<!--[\s\S]*?-->/g);
  const root = { tag: 'body', kids: [], attrs: '' };
  const open = [root];
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g)) {
    const top = open.at(-1);
    if (m[4] !== undefined) { top.kids.push({ text: m[4], from: m.index, to: m.index + m[0].length }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { while (open.length > 1 && open.at(-1).tag !== tag) open.pop(); open.at(-1).inner[1] = m.index; if (open.length > 1) open.pop(); continue; }
    if (tag === 'body') continue;
    const node = { tag, attrs: m[3], kids: [], inner: [m.index + m[0].length, 0] };
    top.kids.push(node);
    for (const a of m[3].matchAll(/\s(title|aria-label|placeholder|alt)="([^"]*)"/g)) if (oneLine(a[2]) && !a[2].includes('&#10;')) found.push(oneLine(decode(a[2]))); // an example with several lines is no text
    if (!VOID.has(tag) && !m[3].endsWith('/')) open.push(node);
  }
  const walk = (node) => {
    if (LITERAL.has(node.tag) || /translate="no"/.test(node.attrs)) return;
    const texts = node.kids.filter((kid) => kid.text !== undefined && oneLine(kid.text));
    const tags = node.kids.filter((kid) => kid.tag);
    if (texts.length && tags.length && tags.every((kid) => INLINE.has(kid.tag.toUpperCase()) && !/\sdata-icon=/.test(kid.attrs))) found.push(oneLine(body.slice(...node.inner).replace(/&(?!amp;|lt;|gt;|nbsp;)#?\w+;/g, decode))); // as innerHTML writes it
    else { for (const kid of texts) found.push(oneLine(decode(kid.text))); tags.forEach(walk); }
  };
  walk(root);
  return found.filter((text) => /\p{L}{2}/u.test(without(text, /<(code|kbd)>.*?<\/\1>|<[^>]+>/g)));
}

export function everyText() {
  const texts = new Set(['index.html', 'notice.html'].flatMap((name) => textsInPage(fs.readFileSync(path.join(ROOT, name), 'utf8'))));
  const bad = [];
  for (const file of fs.readdirSync(path.join(ROOT, 'assets')).filter((name) => name.endsWith('.js') && name !== 'i18n.js')) {
    const got = textsInCode(fs.readFileSync(path.join(ROOT, 'assets', file), 'utf8'), file);
    got.found.forEach((text) => texts.add(text));
    bad.push(...got.bad);
  }
  return { texts: [...texts].sort(), bad };
}

const parts = (text) => [...String(text).matchAll(/\{\w+\}|<\/?[a-z][^>]*>/g)].map((m) => m[0]).sort().join(' ');
/** A straight quote or a stray < that English does not have would end a tooltip or start a tag. */
const breaksHtml = (value, key) => ['"', '<'].some((sign) => without(String(value), /<[^>]+>/g).includes(sign) && !without(key, /<[^>]+>/g).includes(sign));
/** What is wrong with one dictionary: texts it lacks, texts the app no longer has, and values or tags that got lost. */
export function checkWords(code, words, texts) {
  const known = new Set(texts);
  const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  const broken = [];
  for (const [key, value] of Object.entries(words)) {
    if (!known.has(key)) continue;
    if (key.includes('|') && typeof value === 'object') {
      const [, many] = key.split('|');
      if (needed.some((form) => typeof value[form] !== 'string')) broken.push(`${key}: needs ${needed.join(', ')}`);
      else if (parts(value.other) !== parts(many) || Object.values(value).some((form) => breaksHtml(form, key))) broken.push(key);
    } else if (typeof value !== 'string' || !value.trim() || parts(value) !== parts(key) || breaksHtml(value, key)) broken.push(key);
  }
  return { missing: texts.filter((text) => !(text in words)), old: Object.keys(words).filter((key) => !known.has(key)), broken };
}
export const readWords = (code) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'lang', `${code}.json`), 'utf8')); } catch (err) { if (err.code === 'ENOENT') return {}; throw err; } };

/** English and every language whose dictionary has words in it. */
export const readyLanguages = () => LANGUAGES.map(([code]) => code).filter((code) => code === 'en' || Object.keys(readWords(code)).length);
function writeReady() {
  const file = path.join(ROOT, 'assets', 'lang', 'ready.js');
  const text = `// Written by \`node scripts/languages.mjs\`: the languages that have a dictionary, so Settings can offer them.\nexport const READY = ${JSON.stringify(readyLanguages()).replaceAll('"', "'").replaceAll(',', ', ')};\n`;
  let before = '';
  try { before = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n'); } catch { /* not there yet */ }
  if (before !== text) fs.writeFileSync(file, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { texts, bad } = everyText();
  const [what] = process.argv.slice(2);
  if (what === '--keys') console.log(JSON.stringify(texts, null, 1));
  else if (what) console.log(JSON.stringify(Object.fromEntries(checkWords(what, readWords(what), texts).missing.map((text) => [text, text.includes('|') ? {} : ''])), null, 1));
  else {
    writeReady();
    console.log(`${texts.length} texts`);
    for (const line of bad) console.log(`cannot translate ${line}`);
    for (const [code, name] of LANGUAGES.slice(1)) {
      const { missing, old, broken } = checkWords(code, readWords(code), texts);
      console.log(`${code.padEnd(6)} ${name}: ${texts.length - missing.length} done, ${missing.length} missing, ${old.length} unused, ${broken.length} broken${broken.length ? `\n  ${broken.join('\n  ')}` : ''}`);
    }
  }
}
