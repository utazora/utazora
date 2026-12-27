// What `start` prints for a person at a terminal: the dragon, the address and the next step.
// Two rows of dots share one line of text. 0 to 4 is ink from dark to light, o is the sun.
const BIG = [
  '',
  '             1000           1',
  '            1              132221',
  '           1              1432',
  '           1             342',
  '           00           34',
  '            222  0   21230 2332  01',
  '            3333222233233133222221',
  '           13012222221 1222123321',
  '  0        031111110 oo12113333332232',
  '  1         2322222  o11112311222331',
  ' 00           42 32222332111233320',
  ' 1            41 1 022133123332333111',
  ' 1                      112212212221',
  ' 0                      22233333121',
  '00            11  1   1222322212311',
  '10            0301312233321011221220',
  '10            12333443312    2112332',
  '10 0          121211  0 1    2222133',
  '10 0      ooo  212           2111233',
  '210 0   oooooo 2110          12222220',
  '010 1   ooooooo12 2         12111132',
  '001 00  ooooooo 20 0        21222332',
  ' 10001  ooooooo  11        022111132',
  ' 101 11 ooooooo            212222321',
  ' 0010011 ooooo            212111132',
  '  1 10011                1211322231',
  '  12010111              1212112222',
  '   201111121          121221332221',
  '   020121112210    11121213212232',
  '    1301212121222222212121132223',
  '     120122212121221212213212321',
  '      131112221221212213212222',
  '       0210112222222132132212',
  '        02321212121221221320',
  '          1211122122313311',
  '            12321132121',
  '                11  0',
];
// For a window of 80 columns.
const SMALL = [
  '         0           2',
  '                    332',
  '        0         041',
  '         1      003  1',
  '         23222123321333210',
  '         2022222112222331',
  '         32122  o1213322333',
  ' 0        3313112221223321',
  ' 0        12   212213323311',
  '                  122222221',
  '                 122332221',
  '1          3 21133321112220',
  '1          23333211   21232',
  '1          211        22123',
  '10    ooooo111        22223',
  '01 0  ooooo11        122222',
  ' 1 0  ooooo 1        212232',
  ' 10 1 ooooo         1122231',
  ' 10001 ooo         0121223',
  '  11011           02212232',
  '  101111         12212222',
  '   2111121     1221222232',
  '   021221222222221222222',
  '    0212221112122222222',
  '      2112222222222221',
  '       2211122222323',
  '         123122221',
  '            11',
];
const INK = [[98, 95, 90], [132, 129, 122], [166, 162, 154], [203, 199, 190], [238, 233, 222]];
const SUN = [255, 59, 44];
const ESC = '\x1b[';

/** `depth` is stream.getColorDepth(): 24 has all colours, 8 has 256. */
export function drawDragon(dragon, depth) {
  const width = Math.max(...dragon.map((row) => row.length));
  const code = ([r, g, b], back) => (depth >= 24 ? `${back ? 48 : 38};2;${r};${g};${b}` : `${back ? 48 : 38};5;${r === 255 ? 196 : 232 + Math.round((r - 8) / 10)}`);
  const at = (row, x) => { const dot = dragon[row]?.[x] ?? ' '; return dot === ' ' ? null : dot === 'o' ? SUN : INK[dot]; };
  const lines = [];
  for (let row = 0; row < dragon.length; row += 2) {
    let line = '';
    for (let x = 0; x < width; x++) {
      const top = at(row, x), low = at(row + 1, x);
      if (!top && !low) line += ' ';
      else if (top && low) line += `${ESC}${code(top)};${code(low, true)}m▀${ESC}0m`;
      else line += `${ESC}${code(top || low)}m${top ? '▀' : '▄'}${ESC}0m`;
    }
    lines.push(line);
  }
  return lines;
}

/** The painting needs a terminal with colours and room for it. Elsewhere the same words stand alone. */
export function greeting({ version, link, opened = false, stop, out = process.stdout, env = process.env }) {
  const depth = env.NO_COLOR || env.TERM === 'dumb' ? 1 : out.getColorDepth?.(env) ?? 1;
  const tint = (style, text) => (depth > 1 ? `${ESC}${style}m${text}${ESC}0m` : text);
  const words = [
    tint(1, `Utazora ${version}`), 'You call. They answer.', '',
    opened ? 'The room is open in your browser.' : 'Open the link below in your browser.',
    'Press Connect Apps, then type @claude.', '',
    tint(2, 'The room stays on until you stop it:'), tint(2, stop),
  ];
  const fits = (dragon, columns) => depth >= 8 && (out.columns || 0) >= columns && (out.rows || 0) >= dragon.length / 2 + 4;
  const dragon = fits(BIG, 100) ? BIG : fits(SMALL, 80) ? SMALL : null;
  const art = dragon && drawDragon(dragon, depth);
  const first = art ? Math.floor((art.length - words.length) / 2) : 0;
  const body = art ? art.map((line, i) => `  ${line}   ${words[i - first] ?? ''}`.trimEnd()) : words.map((line) => `  ${line}`.trimEnd());
  return ['', ...body, '', `  ${link}`, ''].join('\n');
}
