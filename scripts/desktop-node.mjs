/**
 * The official Node.js that comes with the desktop app, so nobody has to install it first.
 * To update it, change the version and take the sums from https://nodejs.org/dist/v<version>/SHASUMS256.txt.
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const NODE = {
  version: '24.24.0',
  // Per platform: processor, archive and its SHA-256. The macOS app runs on both processors, so it gets both.
  archives: {
    win32: [['x64', 'win-x64.zip', '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc']],
    darwin: [
      ['arm64', 'darwin-arm64.tar.gz', 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
      ['x64', 'darwin-x64.tar.gz', '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'],
    ],
    linux: [['x64', 'linux-x64.tar.gz', 'dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937']],
  },
};

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Puts Node.js and its licence into `<dir>/<processor>`. Checked archives stay in `cache` for the next build. */
export async function stageNode({ dir, cache, node = NODE, platform = process.platform, get = download }) {
  const archives = node.archives[platform];
  if (!archives) throw new Error(`No Node.js for the desktop app on ${platform}`);
  for (const [arch, file, sum] of archives) {
    const name = `node-v${node.version}-${file}`;
    const archive = path.join(cache, name);
    let kept = null;
    try { kept = fs.readFileSync(archive); } catch { /* not there yet */ }
    if (!kept || sha256(kept) !== sum) {
      const data = await get(`https://nodejs.org/dist/v${node.version}/${name}`);
      if (sha256(data) !== sum) throw new Error(`${name} does not match its checksum`);
      fs.mkdirSync(cache, { recursive: true });
      fs.writeFileSync(archive, data);
    }
    const out = path.join(dir, arch);
    const program = platform === 'win32' ? 'node.exe' : 'bin/node';
    const root = name.replace(/\.(?:zip|tar\.gz)$/, '');
    fs.mkdirSync(out, { recursive: true });
    // Windows has its own tar, which reads zip files. The one in Git Bash does not.
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    execFileSync(tar, ['-xf', archive, '-C', out, '--strip-components', '1', `${root}/${program}`, `${root}/LICENSE`]);
    if (platform === process.platform && arch === process.arch) {
      const version = execFileSync(path.join(out, program), ['--version'], { encoding: 'utf8' }).trim();
      if (version !== `v${node.version}`) throw new Error(`Expected Node.js v${node.version}, got ${version}`);
    }
  }
}
