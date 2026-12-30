// `npm version 0.8.0 --no-git-tag-version` writes the number into package.json and starts this, which writes it everywhere else.
// check-repo.mjs says if one is missing. The changelog and the download links are written by people, at their own time.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const [major, minor, patch] = version.split('.').map(Number);
const cargo = /^(version = ")[^"]+/m;
const lock = /(name = "agent-hub-[^"]*"\r?\nversion = ")[^"]+/g;
const json = /^( {2}"version": ")[^"]+/m;
// Android refuses a lower number than the one it has, and 5.1.0 was 5001000. So this one has its own count.
const android = 10_000_000 + major * 1_000_000 + minor * 1000 + patch;
const places = {
  'src/config.mjs': [/(export const VERSION = ')[^']+/],
  'desktop/tauri.conf.json': [json],
  'desktop/Cargo.toml': [cargo],
  'desktop/Cargo.lock': [lock],
  'mobile/tauri.conf.json': [json, /("versionCode": )\d+/],
  'mobile/Cargo.toml': [cargo],
  'mobile/Cargo.lock': [lock],
  'pty/Cargo.toml': [cargo],
  'pty/Cargo.lock': [lock],
  'gemini-extension.json': [json],
  'server.json': [json, /(ghcr\.io\/utazora\/utazora:)[^"]+/],
};
for (const [file, patterns] of Object.entries(places)) {
  const target = path.join(root, file);
  let text = fs.readFileSync(target, 'utf8');
  for (const pattern of patterns) {
    if (text.search(pattern) < 0) throw new Error(`${file} has no version number at ${pattern}`);
    text = text.replace(pattern, (_, before) => before + (before.includes('versionCode') ? android : version));
  }
  fs.writeFileSync(target, text);
}
