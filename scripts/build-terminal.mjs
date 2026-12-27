#!/usr/bin/env node
/**
 * Builds the small program behind the real terminals into `pty/bin/<arch>/`. Needs Rust.
 *
 *   node scripts/build-terminal.mjs [--offline] [rust target ...]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CRATE = fileURLToPath(new URL('../pty/', import.meta.url));
const args = process.argv.slice(2);
const offline = args.includes('--offline');
const targets = args.filter((arg) => !arg.startsWith('--'));
const targetDir = path.resolve(process.env.CARGO_TARGET_DIR || path.join(CRATE, 'target'));

function build(target) {
  const cargo = ['build', '--release', '--locked', '--manifest-path', path.join(CRATE, 'Cargo.toml'), '--target-dir', targetDir];
  if (offline) cargo.push('--offline');
  if (target) cargo.push('--target', target);
  const result = spawnSync('cargo', cargo, { stdio: 'inherit' });
  if (result.error?.code === 'ENOENT') {
    console.error('Real terminals need Rust to build. Install it from https://rustup.rs, then run this again.');
    process.exit(1);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);

  const windows = target ? target.includes('windows') : process.platform === 'win32';
  const arch = !target ? process.arch : target.startsWith('aarch64') ? 'arm64' : 'x64';
  const file = windows ? 'agent-hub-pty.exe' : 'agent-hub-pty';
  const dir = path.join(CRATE, 'bin', arch);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(targetDir, target || '', 'release', file), path.join(dir, file));
  if (!windows) fs.chmodSync(path.join(dir, file), 0o755);
  console.log(`Built pty/bin/${arch}/${file}`);
}

for (const target of targets.length ? targets : [null]) build(target);
