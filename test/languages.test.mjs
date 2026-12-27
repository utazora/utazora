import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LANGUAGES, language, pickLanguage, t, tn, useWords } from '../src/public/assets/i18n.js';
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

test('Every dictionary fits the app: nothing broken, and no value or tag lost', () => {
  const { texts, bad } = everyText();
  assert.deepEqual(bad, []);
  assert.ok(texts.length > 300);
  for (const [code] of LANGUAGES.slice(1)) assert.deepEqual(checkWords(code, readWords(code), texts).broken, [], code);
  assert.deepEqual(checkWords('de', { 'Read {n}': 'Lies' }, ['Read {n}']).broken, ['Read {n}']);
  assert.match(checkWords('ru', { 'a|b': { one: 'x', other: 'y' } }, ['a|b']).broken[0], /few/);
});

test('Settings offers the browser\'s language, English, and only languages that have a dictionary', () => {
  assert.deepEqual(READY, readyLanguages(), 'run `node scripts/languages.mjs` after filling a dictionary');
  assert.deepEqual(languageChoices(['de', 'en']), [['', 'Same as the browser'], ['en', 'English'], ['de', 'Deutsch']]);
  assert.deepEqual(languageChoices().map(([code]) => code), ['', ...READY]);
});
