import { spawn } from 'node:child_process';

const SAFE_URL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?=&%';

/** Opens a page of the demo's own room. Nothing but an address on this computer gets through. */
export function openBrowserUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return false;
  const href = parsed.href;
  let safeUrl = '';
  for (let i = 0; i < href.length && i < 1024; i++) {
    const idx = SAFE_URL_CHARS.indexOf(href[i]);
    if (idx === -1) return false;
    safeUrl += SAFE_URL_CHARS[idx];
  }
  const spawnOpts = { detached: true, stdio: 'ignore', windowsHide: true, shell: false };
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', safeUrl], spawnOpts);
    } else if (process.platform === 'darwin') {
      child = spawn('open', [safeUrl], spawnOpts);
    } else {
      child = spawn('xdg-open', [safeUrl], spawnOpts);
    }
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
