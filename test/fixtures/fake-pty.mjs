#!/usr/bin/env node
// Speaks the frames of pty/src/main.rs without a pseudo terminal: a shell that knows five commands.
const [cols, rows, folder, program] = process.argv.slice(2);
const send = (kind, payload = '') => {
  const body = Buffer.from(payload);
  const head = Buffer.alloc(5);
  head[0] = kind.charCodeAt(0);
  head.writeUInt32LE(body.length, 1);
  process.stdout.write(Buffer.concat([head, body]));
};
const number = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);
  return bytes;
};
let size = `${cols}x${rows}`;
let line = '';
let rest = Buffer.alloc(0);

function run(command) {
  const [name, value] = command.split(' ');
  if (name === 'size') send('d', `${size}\r\n`);
  else if (name === 'where') send('d', `${folder}\r\n${program}\r\n`);
  else if (name === 'env') send('d', `${value}=${process.env[value] ?? 'not set'}\r\n`);
  else if (name === 'flood') for (let i = 0; i < Number(value); i += 1) send('d', `row ${i} of the flood\r\n`);
  else if (name === 'secret') send('d', `OPENAI_API_KEY=${'sk-'}${'proj-'}${'a1b2c3d4'.repeat(6)}\r\n`);
  else if (name === 'exit') {
    send('e', number(Number(value)));
    process.stdout.end(() => process.exit(0));
    return;
  }
  send('d', '$ ');
}

if (program.endsWith('broken')) {
  send('f', 'No such program');
  process.stdout.end(() => process.exit(1));
}
send('s', number(process.pid));
send('d', '$ ');
process.stdin.on('data', (chunk) => {
  rest = Buffer.concat([rest, chunk]);
  while (rest.length >= 5 && rest.length >= 5 + rest.readUInt32LE(1)) {
    const kind = String.fromCharCode(rest[0]);
    const body = rest.subarray(5, 5 + rest.readUInt32LE(1));
    rest = rest.subarray(5 + body.length);
    if (kind === 'k') process.exit(0);
    if (kind === 'r') size = `${body.readUInt16LE(0)}x${body.readUInt16LE(2)}`;
    if (kind !== 'd') continue;
    for (const char of body.toString('utf8')) {
      if (char === '\r') {
        const command = line;
        line = '';
        send('d', '\r\n');
        run(command);
      } else {
        line += char;
        send('d', char);
      }
    }
  }
});
process.stdin.on('end', () => process.exit(0));
