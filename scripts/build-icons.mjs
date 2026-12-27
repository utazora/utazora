#!/usr/bin/env node
// Packs the drawn icons in brand/ into launcher/agent-hub.ico (16-256 px), with zero dependencies.
// Small sizes are the cut-out head from src/public/favicon.svg, 64 px and up are the painting.
// Usage: node scripts/build-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
export const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/** The drawn PNG for one size. */
export const iconPng = (size) => fs.readFileSync(path.join(ROOT, 'brand', `icon-${size}.png`));

/** A Windows icon with PNG images inside, as Windows has read them since Vista. */
function ico(images) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // icon
  head.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size;
    dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4); // planes
    dir.writeUInt16LE(32, o + 6); // bit count
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([head, dir, ...images.map((im) => im.data)]);
}

function stripWindowsVerbatimPrefix(p) {
  if (typeof p !== 'string' || !p) return '';
  if (!p.startsWith('\\\\?\\')) return p;
  const rest = p.slice(4);
  if (/^UNC\\/i.test(rest)) {
    return rest.length > 4 ? `\\\\${rest.slice(4)}` : p;
  }
  return rest || p;
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  let selfPath = path.resolve(stripWindowsVerbatimPrefix(__filename));
  let entryPath = path.resolve(stripWindowsVerbatimPrefix(process.argv[1]));
  try {
    selfPath = stripWindowsVerbatimPrefix(fs.realpathSync(selfPath));
  } catch {
    /* ignore */
  }
  try {
    entryPath = stripWindowsVerbatimPrefix(fs.realpathSync(entryPath));
  } catch {
    /* ignore */
  }
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath;
}

if (isMainEntry()) {
  fs.mkdirSync(path.join(ROOT, 'launcher'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'launcher', 'agent-hub.ico'), ico(ICON_SIZES.map((size) => ({ size, data: iconPng(size) }))));
  console.log(`wrote launcher/agent-hub.ico (${ICON_SIZES[0]}-${ICON_SIZES.at(-1)} px)`);
}
