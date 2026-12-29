// Updates the installed desktop app: downloads the installer, checks it against the release's checksum and hands over to it.
// The installer replaces files this server runs from, so a small system script waits until the server has gone.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 700 * 1024 * 1024;
const STALLED_MS = 45_000;
const DOWNLOAD_HOSTS = /(^|\.)(github\.com|githubusercontent\.com)$/i;

const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * How this copy can be replaced: { kind, target } or null when a person has to do it (a .deb, npx, a folder of files).
 * `rootDir` is where the server's own files are: `runtime` inside the desktop app.
 */
export function installedAs({ rootDir, platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  const root = String(rootDir || '');
  if (platform === 'win32') {
    if (!exists(path.join(root, '..', 'agent-hub-desktop.exe'))) return null;
    const shared = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].filter(Boolean);
    const inside = shared.some((dir) => root.toLowerCase().startsWith(`${dir.toLowerCase()}\\`));
    return { kind: inside ? 'msi' : 'exe', target: root };
  }
  if (platform === 'darwin') {
    const app = /^(.*?\.app)\/Contents\//.exec(root)?.[1];
    // An app opened straight from Downloads or from the disk image runs from a read-only copy.
    return app && !app.startsWith('/Volumes/') && !app.includes('/AppTranslocation/') ? { kind: 'app', target: app } : null;
  }
  const inImage = path.posix.isAbsolute(String(env.APPIMAGE || '')) && env.APPDIR && root.startsWith(`${env.APPDIR}/`);
  return platform === 'linux' && inImage ? { kind: 'appimage', target: env.APPIMAGE } : null;
}

export async function downloadInstaller({ url, sha256, dir, name, fetchImpl = globalThis.fetch, onProgress = () => {}, stalledMs = STALLED_MS }) {
  if (!/^[a-f0-9]{64}$/.test(sha256) || path.basename(name) !== name) throw fail(502, 'The release does not list a valid checksum.');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Older downloads are of no use any more.
  for (const old of fs.readdirSync(dir)) fs.rmSync(path.join(dir, old), { force: true, recursive: true });
  const file = path.join(dir, name);
  const part = `${file}.part`;
  const abort = new AbortController();
  let timer = null;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(), stalledMs); };
  let out = null;
  try {
    alive();
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'agent-hub' }, redirect: 'follow', signal: abort.signal });
    if (!res.ok || !res.body) throw fail(502, `The download was refused (HTTP ${res.status}).`);
    const from = new URL(res.url || url);
    if (from.host !== new URL(url).host && !(from.protocol === 'https:' && DOWNLOAD_HOSTS.test(from.hostname))) throw fail(502, 'The download was sent to another site and stopped.');
    const total = Number(res.headers?.get?.('content-length')) || 0;
    if (total > MAX_BYTES) throw fail(502, 'The download is larger than an installer should be.');
    const hash = crypto.createHash('sha256');
    out = await fs.promises.open(part, 'w', 0o600);
    let received = 0;
    for await (const chunk of res.body) {
      alive();
      received += chunk.length;
      if (received > MAX_BYTES) throw fail(502, 'The download is larger than an installer should be.');
      hash.update(chunk);
      await out.write(chunk);
      onProgress(received, total);
    }
    await out.sync();
    await out.close();
    out = null;
    if (hash.digest('hex') !== sha256) throw fail(502, 'The download does not match its checksum, so nothing was installed.');
    fs.renameSync(part, file);
    return file;
  } catch (err) {
    await out?.close().catch(() => {});
    fs.rmSync(part, { force: true });
    if (err?.status) throw err;
    throw fail(502, abort.signal.aborted ? 'The download stopped. Check your connection and try again.' : `The download failed: ${err?.message || err}`);
  } finally {
    clearTimeout(timer);
  }
}

const WAIT_THEN_RUN = [
  'try { Wait-Process -Id $env:UTZ_PID -Timeout 40 -ErrorAction Stop } catch {}',
  "if ($env:UTZ_KIND -eq 'msi') { Start-Process msiexec.exe -ArgumentList ('/i \"{0}\" /passive AUTOLAUNCHAPP=True' -f $env:UTZ_FILE) }",
  "else { Start-Process -FilePath $env:UTZ_FILE -ArgumentList '/P', '/R', '/UPDATE' }",
].join('\n');

// PowerShell quits at once without a console, and a plain child ends with this server. So one starts the one that waits.
const START_WAITING = `Start-Process -FilePath (Get-Process -Id $PID).Path -WindowStyle Hidden -ArgumentList '-NoProfile', '-NonInteractive', '-EncodedCommand', '${Buffer.from(WAIT_THEN_RUN, 'utf16le').toString('base64')}'`;

// The new app is put next to the old one first, so a full disk or a broken image leaves the old one as it was.
// macOS may refuse the polite quit. An old window that stays would only come to the front in place of the new app.
const REPLACE_APP = `
n=0; while kill -0 "$UTZ_PID" 2>/dev/null && [ $n -lt 80 ]; do sleep 0.5; n=$((n+1)); done
mnt=$(mktemp -d) || exit 1
rm -rf "$UTZ_TARGET.new" "$UTZ_TARGET.old"
ready=no
if hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$mnt" "$UTZ_FILE" >/dev/null; then
  new=$(find "$mnt" -maxdepth 1 -name '*.app' | head -n 1)
  if [ -n "$new" ] && ditto "$new" "$UTZ_TARGET.new"; then ready=yes; fi
  hdiutil detach "$mnt" -force >/dev/null
fi
osascript -e 'tell application id "dev.agenthub.desktop" to quit' >/dev/null 2>&1
sleep 1
pkill -U "$(id -u)" -f '[a]gent-hub-desktop'
if [ $ready = yes ] && mv "$UTZ_TARGET" "$UTZ_TARGET.old"; then
  if mv "$UTZ_TARGET.new" "$UTZ_TARGET"; then rm -rf "$UTZ_TARGET.old"; else mv "$UTZ_TARGET.old" "$UTZ_TARGET"; fi
fi
rm -rf "$UTZ_TARGET.new"; rmdir "$mnt" 2>/dev/null
open "$UTZ_TARGET"
`;

const REPLACE_APPIMAGE = `
n=0; while kill -0 "$UTZ_PID" 2>/dev/null && [ $n -lt 80 ]; do sleep 0.5; n=$((n+1)); done
if cp "$UTZ_FILE" "$UTZ_TARGET.new" && chmod +x "$UTZ_TARGET.new"; then mv -f "$UTZ_TARGET.new" "$UTZ_TARGET"; else rm -f "$UTZ_TARGET.new"; fi
exec "$UTZ_TARGET" >/dev/null 2>&1
`;

/** The command that waits for this server to end, installs the file and opens the app again. */
export function handoverCommand({ file, installed, pid = process.pid, platform = process.platform, env = process.env }) {
  const vars = { UTZ_FILE: file, UTZ_PID: String(pid), UTZ_KIND: installed.kind, UTZ_TARGET: installed.target };
  if (platform === 'win32') {
    const system = env.SystemRoot || 'C:\\Windows';
    return { command: `${system}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, args: ['-NoProfile', '-NonInteractive', '-Command', START_WAITING], vars };
  }
  return { command: '/bin/sh', args: ['-c', installed.kind === 'app' ? REPLACE_APP : REPLACE_APPIMAGE], vars };
}

export function startHandover(options) {
  const { command, args, vars } = handoverCommand(options);
  const env = { ...(options.env || process.env), ...vars };
  // These belong to the running room, not to the app that opens next.
  for (const key of Object.keys(env)) if (/^AGENT_HUB_|^AHUB_/.test(key)) delete env[key];
  const windows = (options.platform || process.platform) === 'win32';
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: !windows, stdio: 'ignore', windowsHide: true, env, cwd: path.dirname(options.file) });
    child.once('error', (err) => reject(fail(500, `The installer could not be started: ${err.message}`)));
    if (windows) child.once('exit', (code) => (code ? reject(fail(500, 'The installer could not be started.')) : resolve()));
    else child.once('spawn', () => { child.unref(); resolve(); });
  });
}
