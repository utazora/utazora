// How a reply looks: Markdown, code colours, file chips, pictures and diagrams. All of it is built from text nobody has checked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';
import { diagramSvg } from '../src/public/assets/diagrams.js';
import { highlight, highlightDiff, highlightLines, languageOfFile } from '../src/public/assets/highlight.js';
import { allowImage, previewText, renderCodeBlock, renderMarkdown, setBlockOpen } from '../src/public/assets/markdown.js';
import { parseDiffLines } from '../src/public/assets/kitchen.js';
import { renderDiffDrawer } from '../src/public/assets/diff-drawer.js';
import { threadRow } from '../src/public/assets/thread-library.js';
import { createHubServer } from '../src/server.mjs';
import { Keychain, memoryBackend } from '../src/runners/keychain.mjs';

const TAGS = new Set(('p br hr h2 h3 h4 h5 h6 blockquote ul ol li span strong em del code pre div button a table thead tbody tr th td ' +
  'svg path rect circle text').split(' '));
const VOID = new Set(['br', 'hr', 'path', 'rect', 'circle']);
const ATTRS = new Set(('class type href target rel title start colspan hidden role aria-label aria-hidden aria-expanded aria-pressed data-open-file data-jump-seq ' +
  'data-copy-code data-block data-info data-code-more data-diagram-source data-show-image data-image-alt viewBox width height d x y rx r cx cy focusable').split(' '));

/** Reads HTML more strictly than any browser: every tag known, closed in order, every attribute known and quoted. */
function checkHtml(html) {
  const open = [], tag = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-zA-Z-]+(?:="[^"<>]*")?)*)\s*(\/?)>/y;
  for (let i = 0; i < html.length;) {
    const next = html.indexOf('<', i), end = next < 0 ? html.length : next;
    assert.ok(!html.slice(i, end).includes('>'), `loose > in ${html.slice(i, end).slice(0, 80)}`);
    if (next < 0) break;
    tag.lastIndex = next;
    const m = tag.exec(html);
    assert.ok(m, `broken tag at ${html.slice(next, next + 120)}`);
    const [, close, name, attrs, self] = m;
    if (close) assert.equal(open.pop(), name, `closed out of order near ${html.slice(Math.max(0, next - 80), next + 20)}`);
    else {
      const inIcon = open.includes('svg') || name === 'svg';
      assert.ok(TAGS.has(name) || inIcon, `unknown tag <${name}>`);
      for (const [, key, value = ''] of attrs.matchAll(/\s+([a-zA-Z-]+)(?:="([^"]*)")?/g)) {
        assert.ok(ATTRS.has(key) || (inIcon && /^(?:fill|stroke|stroke-[a-z]+|points|x1|x2|y1|y2|ry)$/.test(key)), `unknown attribute ${key}`);
        if (key === 'href') assert.match(value, /^(?:https?:\/\/|mailto:)/i);
      }
      if (!self && !VOID.has(name)) open.push(name);
    }
    i = tag.lastIndex;
  }
  assert.deepEqual(open, [], 'every tag is closed');
}
const words = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').split(/<[^>]*>/).join('').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const md = (text, agents = ['claude']) => { const html = renderMarkdown(text, agents); checkHtml(html); return html; };

test('lists nest, keep their kind and count on', () => {
  assert.equal(md('1. one\n   - a\n   - b\n2. two\n3. three'), '<ol><li>one<ul><li>a</li><li>b</li></ul></li><li>two</li><li>three</li></ol>');
  assert.equal(md('- a\n  - b\n    - c\n- d'), '<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>');
  assert.equal(md('- a\n  1. x\n  2. y\n- b'), '<ul><li>a<ol><li>x</li><li>y</li></ol></li><li>b</li></ul>');
  assert.match(md('1. one\n\n```sh\nls\n```\n\n2. two'), /<\/ol><div class="code-block-wrap"[\s\S]*<ol start="2"><li>two/, 'code between two points does not start the count again');
  assert.match(md('1. one\n   ```js\n   go();\n   ```\n2. two'), /^<ol><li>one<div class="code-block-wrap"[\s\S]*<\/div><\/li><li>two<\/li><\/ol>$/, 'code can stand inside a point');
  assert.match(md('1. **A**\n\n   More text.\n\n2. **B**'), /^<ol class="md-loose"><li><p><strong>A<\/strong><\/p><p>More text\.<\/p><\/li><li><p><strong>B<\/strong><\/p><\/li><\/ol>$/);
  assert.match(md('- [ ] a\n- [x] b\n  - c'), /<li class="md-task"><span class="md-check"[^>]*><\/span>[\s\S]*<li class="md-task is-done">[\s\S]*<ul><li>c<\/li><\/ul>/);
  assert.equal(md('It was 2024.\nTrue'), '<p>It was 2024.<br />True</p>');
});

test('headings, quotes, tables and marks read like Markdown', () => {
  assert.equal(md('# a\n## b\n### c\n#### d\n##### e\n###### f'), '<h2>a</h2><h3>b</h3><h4>c</h4><h5>d</h5><h6>e</h6><h6>f</h6>');
  assert.equal(md('> one\n>\n> two\n> - x'), '<blockquote><p>one</p><p>two</p><ul><li>x</li></ul></blockquote>');
  assert.match(md('> [!WARNING]\n> careful'), /<blockquote class="is-warning"><p class="md-note">Warning<\/p><p>careful<\/p>/);
  const table = md('| a | b |\n|:-:|--:|\n| `x | y` | 1<br>2 |\n| c \\| d |\n| <img src=x onerror=1> | 2 | 3 |');
  assert.match(table, /<th class="is-center">a<\/th><th class="is-right">b<\/th>/);
  assert.match(table, /<td class="is-center"><code>x \| y<\/code><\/td><td class="is-right">1<br \/>2<\/td>/);
  assert.match(table, /c \| d<\/td><td colspan="1"><\/td>/);
  assert.equal(md('Use ``a ` b`` and ***both*** ~~gone~~, snake_case_name, 5*3*2'), '<p>Use <code>a ` b</code> and <em><strong>both</strong></em> <del>gone</del>, snake_case_name, 5*3*2</p>');
  assert.equal(md('**「重要」**は'), '<p><strong>「重要」</strong>は</p>', 'text without spaces around the marks');
  assert.match(md('See https://a.example/x_(y)), ok'), /href="https:\/\/a\.example\/x_\(y\)"[^>]*>https:\/\/a\.example\/x_\(y\)<\/a>\), ok/);
});

test('hostile text cannot leave its place', () => {
  for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example/x.js', '\\\\evil\\x.js', 'file://evil/x.js', ' javascript:x']) {
    const html = md(`[a](${url}) <${url}> ![b](${url})`);
    assert.doesNotMatch(html, /<a |data-open-file|data-show-image/, url);
  }
  assert.match(md('[a](https://x.example/"onmouseover="alert(1))'), /href="https:\/\/x\.example\/&quot;onmouseover=&quot;alert\(1\)"/);
  // Pieces of everything the reader knows, thrown together. The result must always be whole HTML.
  const parts = ['**', '*', '_', '~~', '`', '``', '```', '```js\n', '~~~', '\n', '\n\n', '    ', '\t', '- ', '1. ', '3) ', '> ', '> [!NOTE]\n', '# ', '#### ', '| a | b |\n', '|---|:-:|\n', '|', '---\n',
    '[', ']', '(', ')', '![', '](https://x.example/a.png)', '](src/a.js:3)', '](javascript:1)', '<', '>', '"', "'", '&', '&lt;', '&quot;', '<script>', '</p>', '<br>', '<img src=x onerror=1>', '" onclick="x', '\\', 'src/app.js:42',
    'https://x.example/?a=1&b="', '<https://y.example>', '@claude', '#42', '[x] ', 'word', ' ', 'あ', '```mermaid\ngraph TD\nA["<b>"]-->|"\' onload=1"|B\n```\n', '\u0000', '\u2028', '=====\n', ':', '`a.js`', 'title="x'];
  let seed = 7;
  const random = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let round = 0; round < 4000; round++) {
    const text = Array.from({ length: 1 + random(22) }, () => parts[random(parts.length)]).join('');
    try { md(text); } catch (err) { throw new Error(`${JSON.stringify(text)}: ${err.message}`); }
    assert.doesNotMatch(previewText(text), /\n/);
  }
});

test('long and hostile messages are drawn quickly', () => {
  const size = 200_000, fill = (s) => s.repeat(Math.ceil(size / s.length)).slice(0, size);
  const time = (text) => { const t = performance.now(); renderMarkdown(text, ['claude']); previewText(text); return performance.now() - t; };
  const normal = fill('## Plan\n\nThis **is** a `normal` reply about src/app.js:42 with [a link](https://example.com/x), @claude and #42. It goes on for a while.\n\n1. One\n   - nested *item*\n2. Two\n\n| a | b |\n|---|---|\n| 1 | `2` |\n\n```js\nconst a = 1; // hi\n```\n\n> quote\n\n');
  // The shared Macs on GitHub are at times several times slower than a computer somebody works on.
  assert.ok(Math.min(...Array.from({ length: 5 }, () => time(normal))) < (process.env.CI ? 1000 : 300), 'a 200 KB reply');
  const slow = {
    'open brackets': fill('['), 'nested brackets': '['.repeat(10_000) + 'x' + ']'.repeat(10_000), 'half links': fill('[a](https://example.com/'), 'half pictures': fill('!['), marks: fill('*a_b~~c**d'), ticks: Array.from({ length: 600 }, (_, i) => `${'`'.repeat(i + 1)}a`).join(' '),
    'open fence': `\`\`\`js\n${fill('let a = "1;\n')}`, fences: fill('```js\n'), 'fences of all sizes': Array.from({ length: 600 }, (_, i) => '`'.repeat(602 - i)).join('\n'), 'late fences': fill('a ```js\n'),
    quotes: fill('> '), 'deep list': Array.from({ length: 600 }, (_, i) => `${' '.repeat(i * 2)}- a`).join('\n'), list: fill('- a\n'), 'wide table': `${'|a'.repeat(2000)}\n${'|-'.repeat(2000)}\n${fill('|b\n')}`,
    urls: fill('https://a.b/'), brackets: `https://a.b/${fill('(')}`, closing: `https://a.b/${fill(')')}`, paths: fill('a/b.js:1 '), dots: fill('a.b.c/'), escapes: fill('\\'), 'blank lines': `- a\n${fill('\n')}b`, rules: fill('-'), hashes: `# ${fill('# ')}`,
  };
  for (const [name, text] of Object.entries(slow)) assert.ok(time(text) < 1500, `${name} took too long`);
});

test('code keeps its exact text, gets colours and folds when it is long', () => {
  const code = 'const a = `x ${b} </code>`; // "hi" & <b>\n';
  for (const lang of ['js', 'tsx', 'python', 'json', 'html', 'css', 'bash', 'powershell', 'rust', 'go', 'java', 'cs', 'c', 'cpp', 'sql', 'yaml', 'toml', 'md', 'diff', 'nonsense', '']) {
    checkHtml(highlight(code, lang));
    assert.equal(words(highlight(code, lang)), code, lang);
    assert.equal(highlightLines(code, lang).map(words).join('\n'), code, lang);
  }
  assert.match(highlight('return "x"; // y', 'ts'), /^<span class="hl-k">return<\/span> <span class="hl-s">&quot;x&quot;<\/span>; <span class="hl-c">\/\/ y<\/span>$/);
  for (const [name, text] of Object.entries({ tsx: 'a-', bash: '"\\', cs: '"', md: '[', js: '/', html: '<a ', python: '"""', yaml: '- a: ', sql: "'" })) {
    const t = performance.now();
    highlight(text.repeat(30_000), name);
    assert.ok(performance.now() - t < 1500, name);
  }
  const long = Array.from({ length: 240 }, (_, i) => `let a${i} = ${i};`).join('\n'), folded = md(`\`\`\`js\n${long}\n\`\`\``);
  assert.match(folded, /aria-expanded="false">Show all 240 lines<\/button>/);
  assert.equal(words(/<pre><code>([\s\S]*)<\/code>/.exec(folded)[1]), long, 'Copy still takes all of it');
  const key = /data-block="(\w+)"/.exec(folded)[1];
  setBlockOpen(key, true);
  assert.match(md(`\`\`\`js\n${long}\n\`\`\``), /aria-expanded="true">Show fewer lines/);
  assert.match(md(`\`\`\`js\n${long}\nmore();`), /Show fewer lines/, 'it stays open while the rest is still being written');
  setBlockOpen(key, false);
  assert.match(renderCodeBlock('12:20:src/a.ts', 'let a;'), /<span>TypeScript<\/span><button type="button" class="md-file" data-open-file="src\/a\.ts:12"/);
});

test('changes are coloured as whole code and keep their signs', () => {
  const patch = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', '@@ -1,3 +1,3 @@', ' /* a', '-old "x', '+new <b>', ' */ let y = 1;'].join('\n');
  const parsed = parseDiffLines(patch, 'a.js'), html = highlightDiff(parsed);
  assert.deepEqual(html.slice(0, 4), [null, null, null, null]);
  assert.deepEqual(html.slice(4).map(words), parsed.slice(4).map((l) => l.text));
  assert.match(html[5], /^<span class="diff-sign">-<\/span><span class="hl-c">old &quot;x<\/span>$/, 'inside the comment that started above it');
  assert.match(html[7], /<span class="hl-k">let<\/span>/);
  assert.equal(languageOfFile('src/x.PY'), 'py');
  const drawer = renderDiffDrawer({ status: { branch: 'x', files: [] }, diffData: { diff: patch, files: [{ path: 'a.js', rawDiff: patch }] }, activeFilePath: 'a.js', scope: 'all', viewMode: 'split' });
  assert.match(drawer, /<span class="hl-k">let<\/span>/);
  assert.doesNotMatch(drawer, /<b>/);
});

test('files become chips that open, and names that only look like files do not', () => {
  const opens = (text) => [...md(text).matchAll(/data-open-file="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(opens('See src/app.js:42, `lib/x.py`, (a/b.ts:3:9), `package.json` and app.js:7.'), ['src/app.js:42', 'lib/x.py', 'a/b.ts:3', 'package.json', 'app.js:7']);
  assert.deepEqual(opens('[the file](src/a.js#L42) [b](file:///C:/x/b%20c.js) [c](/abs/x.js:7)'), ['src/a.js:42', 'C:/x/b c.js', '/abs/x.js:7']);
  assert.deepEqual(opens('Node.js, `console.log`, `res.json`, and/or, 1.5/2, github.com/a/b.js, e.g. this, https://x.example/src/a.js, \\\\pc\\share\\a.js'), []);
});

test('pictures from other sites wait for the reader', () => {
  const url = 'https://pics.example/a.png?x=1&y="2', text = `![A "cake"](${url})`, before = md(text);
  assert.match(before, /<button type="button" class="md-image-btn" data-show-image="https:\/\/pics\.example\/a\.png\?x=1&amp;y=&quot;2"[\s\S]*<span>Show image from pics\.example<\/span>/);
  assert.doesNotMatch(before, /<img|<iframe|\ssrc=/);
  assert.match(md('![x](https://good.example@evil.example/a.png)'), /Show image from evil\.example</, 'the name is the site that is really asked');
  allowImage(url);
  const after = renderMarkdown(text);
  assert.match(after, /<iframe class="md-image-frame" sandbox="allow-same-origin" src="\/api\/remote-image\?url=https%3A%2F%2Fpics\.example%2Fa\.png%3Fx%3D1%26y%3D%222"/);
  assert.doesNotMatch(after, /<img/);
});

test('flow charts and sequence diagrams are drawn, everything else stays as its source', () => {
  const flow = '```mermaid\nflowchart TD\n  A["Start <b>x</b>"] --> B{OK?}\n  B -->|yes| C([Done])\n  B -- no --> A\n  subgraph g [Group]\n    C --> D[(Data)]\n  end\n```';
  const html = md(flow);
  assert.match(html, /<span>Diagram<\/span><button[^>]*data-diagram-source aria-pressed="false">Show source<\/button>/);
  for (const label of ['Start x', 'OK?', 'yes', 'no', 'Done', 'Group', 'Data']) assert.ok(html.includes(`>${label}</text>`), label);
  assert.match(html, /<pre hidden><code>flowchart TD\n  A\[&quot;Start/, 'the source is there for Copy');
  assert.match(md('```mermaid\nsequenceDiagram\n  participant A as Alice\n  A->>+B: Hi <img>\n  B-->>-A: Yo\n  loop every day\n    A-)B: Ping\n  end\n  Note over A,B: End\n```'), /aria-label="Sequence diagram with 2 participants"[\s\S]*>Hi &lt;img&gt;<\/text>/);
  for (const source of ['pie title Pets\n "Dogs" : 3', 'flowchart TD\n A -->', 'flowchart TD\n A[open --> B', 'graph TD\n A@{ shape: cloud } --> B', 'sequenceDiagram\n what is this', 'sequenceDiagram\n loop x\n A->>B: y', 'classDiagram\n A <|-- B', '', 'graph TD']) {
    assert.equal(diagramSvg(source), null, source);
  }
  assert.match(md('```mermaid\npie title Pets\n```'), /<span>Diagram source<\/span>|<pre><code>pie title Pets<\/code><\/pre>/);
  assert.doesNotMatch(md('```mermaid\nflowchart TD\n A --> B'), /<svg class="dg/, 'not before it is finished');
});

test('boxes of a flow chart never cover each other and every arrow stays on the picture', () => {
  let seed = 3;
  const random = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const wrap = [['[', ']'], ['(', ')'], ['{', '}'], ['([', '])'], ['[[', ']]'], ['{{', '}}'], ['[(', ')]']];
  let drawn = 0;
  for (let round = 0; round < 120; round++) {
    const n = 2 + random(14), dir = ['TD', 'LR', 'BT', 'RL'][random(4)], lines = [`flowchart ${dir}`];
    for (let i = 0; i < n; i++) { const [a, b] = wrap[random(wrap.length)]; lines.push(`n${i}${a}${'Word '.repeat(1 + random(6)).trim()}${b}`); }
    for (let i = 0; i < n + random(6); i++) lines.push(`n${random(n)} -->${random(3) ? '' : '|label|'} n${random(n)}`);
    if (random(2)) lines.push('subgraph s1 [One]', ` n0`, ` n${random(n)}`, 'end');
    const svg = diagramSvg(lines.join('\n'));
    if (!svg) continue;
    drawn++;
    const num = (s, k) => Number(new RegExp(` ${k}="([-\\d.]+)"`).exec(s)[1]);
    const boxes = [...svg.matchAll(/<rect class="dg-node"[^>]*>/g)].map(([s]) => [num(s, 'x'), num(s, 'y'), num(s, 'x') + num(s, 'width'), num(s, 'y') + num(s, 'height')]);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `boxes overlap in\n${lines.join('\n')}`)));
    const [x, y, w, h] = /viewBox="([^"]*)"/.exec(svg)[1].split(' ').map(Number);
    for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
      for (const [, px, py] of d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) if (!/[AHV]/.test(d)) assert.ok(px >= x - 30 && px <= x + w + 30 && py >= y - 30 && py <= y + h + 30, `outside in\n${lines.join('\n')}`);
    }
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  }
  assert.ok(drawn > 100, `only ${drawn} of 120 were drawn`);
});

test('lists, quotes and notices show message text without its marks', () => {
  for (const [text, plain] of [
    ['**Bold** and `code` with [a link](https://x.example)', 'Bold and code with a link'], ['## Plan\n\n1. **Do** it\n- [x] done', 'Plan 1. Do it done'], ['cut in the **mid', 'cut in the mid'],
    ['see [the page](https://exam', 'see the page'], ['```js\nlet a;\n```', 'let a;'], ['It is:\n```js\nlet a;\n```\nok', 'It is: ok'], ['| a | b |\n|---|---|\n| c | d |', 'a b c d'], ['5 * 3 and snake_case', '5 * 3 and snake_case'], ['![cat](https://x.example/c.png) hi', 'cat hi'], ['', ''],
  ]) assert.equal(previewText(text), plain);
  assert.equal(previewText('word '.repeat(50), 20), 'word word word word…');
  const row = threadRow({ seq: 5, title: '**Fix** the <i>', sender: 'human', preview: 'a **b', match_sender: 'claude', replies: 2, updated: '2026-09-15', answers: 0, matched: 6 }, false, 'x');
  assert.match(row, /<strong>Fix the &lt;i&gt;<\/strong>/);
  assert.match(row, /a b<\/span>/);
});

test('colours of code can be read on every background they stand on', () => {
  const css = fs.readFileSync(new URL('../src/public/assets/app.css', import.meta.url), 'utf8');
  const themes = { dark: /^:root \{([^}]*)\}/gm, light: /^(?::root|\[data-theme="light"\]) \{([^}]*)\}/gm };
  const rgb = (c) => (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).map(Number));
  const light = (c) => { const [r, g, b] = c.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const [theme, re] of Object.entries(themes)) {
    const vars = {};
    for (const [, block] of css.matchAll(re)) for (const [, k, v] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[k] = v.trim();
    const get = (k) => { const ref = /^var\((--[\w-]+)\)$/.exec(vars[k]); return ref ? get(ref[1]) : rgb(vars[k]); };
    const check = (names, bg, where) => {
      for (const name of names) {
        const [a, b] = [light(get(name)), light(bg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
        assert.ok(ratio >= 4.5, `${theme}: ${name} on ${where} is ${ratio.toFixed(2)}`);
      }
    };
    const code = ['--text-primary', '--text-secondary', '--hl-word', '--hl-string', '--hl-number', '--hl-name'];
    check([...code, '--hl-note', '--text-muted', '--red'], get('--code-bg'), 'code');
    for (const base of ['--code-bg', '--bg-canvas', '--bg-rail', '--bg-surface', '--bg-subtle']) {
      for (const tint of ['--green-soft', '--red-soft']) {
        const [t, b] = [get(tint), get(base)];
        check([...code, '--red', '--green'], b.map((x, i) => t[i] * t[3] + x * (1 - t[3])), `${tint} over ${base}`);
      }
    }
  }
});

test('the server frames one picture without letting it do anything, and never looks for files on other computers', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utz-replies-')), token = 'replies_test_token_0123456789abcdef0123456789';
  const hub = createHubServer({ host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), rootDir: dir, homeDir: dir, token, seed: false, bridgeEnabled: false, runnersEnabled: false, secretKeychain: new Keychain({ backend: memoryBackend() }) });
  t.after(async () => { mock.restoreAll(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const { url } = await hub.listen(), headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const frame = (target, opts = { headers }) => fetch(`${url}/api/remote-image?url=${encodeURIComponent(target)}`, opts);
  assert.equal((await frame('https://x.example/a.png', {})).status, 401);
  for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'x']) assert.equal((await frame(bad)).status, 400, bad);
  const res = await frame('https://me:pw@x.example/a.png?q="><script>alert(1)</script>&b=1'), html = await res.text();
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; frame-ancestors 'self'");
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.match(html, /<img src="https:\/\/x\.example\/a\.png\?q=%22%3E%3Cscript%3Ealert\(1\)%3C\/script%3E&amp;b=1" alt="" referrerpolicy="no-referrer">$/);
  if (process.platform === 'win32') {
    const looked = mock.method(fs, 'existsSync');
    for (const file of ['\\\\127.0.0.1\\none\\a.js', '//127.0.0.1/none/a.js']) {
      assert.equal((await fetch(`${url}/api/open-file`, { method: 'POST', headers, body: JSON.stringify({ file, dry_run: true }) })).status, 403);
    }
    assert.ok(!looked.mock.calls.some((c) => String(c.arguments[0]).includes('127.0.0.1')), 'the other computer was not asked');
  }
});
