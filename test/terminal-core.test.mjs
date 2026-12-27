import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Terminal, cellAt, BOLD, INVERSE, RGB, LINK_SHIFT } from '../src/public/assets/term-core.js';

const bytes = (text) => new TextEncoder().encode(text);

/** What vim, an interactive rebase and less wrote in a Windows terminal, byte for byte. */
const RECORDED = Object.fromEntries(
  Object.entries(JSON.parse(fs.readFileSync(new URL('./fixtures/terminal-streams.json', import.meta.url), 'utf8'))).map(
    ([name, data]) => [name, new Uint8Array(Buffer.from(data, 'base64'))],
  ),
);

function terminal(cols, rows, options = {}) {
  const answers = [];
  const term = new Terminal({ cols, rows, reply: (text) => answers.push(text), ...options });
  return Object.assign(term, { answers });
}

function screen(term) {
  return term.lines.map((line) => term.pack(line).t.trimEnd());
}

/** Everything a person or a program could notice. */
function snapshot(term) {
  const { x, y, alt, title, cursorVisible, cursorShape, appCursor, bracketedPaste, mouse, mouseSgr, top, bottom, wrapNext, base, fg, bg, attr } = term;
  const row = (line) => {
    const { t, r, w } = term.pack(line);
    return { t, r, w };
  };
  return JSON.stringify({
    x, y, alt, title, cursorVisible, cursorShape, appCursor, bracketedPaste, mouse, mouseSgr, top, bottom, wrapNext, base, fg, bg, attr,
    lines: term.lines.map(row),
    main: alt ? term.main.map(row) : null,
    history: term.history.map(({ t, r, w }) => ({ t, r, w })),
    links: term.links,
  });
}

// What full-screen programs write on Linux and macOS, by hand from their terminal descriptions.
const MIXED = [
  '\x1b]0;build \u2014 caf\u00e9\x07\x1b[1;32m✓\x1b[0m done in \x1b[38;5;208m1.2s\x1b[m \x1b[38;2;10;200;30mrgb\x1b[48:2::1:2:3m bg\x1b[49;39m\r\n',
  '中文字 ok e\u0301 👩\u200d💻 한글\r\n\x1b]8;;https://example.com/a?b=1\x1b\\link\x1b]8;;\x1b\\ after\r\n',
  '\x1b7\x1b[?1049h\x1b[22;0;0t\x1b[1;24r\x1b[?12h\x1b[?12l\x1b[?25h\x1b[?1000;1006h\x1b[?2004h\x1b[?1h\x1b=\x1b[H\x1b[2J',
  '\x1b[2;5r\x1b[5;1Hfoot\n\x1bM\x1b[2;1H\x1b[2Ltwo in\x1b[M\x1b[r\x1b(0lqqk\x1b(B\x1b[3@\x1b[2P\x1b[4X\x1b[10;10H\x1bPq#0;2;0;0;0~~\x1b\\after\x1b[3b',
  '\x1b[?1000;1006l\x1b[?2004l\x1b[?1l\x1b>\x1b[?1049l\x1b8\x1b[23;0;0tback\r\n',
  '012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789\r\n',
  'a\tb\x1b[1Kc\x1b[5Gd\x1b[0Ke\x08f\x1b[2;3H\x1b[J\x1b[4 qend',
].join('');

test('a stream cut at any place gives the same screen', async (t) => {
  const streams = { mixed: bytes(MIXED), ...RECORDED };
  for (const [name, stream] of Object.entries(streams)) {
    await t.test(name, () => {
      const whole = terminal(80, 24);
      whole.write(stream);
      const wanted = snapshot(whole);
      for (let cut = 1; cut < stream.length; cut += 1) {
        const term = terminal(80, 24);
        term.write(stream.subarray(0, cut));
        term.write(stream.subarray(cut));
        if (snapshot(term) !== wanted) assert.equal(snapshot(term), wanted, `cut at ${cut}`);
      }
      const single = terminal(80, 24);
      for (const byte of stream) single.write(Uint8Array.of(byte));
      assert.equal(snapshot(single), wanted);
    });
  }
});

test('recorded programs leave the screen they left in a real terminal', () => {
  const play = (name) => {
    const term = terminal(80, 24);
    term.write(RECORDED[name]);
    return screen(term).join('\n').trimEnd();
  };
  assert.match(play('vim'), /reserved\.\n\nC:\\work\\notes>vim notes\.txt\n\nC:\\work\\notes>$/);
  assert.match(play('rebase'), /Change three, by hand\n[^]*Successfully rebased and updated refs\/heads\/main\./);
  assert.match(play('less'), /Change 1\n(~\n)+/);
});

test('vim shows its file, its status line and its cursor', () => {
  const term = terminal(80, 24);
  for (const byte of RECORDED.vim) {
    term.write(Uint8Array.of(byte));
    if (/1,6 +All$/.test(screen(term)[22])) break;
  }
  assert.equal(term.alt, true);
  assert.deepEqual(screen(term).slice(0, 4), ['hello line 1', 'line 2', 'line 3', '~']);
  assert.match(screen(term)[22], /^notes\.txt\[\+\].*1,6\s+All$/);
  assert.deepEqual([term.appCursor, term.bracketedPaste], [true, true]);
});

test('lines wrap at the edge, not one character early', () => {
  const term = terminal(10, 4);
  term.write('0123456789');
  assert.deepEqual([term.x, term.y], [9, 0]);
  term.write('\r\nnext');
  assert.deepEqual(screen(term), ['0123456789', 'next', '', '']);
  term.write('\x1bcabcdefghijKL');
  assert.deepEqual(screen(term), ['abcdefghij', 'KL', '', '']);
  assert.equal(term.textBetween(term.base, term.base + 4), 'abcdefghijKL');
  term.write('\x1bc\x1b[?7labcdefghijKL');
  assert.deepEqual(screen(term)[0], 'abcdefghiL');
});

test('erase, insert and delete touch only their cells', () => {
  const term = terminal(10, 3);
  term.write('abcdefghij\x1b[1;4H\x1b[2X');
  assert.equal(screen(term)[0], 'abc  fghij');
  term.write('\x1b[2@');
  assert.equal(screen(term)[0], 'abc    fgh');
  term.write('\x1b[4P');
  assert.equal(screen(term)[0], 'abcfgh');
  term.write('\x1b[1;3H\x1b[1K');
  assert.equal(screen(term)[0], '   fgh');
  term.write('\x1b[1;5H\x1b[K');
  assert.equal(screen(term)[0], '   f');
  term.write('\x1b[4h\x1b[1;1Hxy\x1b[4l');
  assert.equal(screen(term)[0], 'xy   f');
});

test('a scroll region leaves the rows around it alone', () => {
  const term = terminal(6, 5);
  term.write('head\r\na\r\nb\r\nc\r\nfoot\x1b[2;4r\x1b[4;1H\nd');
  assert.deepEqual(screen(term), ['head', 'b', 'c', 'd', 'foot']);
  assert.equal(term.history.length, 0);
  term.write('\x1b[2;1H\x1bMnew');
  assert.deepEqual(screen(term), ['head', 'new', 'b', 'c', 'foot']);
  term.write('\x1b[3;1H\x1b[L');
  assert.deepEqual(screen(term), ['head', 'new', '', 'b', 'foot']);
  term.write('\x1b[M\x1b[S');
  assert.deepEqual(screen(term), ['head', 'b', '', '', 'foot']);
});

test('a full-screen program gives the screen back as it was', () => {
  const term = terminal(12, 4);
  term.write('one\r\ntwo\r\n$ ');
  term.write('\x1b[?1049h\x1b[H\x1b[2J' + 'x\r\n'.repeat(20));
  assert.equal(term.alt, true);
  assert.equal(term.history.length, 0);
  term.write('\x1b[?1049l');
  assert.deepEqual(screen(term), ['one', 'two', '$', '']);
  assert.deepEqual([term.x, term.y], [2, 2]);
});

test('wide characters take two cells and are never cut in half', () => {
  const term = terminal(6, 3);
  term.write('ab中文x');
  assert.deepEqual(screen(term), ['ab中文', 'x', '']);
  term.write('\x1b[1;4HZ');
  assert.equal(screen(term)[0], 'ab Z文');
  term.write('\x1b[2;1H12345中');
  assert.deepEqual(screen(term), ['ab Z文', '12345', '中']);
  assert.equal(term.textBetween(term.base, term.base + 3), 'ab Z文12345中');
  assert.equal(cellAt('ab中文x', 4), 6);
});

test('marks stay on their character', () => {
  const term = terminal(10, 2);
  term.write('e\u0301a👩\u200d💻');
  assert.equal(term.pack(term.lines[0]).t, 'e\u0301a👩\u200d💻');
  assert.equal(term.x, 6);
  term.write(`\r${'e' + '\u0301'.repeat(500)}`);
  assert.ok(term.pack(term.lines[0]).t.length < 40, 'a pile of marks is cut');
});

test('colours and styles arrive as runs', () => {
  const term = terminal(20, 2);
  term.write('a\x1b[1;31mb\x1b[0;7mc\x1b[0;38;5;200;48;2;1;2;3md\x1b[0;38:2::9:8:7me\x1b[91;104mf\x1b[m g');
  assert.deepEqual(term.pack(term.lines[0]).r, [
    1, 0, 0, 0,
    1, 2, 0, BOLD,
    1, 0, 0, INVERSE,
    1, 201, RGB + 0x010203, 0,
    1, RGB + 0x090807, 0, 0,
    1, 10, 13, 0,
    2, 0, 0, 0,
  ]);
  term.write('\r\n\x1b[4:0m\x1b[>4;2mx');
  assert.equal(term.pack(term.lines[1]).r, null);
});

test('answers to a program are fixed, and nothing it wrote comes back as typed text', () => {
  const term = terminal(20, 5);
  term.write('\x1b[3;4H\x1b[6n\x1b[5n\x1b[c\x1b[>c\x1b[?2026$p\x1b[?9999$p');
  assert.deepEqual(term.answers, ['\x1b[3;4R', '\x1b[0n', '\x1b[?62;22c', '\x1b[>0;277;0c', '\x1b[?2026;2$y', '\x1b[?9999;0$y']);
  term.answers.length = 0;
  // Reading back the title, a setting, the palette, the clipboard, and the answer to ENQ.
  term.write('\x1b]0;rm -rf ~\r\x07\x1b[21t\x1b[20t\x1bP$qm\x1b\\\x1bP+q544e\x1b\\\x1b]4;1;?\x07\x1b]52;c;?\x07\x1b]52;c;cm0gLXJm\x07\x05\x1b[>q\x1b[?u\x1b[18t');
  assert.deepEqual(term.answers, []);
  term.write('\x1b]11;?\x07');
  assert.deepEqual(term.answers, [], 'the page did not say its colour yet');
  term.background = 0x0d0c10;
  term.write('\x1b]11;?\x07');
  assert.deepEqual(term.answers, ['\x1b]11;rgb:0d0d/0c0c/1010\x1b\\']);
});

test('titles are plain and short, links go to the web only', () => {
  const term = terminal(40, 3);
  term.write(`\x1b]2;safe\u202egnp.exe\u200b ${'x'.repeat(500)}\x07`);
  assert.match(term.title, /^safe gnp\.exe x+$/);
  assert.equal(term.title.length, 120);
  const linked = (uri) => {
    term.write(`\x1b[H\x1b[2J\x1b]8;id=1;${uri}\x07go\x1b]8;;\x07`);
    const runs = term.pack(term.lines[0]).r;
    return runs ? term.links[runs[3] >>> LINK_SHIFT] : null;
  };
  assert.equal(linked('https://example.com/x'), 'https://example.com/x');
  assert.equal(linked('javascript:alert(1)'), null);
  assert.equal(linked('file:///etc/passwd'), null);
  assert.equal(linked('data:text/html,x'), null);
  term.write(`\x1b]2;${'y'.repeat(1_000_000)}\x07after`);
  assert.doesNotMatch(term.title, /y/, 'an endless title is dropped');
  assert.match(screen(term)[0], /after$/);
});

test('a new width wraps long lines again and keeps the cursor on its character', () => {
  const term = terminal(20, 5);
  const long = 'The quick brown fox jumps over the lazy dog and runs on';
  term.write(`first\r\n${long}\r\n中文中文中文中文中文\r\n> cmd`);
  const text = () => term.textBetween(term.first, term.base + term.rows);
  const before = text();
  for (const cols of [7, 33, 11, 80, 5, 20]) {
    term.resize(cols, 5);
    assert.equal(text(), before, `${cols} wide`);
    const typed = screen(term)[term.y].slice(0, term.x + (term.wrapNext ? 1 : 0));
    assert.ok(typed.endsWith('cmd') || (typed.length < 3 && 'cmd'.endsWith(typed)), `${cols} wide: ${typed}`);
  }
  term.write('X');
  assert.match(text(), /> cmdX$/);
});

test('fewer rows move into the history and come back', () => {
  const term = terminal(20, 6);
  term.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
  term.resize(20, 3);
  assert.deepEqual(screen(term), ['4', '5', '6']);
  term.resize(20, 5);
  assert.deepEqual(screen(term), ['2', '3', '4', '5', '6']);
  assert.deepEqual([term.first, term.base], [0, 1]);
  const windows = terminal(20, 6, { fixedTop: true });
  windows.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
  windows.resize(20, 3);
  windows.resize(20, 5);
  assert.deepEqual(screen(windows), ['4', '5', '6', '', '']);
});

test('the history is limited, and the oldest rows go first', () => {
  const term = terminal(20, 5, { scrollback: 100 });
  for (let i = 0; i < 5_000; i += 1) term.write(`${i}\r\n`);
  assert.equal(term.base - term.first, 100);
  assert.ok(term.history.length <= 1_100);
  assert.equal(term.row(term.first).t, String(term.first));
  assert.equal(term.row(term.first - 1), null);
  term.write('\x1b[3J');
  assert.equal(term.first, term.base);
});

/** The page's side: it only knows what the frames said. */
function page(term) {
  const seen = {};
  const rows = new Map();
  let epoch;
  let view = null;
  return () => {
    view = term.changes(seen, { most: 10 });
    if (view.epoch !== epoch) rows.clear();
    epoch = view.epoch;
    if (view.forget) for (let id = view.forget[0]; id < view.forget[1]; id += 1) rows.delete(id);
    for (const [id, ...row] of view.changed) rows.set(id, JSON.stringify(row));
    for (let id = view.first; id < view.base + view.rows; id += 1) {
      const { t, r, w } = term.row(id);
      if (rows.has(id)) assert.equal(rows.get(id), JSON.stringify([t, r, w]), `row ${id}`);
      else assert.ok(id < view.base, `row ${id} is on the screen but was never sent`);
    }
    return view;
  };
}

test('a page that gets only the changes always knows the whole screen', () => {
  const pieces = ['word ', '\r\n', '\x1b[H', '\x1b[2;3r', '\x1b[r', '\x1b[3;1H', '\x1b[L', '\x1b[M', '\x1b[K', '\x1b[2J', '\x1bM', '\n', '\x1b[31mred\x1b[m', '\x1b[?1049h', '\x1b[?1049l', '中', '\x1b[S', '\x1b[T', '\x1b[3J', 'long long long long long '];
  let seed = 7;
  const random = (n) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * n);
  };
  for (let round = 0; round < 60; round += 1) {
    const term = terminal(12, 5, { scrollback: 60, fixedTop: round % 2 === 0 });
    const look = page(term);
    const late = page(term);
    for (let step = 0; step < 60; step += 1) {
      for (let i = random(8); i >= 0; i -= 1) term.write(pieces[random(pieces.length)]);
      if (random(15) === 0) term.resize(4 + random(20), 2 + random(8));
      if (random(20) === 0) term.write('flood\r\n'.repeat(40));
      look();
      if (random(6) === 0) late();
    }
    late();
  }
});

test('rubbish never breaks the grid', () => {
  let seed = 99;
  const random = (n) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * n);
  };
  const alphabet = ['\x1b', '\x1b[', '\x1b]', '\x1bP', ';', ':', '?', '9', '99999999999', 'm', 'H', 'r', 'L', 'M', 'P', '@', 'X', 'b', 'S', 'T', 'J', 'K', '\x07', '\\', '中', '\u0301', 'a', '\n', '\r', '\t', '\x18', 'h', 'l', '1049', '\u009b', '\ud83d\ude00', 'Z', 'I', 'g'];
  for (let round = 0; round < 300; round += 1) {
    const term = terminal(1 + random(12), 1 + random(6), { scrollback: 20 });
    for (let i = 0; i < 200; i += 1) {
      term.write(alphabet[random(alphabet.length)]);
      if (random(40) === 0) term.resize(1 + random(12), 1 + random(6));
      assert.ok(term.x >= 0 && term.x < term.cols && term.y >= 0 && term.y < term.rows, `cursor ${term.x},${term.y}`);
      assert.equal(term.lines.length, term.rows);
    }
    for (const line of term.lines) {
      assert.equal(line.cells.length, term.cols * 4);
      const row = term.pack(line);
      if (row.r) assert.equal(row.r.filter((_, at) => at % 4 === 0).reduce((sum, n) => sum + n, 0), row.n);
    }
    term.changes({});
  }
});

test('"the last output" is the last command and what it wrote', () => {
  const term = terminal(40, 6);
  const enter = (text) => {
    term.write(text);
    term.markInput();
    term.write('\r\n');
  };
  term.write('user@box:~$ ');
  enter('ls');
  term.write('a.txt\r\nb.txt\r\nuser@box:~$ ');
  assert.equal(term.lastOutput(), 'user@box:~$ ls\na.txt\nb.txt');
  enter('');
  term.write('user@box:~$ ');
  assert.equal(term.lastOutput(), 'user@box:~$ ls\na.txt\nb.txt\nuser@box:~$', 'an empty line is not a command');
  enter('npm init');
  term.write('package name: ');
  enter('demo');
  term.write('Is this OK? (yes) ');
  enter('yes');
  term.write('written\r\n');
  assert.equal(term.lastOutput(), 'user@box:~$ npm init\npackage name: demo\nIs this OK? (yes) yes\nwritten', 'an answer inside a program is not a new command');
  term.write('\x1b[?1049h\x1b[Hfull screen');
  assert.equal(term.lastOutput(), 'full screen');
});

test('search finds text across a wrapped line and in the history', () => {
  const term = terminal(10, 3);
  term.write('nothing\r\nsome ERROR: disk\r\n中文 error\r\nend\r\nend');
  assert.deepEqual(term.find('error'), [
    [1, 5, 1, 10],
    [3, 5, 3, 10],
  ]);
  assert.deepEqual(term.find('or: d'), [[1, 8, 2, 3]]);
  assert.deepEqual(term.find(''), []);
  assert.deepEqual(term.find('absent'), []);
});
