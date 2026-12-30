// The Windows signing script: only an unsigned file or one signed by SignPath Foundation gets into a release.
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
const msi = (signature = '') => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from(signature ? '\u0005DigitalSignature' : '\u0005SummaryInformation', 'utf16le'), Buffer.from(signature)]);

test('a file with a test certificate never gets into a release', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const release = (files) => {
    const one = fs.mkdtempSync(path.join(dir, 'r-'));
    for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(one, name), bytes);
    const r = spawnSync(process.execPath, [SCRIPT, '--release', one], { encoding: 'utf8' });
    return { ok: r.status === 0, said: r.stdout + r.stderr };
  };
  const theirs = 'CN=SignPath Foundation, O=SignPath Foundation', test_ = 'CN=Some test certificate';
  assert.deepEqual(release({ 'a.exe': program(), 'a.msi': msi(), 'a.dmg': 'x' }), { ok: true, said: 'a.exe: not signed\na.msi: not signed\n' });
  assert.ok(release({ 'a.exe': program(theirs), 'a.msi': msi(theirs) }).ok);
  assert.match(release({ 'a.exe': program(test_), 'a.msi': msi(theirs) }).said, /a\.exe is signed, but not by SignPath Foundation/);
  assert.match(release({ 'a.exe': program(theirs), 'a.msi': msi(test_) }).said, /a\.msi is signed, but not by SignPath Foundation/);
});

test('the name and the link in a signature can be read, short and long', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const der = (tag, body) => Buffer.concat([Buffer.from(body.length < 128 ? [tag, body.length] : [tag, 0x82, body.length >> 8, body.length & 255]), body]);
  const says = (name) => {
    const info = Buffer.concat([der(0xa0, der(0x80, Buffer.from(name, 'utf16le').swap16())), der(0xa1, der(0x80, Buffer.from('https://utazora.com')))]);
    const file = path.join(dir, 'a.exe');
    fs.writeFileSync(file, program(Buffer.concat([Buffer.from('060a2b06010401823702010c', 'hex'), der(0x31, der(0x30, info))])));
    return spawnSync(process.execPath, [SCRIPT, '--says', file], { encoding: 'utf8' }).stdout;
  };
  for (const name of ['Utazora', `Utazora ${'signed for a test '.repeat(12)}`]) assert.equal(says(name), `  ${name} | https://utazora.com\n`);
});
