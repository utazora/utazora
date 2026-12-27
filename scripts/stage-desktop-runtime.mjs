#!/usr/bin/env node
/**
 * Stages the minimal zero-dependency Utazora runtime and Node.js into `desktop/runtime/`
 * together with the small program behind the real terminals (`node scripts/build-terminal.mjs` first),
 * so the Tauri desktop app can bundle and auto-start a private local room on
 * Windows, macOS, and Linux without requiring a separate server checkout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE, stageNode } from './desktop-node.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_DIR = path.join(ROOT, 'desktop', 'runtime');
const GITIGNORE_CONTENT =
  '# Staged by scripts/stage-desktop-runtime.mjs before Tauri builds and tests.\n*\n!.gitignore\n';

const TOP_LEVEL_FILES = ['cli.mjs', 'mcp-stdio.mjs', 'package.json', 'LICENSE'];
const TOP_LEVEL_DIRS = ['src'];

const EXCLUDED_NAMES = new Set([
  'node_modules',
  '.git',
  'data',
  'test',
  'tests',
  '.DS_Store',
  'Thumbs.db',
  'secret.token',
  'hub.pid',
  'hub.log',
]);

function isExcluded(name) {
  if (EXCLUDED_NAMES.has(name)) return true;
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.sqlite') ||
    lower.endsWith('.sqlite-shm') ||
    lower.endsWith('.sqlite-wal') ||
    lower.endsWith('.log')
  );
}

function cleanRuntimeDir() {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  for (const entry of fs.readdirSync(RUNTIME_DIR, { withFileTypes: true })) {
    if (entry.name === '.gitignore') continue;
    fs.rmSync(path.join(RUNTIME_DIR, entry.name), { recursive: true, force: true });
  }
  const gitignorePath = path.join(RUNTIME_DIR, '.gitignore');
  fs.writeFileSync(gitignorePath, GITIGNORE_CONTENT, 'utf8');
}

let copiedFiles = 0;
let copiedBytes = 0;

function copyFile(srcPath, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
  copiedFiles += 1;
  copiedBytes += fs.statSync(destPath).size;
}

function copyTree(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isExcluded(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, destPath);
    } else if (entry.isFile()) {
      copyFile(srcPath, destPath);
    }
  }
}

cleanRuntimeDir();

for (const rel of TOP_LEVEL_FILES) {
  const srcPath = path.join(ROOT, rel);
  try {
    copyFile(srcPath, path.join(RUNTIME_DIR, rel));
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(`Required runtime file missing: ${rel}`);
    }
    throw err;
  }
}

for (const rel of TOP_LEVEL_DIRS) {
  const srcDir = path.join(ROOT, rel);
  try {
    copyTree(srcDir, path.join(RUNTIME_DIR, rel));
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(`Required runtime directory missing: ${rel}`);
    }
    throw err;
  }
}

// The Mac installer holds both kinds of Macs, so it needs both programs.
const archs = process.platform === 'darwin' ? ['arm64', 'x64'] : [process.arch];
for (const arch of archs) {
  const rel = path.join('pty', 'bin', arch);
  if (fs.existsSync(path.join(ROOT, rel))) copyTree(path.join(ROOT, rel), path.join(RUNTIME_DIR, rel));
  else if (arch === process.arch || process.env.CI) throw new Error(`No terminal program for ${arch}. Run node scripts/build-terminal.mjs first.`);
}

const requiredStaged = [
  'src/server.mjs',
  'src/public/index.html',
  'cli.mjs',
  'mcp-stdio.mjs',
  'package.json',
  'LICENSE',
];
for (const rel of requiredStaged) {
  const stagedPath = path.join(RUNTIME_DIR, rel);
  if (!fs.existsSync(stagedPath)) {
    throw new Error(`Staged desktop runtime verification failed — missing ${rel}`);
  }
}

await stageNode({ dir: path.join(RUNTIME_DIR, 'node'), cache: path.join(ROOT, 'desktop', 'target', 'node') });

const kb = (copiedBytes / 1024).toFixed(1);
console.log(
  `Staged Utazora desktop runtime into desktop/runtime/ (${copiedFiles} files, ${kb} KiB) with Node.js ${NODE.version}.`,
);
