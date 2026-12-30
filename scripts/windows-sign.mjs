#!/usr/bin/env node
/**
 * Tauri calls this for every Windows file that it would sign. SignPath signs whole batches, each with one approval, so nothing
 * is signed here: a file that has come back signed takes the place of the one it was made from, and any other file of ours is laid
 * out for the next batch. The installers hold the signed programs, so they are the second batch.
 *
 *   node scripts/windows-sign.mjs <file>          called by Tauri, with SIGN_DIR set
 *   node scripts/windows-sign.mjs --back <batch>  takes over what SignPath sent back for a batch
 *   node scripts/windows-sign.mjs --says <file>   prints the name and the link in a signature; Windows shows the name when it asks for permission
 *   node scripts/windows-sign.mjs --release <dir> stops a release that holds a file with any other signature than SignPath Foundation's
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The signature inside a Windows file, or null. A program says where it is, an MSI has a part with that name. */
export function signatureOf(bytes) {
  if (bytes.readUInt16LE(0) !== 0x5a4d) return bytes.includes(Buffer.from('\u0005DigitalSignature', 'utf16le')) ? bytes : null;
  const optional = bytes.readUInt32LE(0x3c) + 24, entry = optional + (bytes.readUInt16LE(optional) === 0x20b ? 112 : 96) + 4 * 8;
  const [at, size] = [bytes.readUInt32LE(entry), bytes.readUInt32LE(entry + 4)];
  return size ? bytes.subarray(at, at + size) : null;
}

/** The name and the link that a signature gives its file (SpcSpOpusInfo), one line for each signature: an MSI also holds signed helpers. */
export function saysOf(signature) {
  const part = (i) => {
    const long = signature[i + 1] & 0x80 ? signature[i + 1] & 0x7f : 0, from = i + 2 + long;
    return { tag: signature[i], from, to: from + (long ? signature.readUIntBE(i + 2, long) : signature[i + 1]) };
  };
  const all = new Set(), id = Buffer.from('060a2b06010401823702010c', 'hex');
  for (let at = signature.indexOf(id); at >= 0; at = signature.indexOf(id, at + 12)) {
    const says = [], info = part(part(at + 12).from);
    for (let i = info.from; i < info.to; i = part(i).to) {
      const text = part(part(i).from), bytes = Buffer.from(signature.subarray(text.from, text.to));
      says.push(part(i).tag === 0xa0 && text.tag === 0x80 ? bytes.swap16().toString('utf16le') : bytes.toString('latin1'));
    }
    if (says.length) all.add(says.join(' | '));
  }
  return [...all];
}

if (process.argv[2] === '--says') {
  const signature = signatureOf(fs.readFileSync(process.argv[3]));
  console.log(`  ${signature ? saysOf(signature).join('\n  ') || 'no name in the signature' : 'not signed'}`);
  process.exit(0);
}

if (process.argv[2] === '--release') {
  for (const name of fs.readdirSync(process.argv[3]).filter((f) => /\.(exe|msi)$/i.test(f))) {
    const signature = signatureOf(fs.readFileSync(path.join(process.argv[3], name)));
    if (signature && !signature.includes('SignPath Foundation')) throw new Error(`${name} is signed, but not by SignPath Foundation: a test certificate never goes out`);
    console.log(`${name}: ${signature ? 'signed by SignPath Foundation' : 'not signed'}`);
  }
  process.exit(0);
}

const dir = path.resolve(process.env.SIGN_DIR);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const listed = path.join(dir, 'files.json');
const files = fs.existsSync(listed) ? JSON.parse(fs.readFileSync(listed, 'utf8')) : {};
const save = () => fs.writeFileSync(listed, JSON.stringify(files, null, 2));
fs.mkdirSync(dir, { recursive: true });

if (process.argv[2] === '--back') {
  const batch = process.argv[3];
  for (const file of Object.values(files).filter((f) => f.batch === batch)) {
    const back = path.join(dir, `${batch}-signed`, file.name);
    if (sha256(back) === sha256(path.join(dir, batch, file.name))) throw new Error(`${file.name} came back unsigned`);
    file.signed = path.relative(dir, back);
    if (file.target) fs.copyFileSync(back, file.target);
  }
  save();
} else {
  const file = path.resolve(process.argv[2]);
  // Only what is built from this repository. Node.js and the helpers of the installer keep what their makers gave them.
  const ours = fs.readFileSync(file).includes(Buffer.from('ProductName\0\0Utazora\0', 'utf16le')) || file.endsWith('.msi');
  const installer = /_x64(-setup\.exe|_en-US\.msi)$/.test(file);
  const hash = sha256(file);
  if (files[hash]?.signed) fs.copyFileSync(path.join(dir, files[hash].signed), file);
  else if (ours && !Object.values(files).some((f) => f.signed && sha256(path.join(dir, f.signed)) === hash)) {
    const batch = installer ? 'installers' : 'programs';
    // The program is in both installers with a different mark, so its name alone is not enough. The uninstaller comes as nst1A2B.tmp.
    const name = installer ? path.basename(file) : `${hash.slice(0, 8)}-${path.basename(file).replace(/^nst\w+(?=\.)/, 'uninstall').replace(/\.\w+$/, '')}.exe`;
    // An installer from the first round still holds unsigned programs.
    if (installer) for (const [old, f] of Object.entries(files)) if (f.name === name) delete files[old];
    files[hash] = { batch, name, ...(installer ? { target: file } : {}) };
    fs.mkdirSync(path.join(dir, batch), { recursive: true });
    fs.copyFileSync(file, path.join(dir, batch, name));
    save();
  }
}
