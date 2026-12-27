// The browser half of the terminals: what keys, pastes and the mouse send, and what goes to an agent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanPaste, controlCharacter, encodeKey, encodeMouse, linesRun, typedBetween, wrapPaste } from '../src/public/assets/term-input.js';
import { extractMentions } from '../src/config.mjs';
import { useWords } from '../src/public/assets/i18n.js';
import { askAbout, missingTerminal, renderTabs } from '../src/public/assets/terminal-panel.js';

const press = (key, held = '', options = {}) => encodeKey({
  key, ctrlKey: held.includes('c'), altKey: held.includes('a'), shiftKey: held.includes('s'), metaKey: held.includes('m'), ...options.event,
}, options);

test('keys arrive the way xterm sends them', () => {
  const table = [
    ['Enter', '', '\r'], ['Backspace', '', '\x7f'], ['Backspace', 'c', '\x08'], ['Tab', '', '\t'], ['Tab', 's', '\x1b[Z'], ['Escape', '', '\x1b'],
    ['ArrowUp', '', '\x1b[A'], ['ArrowLeft', 'c', '\x1b[1;5D'], ['ArrowRight', 'sa', '\x1b[1;4C'], ['Home', '', '\x1b[H'], ['End', 's', '\x1b[1;2F'],
    ['Delete', '', '\x1b[3~'], ['PageDown', 'c', '\x1b[6;5~'], ['F1', '', '\x1bOP'], ['F5', '', '\x1b[15~'], ['F10', 's', '\x1b[21;2~'], ['F4', 'a', '\x1b[1;3S'],
    ['c', 'c', '\x03'], ['z', 'c', '\x1a'], [' ', 'c', '\x00'], ['[', 'c', '\x1b'], ['\\', 'c', '\x1c'], ['x', 'a', '\x1bx'], ['Enter', 'a', '\x1b\r'],
  ];
  for (const [key, held, bytes] of table) assert.equal(press(key, held), bytes, `${held}+${key}`);
  assert.equal(press('ArrowUp', '', { appCursor: true }), '\x1bOA');
  assert.equal(press('ArrowUp', 's', { appCursor: true }), '\x1b[1;2A', 'a modifier always takes the long form');
});

test('text, AltGr and the shortcuts of the page are not keys', () => {
  for (const [key, held] of [['a', ''], ['A', 's'], ['€', ''], ['F13', ''], ['Dead', ''], ['Shift', 's'], ['Tab', 'c'], ['f', 'cs'], ['c', 'm']]) {
    assert.equal(press(key, held), null, `${held}+${key}`);
  }
  // Windows reports AltGr+Q on a German keyboard as Ctrl+Alt+@.
  assert.equal(press('@', 'ca'), null);
  assert.equal(press('{', '', { event: { altKey: true, altGraph: true } }), null);
  assert.equal(press('с', 'c', { event: { code: 'KeyC' } }), '\x03', 'Ctrl+C on a Russian keyboard');
  assert.equal(press('å', 'a', { mac: true }), null, 'Option types on a Mac');
  assert.equal(press('ArrowLeft', 'a', { mac: true }), '\x1bb');
  assert.equal(press('ArrowLeft', 'm', { mac: true }), '\x01');
  assert.equal(controlCharacter('C'), '\x03');
  assert.equal(controlCharacter('é'), 'é');
});

test('a paste cannot press keys or leave its brackets', () => {
  const evil = 'ls\x1b[201~\r\nrm -rf x\n\x03\u009b201~\ttab';
  const clean = cleanPaste(evil);
  assert.equal(clean, 'ls[201~\rrm -rf x\r201~\ttab');
  assert.equal(wrapPaste(clean, true), `\x1b[200~${clean}\x1b[201~`);
  assert.equal(wrapPaste(clean, true).split('\x1b').length, 3);
  assert.equal(linesRun(clean, false), 2);
  assert.equal(linesRun(clean, true), 0);
  assert.equal(linesRun('git status', false), 0);
});

test('the corrections of a touch keyboard become backspaces and text', () => {
  assert.equal(typedBetween(' gti', ' git '), '\x7f\x7fit ');
  assert.equal(typedBetween(' a', ' '), '\x7f');
  assert.equal(typedBetween(' ', ' ls\n'), 'ls\r');
  assert.equal(typedBetween(' 日本', ' 日本語'), '語');
  assert.equal(typedBetween(' 👍', ' '), '\x7f', 'one character, one backspace');
});

test('the mouse reports only what the program asked for', () => {
  const at = (kind, button, extra) => ({ kind, button, x: 4, y: 9, ...extra });
  assert.equal(encodeMouse(at('down', 0), { mouse: 0 }), '');
  assert.equal(encodeMouse(at('down', 0), { mouse: 1000, mouseSgr: true }), '\x1b[<0;5;10M');
  assert.equal(encodeMouse(at('up', 0), { mouse: 1000, mouseSgr: true }), '\x1b[<0;5;10m');
  assert.equal(encodeMouse(at('wheel', 1, { ctrlKey: true }), { mouse: 1000, mouseSgr: true }), '\x1b[<81;5;10M');
  assert.equal(encodeMouse(at('move', 0), { mouse: 1000, mouseSgr: true }), '');
  assert.equal(encodeMouse(at('move', 0), { mouse: 1002, mouseSgr: true }), '\x1b[<32;5;10M');
  assert.equal(encodeMouse(at('move', 3), { mouse: 1002, mouseSgr: true }), '');
  assert.equal(encodeMouse(at('move', 3), { mouse: 1003, mouseSgr: true }), '\x1b[<35;5;10M');
  assert.equal(encodeMouse(at('down', 2), { mouse: 1000 }), '\x1b[M"%*');
  assert.equal(encodeMouse(at('up', 2), { mouse: 1000 }), '\x1b[M#%*');
  assert.equal(encodeMouse({ kind: 'down', button: 0, x: 120, y: 1 }, { mouse: 1000 }), '', 'the old form has no such column');
});

test('tabs say which terminal is on, over or in another room, and names stay text', () => {
  const term = { id: 'aaaaaaaaaaaa', name: '<img src=x>', shell: 'PowerShell', command: '', folder: 'C:\\site', channel: 'general', running: true, exit_code: null, error: '' };
  const html = renderTabs([term, { ...term, id: 'bbbbbbbbbbbb', name: 'Build', channel: 'website', running: false, exit_code: 1 }], term.id, { channel: 'general', label: (name) => `#${name}` });
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.match(/aria-selected="true"/g).length, 1);
  assert.match(html, /data-tty-tab="aaaaaaaaaaaa" aria-selected="true"/);
  assert.match(html, /#website/);
  assert.match(html, /is-bad">code 1</);
  assert.equal(html.match(/tty-tab-room/g).length, 1);
});

test('the message for an agent holds the output in a fence it cannot leave', () => {
  const { body, from, to } = askAbout({ text: 'a\n````\nnot out\n', name: 'Build', command: 'npm run `x`', exitCode: 1, agent: 'claude' });
  assert.ok(body.startsWith('@claude '));
  assert.equal(body.slice(from - 1, from), ' ');
  assert.equal(body.slice(to, to + 2), '\n\n');
  assert.match(body, /`npm run 'x'`, code 1:\n`````text\na\n````\nnot out\n`````$/);
  assert.doesNotMatch(askAbout({ text: 'x', name: 'Terminal 1' }).body, /@|code/);
});

test('a name inside the output calls nobody', () => {
  const knownAgents = [{ id: 'claude' }, { id: 'codex' }];
  for (const text of ['ask @codex', '```\n@codex\n```\n@codex and @all', '````\n@codex\n']) {
    const called = extractMentions(askAbout({ text, name: 'Build @codex', agent: 'claude' }).body, [], { knownAgents });
    assert.deepEqual([called.mentions, called.mentionAll, called.unknown], [['claude'], false, []], text);
  }
});

test('without a real terminal the page says what is missing', () => {
  assert.match(missingTerminal('helper'), /scripts\/build-terminal\.mjs/);
  assert.match(missingTerminal('node'), /22\.21/);
  assert.match(missingTerminal('remote'), /Settings/);
  assert.equal(missingTerminal(''), '');
});

test('in another language the tabs follow it, and what goes to an agent does not', (t) => {
  t.after(() => useWords('en', {}));
  const ended = { id: 'aaaaaaaaaaaa', name: 'Build <b>', channel: 'general', running: false, exit_code: 2 };
  const asked = { text: 'boom', name: 'Build', command: 'npm test', exitCode: 2 };
  const english = askAbout(asked);
  useWords('de', { 'code {code}': 'Code {code}', 'Close {name}': '{name} schließen' });
  const html = renderTabs([ended], ended.id, { channel: 'general' });
  assert.match(html, />Code 2</);
  assert.match(html, /aria-label="Build &lt;b&gt; schließen"/);
  assert.deepEqual(askAbout(asked), english);
});
