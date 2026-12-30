// The Windows signing script: what SignPath gets, what a signature says, and that no test certificate gets into a release.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'windows-sign.mjs');

/** A 64-bit Windows program with nothing in it but where its signature is. */
const program = (signature = '') => {
  const head = Buffer.alloc(512), sign = Buffer.from(signature);
  head.write('MZ'); head.writeUInt32LE(64, 0x3c); head.write('PE\0\0', 64); head.writeUInt16LE(0x20b, 64 + 24);
  if (sign.length) { head.writeUInt32LE(512, 64 + 24 + 112 + 32); head.writeUInt32LE(sign.length, 64 + 24 + 112 + 36); }
  return Buffer.concat([head, sign]);
};
/** The smallest MSI: a list of parts, and parts in sectors that a table chains. Everything lies backwards here, so only that chain leads through it. */
const msi = (parts) => {
  const END = 0xfffffffe, sectors = [], next = [], small = [], shared = [];
  const put = (bytes, size, into, table) => {
    let first = END;
    for (let at = Math.ceil(bytes.length / size) * size - size; at >= 0; at -= size) { const s = Buffer.alloc(size); bytes.copy(s, 0, at, at + size); table.push(first); first = into.push(s) - 1; }
    return first;
  };
  const numbers = (list) => { const b = Buffer.alloc(list.length * 4); list.forEach((n, i) => b.writeUInt32LE(n, i * 4)); return b; };
  const entry = (name, first, size) => { const e = Buffer.alloc(128); e.write(name, 'utf16le'); e.writeUInt16LE(name.length * 2 + 2, 64); e.writeUInt32LE(first, 116); e.writeUInt32LE(size, 120); return e; };
  const list = Object.entries(parts).map(([name, bytes]) => entry(name, bytes.length < 4096 ? put(bytes, 64, shared, small) : put(bytes, 512, sectors, next), bytes.length));
  const all = Buffer.concat(shared), root = entry('Root Entry', put(all, 512, sectors, next), all.length);
  const head = Buffer.alloc(512, 0xff), table = Buffer.alloc(512, 0xff);
  head.write('d0cf11e0a1b11ae1', 'hex'); head.writeUInt16LE(9, 30); head.writeUInt32LE(END, 68);
  head.writeUInt32LE(put(Buffer.concat([root, ...list]), 512, sectors, next), 48); head.writeUInt32LE(put(numbers(small), 512, sectors, next), 60); head.writeUInt32LE(sectors.length, 76);
  numbers(next).copy(table);
  return Buffer.concat([head, ...sectors, table]);
};
const OWN = '\u0005DigitalSignature';
const folder = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

test('a file with a test certificate never gets into a release', (t) => {
  const dir = folder(t);
  const release = (files) => {
    const one = fs.mkdtempSync(path.join(dir, 'r-'));
    for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(one, name), bytes);
    const r = spawnSync(process.execPath, [SCRIPT, '--release', one], { encoding: 'utf8' });
    return { ok: r.status === 0, said: r.stdout + r.stderr };
  };
  const theirs = 'CN=SignPath Foundation, O=SignPath Foundation', test_ = 'CN=Some test certificate';
  const helper = { 'Binary.helper': Buffer.from(test_), 'Binary.other': Buffer.from(theirs.repeat(200)) };
  assert.deepEqual(release({ 'a.exe': program(), 'a.msi': msi(helper), 'a.dmg': 'x' }), { ok: true, said: 'a.exe: not signed\na.msi: not signed\n' });
  assert.ok(release({ 'a.exe': program(theirs), 'a.msi': msi({ ...helper, [OWN]: Buffer.from(theirs) }) }).ok);
  assert.match(release({ 'a.exe': program(test_), 'a.msi': msi({}) }).said, /a\.exe is signed, but not by SignPath Foundation/);
  // What counts is the MSI's own signature, short or long, and not that of a helper inside.
  for (const own of [test_, test_.repeat(300)]) assert.match(release({ 'a.msi': msi({ ...helper, [OWN]: Buffer.from(own) }) }).said, /a\.msi is signed, but not by SignPath Foundation/);
});

test('the name and the link in a signature can be read, short and long', (t) => {
  const dir = folder(t);
  const der = (tag, body) => Buffer.concat([Buffer.from(body.length < 128 ? [tag, body.length] : [tag, 0x82, body.length >> 8, body.length & 255]), body]);
  const signature = (name) => Buffer.concat([Buffer.from('060a2b06010401823702010c', 'hex'), der(0x31, der(0x30, Buffer.concat([der(0xa0, der(0x80, Buffer.from(name, 'utf16le').swap16())), der(0xa1, der(0x80, Buffer.from('https://utazora.com')))])))]);
  const says = (bytes) => {
    fs.writeFileSync(path.join(dir, 'a'), bytes);
    return spawnSync(process.execPath, [SCRIPT, '--says', path.join(dir, 'a')], { encoding: 'utf8' }).stdout;
  };
  for (const name of ['Utazora', `Utazora ${'signed for a test '.repeat(12)}`]) {
    assert.equal(says(program(signature(name))), `  ${name} | https://utazora.com\n`);
    assert.equal(says(msi({ 'Binary.helper': signature('A helper'), [OWN]: signature(name) })), `  ${name} | https://utazora.com\n`);
  }
  assert.equal(says(msi({ 'Binary.helper': signature('A helper') })), '  not signed\n');
});

test('SignPath gets each program under its own name, and what comes back takes its place', (t) => {
  const dir = folder(t), sign = path.join(dir, 'sign'), app = path.join(dir, 'agent-hub-desktop.exe'), uninstaller = path.join(dir, 'nst1A2B.tmp'), node = path.join(dir, 'node.exe');
  const run = (...args) => assert.equal(spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, SIGN_DIR: sign } }).status, 0);
  const ours = (mark) => Buffer.concat([program(), Buffer.from('ProductName\0\0Utazora\0', 'utf16le'), Buffer.from(mark)]);
  const hand = (file, bytes) => { fs.writeFileSync(file, bytes); run(file); return fs.readFileSync(file, 'latin1'); };
  // Tauri marks the one program for each installer, so it comes twice.
  hand(app, ours('for the setup')); hand(app, ours('for the MSI')); hand(uninstaller, ours('')); hand(node, program());
  const sent = fs.readdirSync(path.join(sign, 'programs'), { recursive: true }).filter((f) => f.endsWith('.exe'));
  assert.deepEqual(sent.map((f) => path.basename(f)).sort(), ['agent-hub-desktop.exe', 'agent-hub-desktop.exe', 'uninstall.exe']);
  for (const f of sent) {
    const back = path.join(sign, 'programs-signed', f);
    fs.mkdirSync(path.dirname(back), { recursive: true });
    fs.writeFileSync(back, Buffer.concat([fs.readFileSync(path.join(sign, 'programs', f)), Buffer.from(' signed')]));
  }
  run('--back', 'programs');
  for (const mark of ['for the setup', 'for the MSI']) assert.ok(hand(app, ours(mark)).endsWith(`${mark} signed`));
});
