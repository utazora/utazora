import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { renderSwarmGraph } from '../src/public/assets/graph.js';
import { joined, LANGUAGES, language, pickLanguage, t, tn, useWords } from '../src/public/assets/i18n.js';
import { renderMcpInspector } from '../src/public/assets/inspector.js';
import { MODE_WORDS } from '../src/public/assets/runners.js';
import { APPROVAL_MODES } from '../src/runners/schema.mjs';
import { READY } from '../src/public/assets/lang/ready.js';
import { languageChoices } from '../src/public/assets/settings.js';
import { plural } from '../src/public/assets/views.js';
import { checkWords, everyText, readWords, readyLanguages, textsInCode, textsInPage } from '../scripts/languages.mjs';

afterEach(() => useWords('en', {}));

test('A text without a translation stays English, and values go where the language wants them', () => {
  assert.equal(t('Waiting for {names}', { names: 'Claude' }), 'Waiting for Claude');
  assert.equal(plural(1, 'reply', 'replies'), '1 reply');
  assert.equal(plural(2, 'run'), '2 runs');
  useWords('ja', { 'Waiting for {names}': '{names} を待っています', '{n} run|{n} runs': { other: '{n} 回' } });
  assert.equal(language, 'ja');
  assert.equal(t('Waiting for {names}', { names: 'Claude' }), 'Claude を待っています');
  assert.equal(plural(1, 'run'), '1 回');
  assert.equal(t('toString'), 'toString', 'only our own words count');
});

test('Parts in a row get the comma and full stop of the language', () => {
  assert.equal(joined(['2 failed', '', '3 passed']), '2 failed, 3 passed');
  useWords('ja', {});
  assert.deepEqual([joined(['a', 'b']), joined(['a', false, 'b'], '. ')], ['a、b', 'a。b']);
  useWords('zh-TW', {});
  assert.equal(joined(['a', 'b']), 'a，b');
  useWords('ko', {});
  assert.equal(joined(['a', 'b'], '. '), 'a. b');
});

test('A language gets as many plural forms as it has', () => {
  useWords('ru', { '{n} run|{n} runs': { one: '{n} запуск', few: '{n} запуска', many: '{n} запусков', other: '{n} запуска' } });
  assert.deepEqual([1, 3, 5, 21].map((n) => tn(n, '{n} run', '{n} runs')), ['1 запуск', '3 запуска', '5 запусков', '21 запуск']);
});

test('The first start follows the browser, and a choice of your own wins', () => {
  assert.equal(pickLanguage('', ['de-AT', 'en']), 'de');
  assert.equal(pickLanguage('', ['zh-Hant-HK']), 'zh-TW');
  assert.equal(pickLanguage('', ['zh-SG']), 'zh-CN');
  assert.equal(pickLanguage('', ['pt-PT']), 'pt-BR');
  assert.equal(pickLanguage('', ['xx', 'fr']), 'fr');
  assert.equal(pickLanguage('', ['en-AU', 'ja']), 'en', 'English first means English');
  assert.equal(pickLanguage('en', ['ja']), 'en');
  assert.equal(pickLanguage('klingon', []), 'en');
});

test('The script finds what the app shows, and says which text it cannot translate', () => {
  const { found, bad } = textsInCode("t('Don\\'t') + tn(a.length, '{n} file', '{n} files') + plural(n, 'reply', 'replies') + plural(x, 'run') + t(name) + part('no')");
  assert.deepEqual(found, ["Don't", '{n} file|{n} files', '{n} reply|{n} replies', '{n} run|{n} runs']);
  assert.equal(bad.length, 1);
  assert.deepEqual(textsInPage('<body><h2 title="Close &amp; go">Hi  there</h2><p>Read &quot;<a href="#x">the\n guide</a>&quot; &amp; go.</p><p><kbd>Ctrl</kbd></p><div><span data-icon="x"></span> Save</div><pre>raw text</pre></body>'),
    ['Close & go', 'Hi there', 'Read "<a href="#x">the guide</a>" &amp; go.', 'Save']);
});

test('Vietnamese counts keep the same wording whether ICU selects one or other', () => {
  const words = readWords('vi');
  assert.equal(words['{n} message|{n} messages'].one, '{n} tin nhắn');
  useWords('vi', words);
  assert.equal(plural(1, 'message'), '1 tin nhắn');
  assert.equal(plural(2, 'message'), '2 tin nhắn');
});

test('Every dictionary fits the app: nothing broken, and no value or tag lost', () => {
  const { texts, bad } = everyText();
  assert.deepEqual(bad, []);
  assert.ok(texts.length > 300);
  for (const [code] of LANGUAGES.slice(1)) assert.deepEqual(checkWords(code, readWords(code), texts).broken, [], code);
  assert.deepEqual(checkWords('de', { 'Read {n}': 'Lies' }, ['Read {n}']).broken, ['Read {n}']);
  assert.deepEqual(checkWords('de', { Save: 'Als "neu" sichern', '"{n}" saved': '"{n}" gesichert' }, ['Save', '"{n}" saved']).broken, ['Save'], 'a quote would end a tooltip');
  assert.match(checkWords('ru', { 'a|b': { one: 'x', other: 'y' } }, ['a|b']).broken[0], /few/);
});

test('The words for the permissions are the ones of the hub', () => {
  assert.deepEqual(MODE_WORDS, APPROVAL_MODES);
});

/** Every text of ours gets marks, so what is left without them belongs to a person, an AI or a command. */
const marked = new Proxy({}, { get: (_, key) => (key.includes('|') ? { other: `⟦${key.split('|')[1]}⟧` } : `⟦${key}⟧`) });

test('A translated list of calls keeps the names of AIs, tools and errors as they are', () => {
  useWords('ja', marked);
  const html = renderMcpInspector([
    { at: 'x', agent: 'gemini', transport: 'http', tool: 'hub_post', latency_ms: 12, ok: true, bytes: 300 },
    { at: 'x', agent: 'time', transport: 'stdio', method: 'initialize', latency_ms: 400, error: 'No access' },
  ]);
  const left = html.replace(/⟦[^⟧]*⟧/g, '').replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter((s) => /[a-z]{2}/i.test(s));
  assert.deepEqual([...new Set(left)].sort(), ['12 ms', '400 ms', '@gemini', '@time', 'No access', 'http', 'hub_post', 'initialize', 'stdio']);
});

test('The badge on the radar has room for longer words', () => {
  const claims = [{ scope_key: 'a', target: 'a', owner: 'ann', status: 'active' }];
  const badge = () => Number(/radar-lock-pill"[^>]* width="(\d+)"/.exec(renderSwarmGraph({ agents: [{ id: 'ann' }, { id: 'bob' }], claims }))[1]);
  assert.equal(badge(), 60);
  useWords('de', { '{n} scope|{n} scopes': { one: '{n} Arbeitsbereich', other: '{n} Arbeitsbereiche' } });
  assert.ok(badge() >= 6 * '1 Arbeitsbereich'.length, `${badge()}`);
});

test('Settings offers the browser\'s language, English, and only languages that have a dictionary', () => {
  assert.deepEqual(READY, readyLanguages(), 'run `node scripts/languages.mjs` after filling a dictionary');
  assert.deepEqual(languageChoices(['de', 'en']), [['', 'Same as the browser'], ['en', 'English'], ['de', 'Deutsch']]);
  assert.deepEqual(languageChoices().map(([code]) => code), ['', ...READY]);
});
