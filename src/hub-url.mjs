// The address and the key of a room, checked letter by letter before anything is sent there.
export const LOOPBACK_HOST_LITERALS = new Map([
  ['127.0.0.1', '127.0.0.1'],
  ['localhost', 'localhost'],
  ['::1', '[::1]'],
  ['[::1]', '[::1]'],
  ['0.0.0.0', '127.0.0.1'],
]);
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._~+/=-';
const HOST_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789._-:';
const URL_PATH_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?#[]@!$&'()*+,;=%";

export function rebuildFromAlphabet(raw, alphabet, maxLen = 512) {
  const s = String(raw || '');
  if (s.length > maxLen) return null;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const idx = alphabet.indexOf(s[i]);
    if (idx === -1) return null;
    out += alphabet[idx];
  }
  return out;
}

export function stripTrailingSlashes(raw) {
  const s = String(raw || '');
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1;
  return end === s.length ? s : s.slice(0, end);
}

export function sanitizeAuthToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return rebuildFromAlphabet(s, TOKEN_ALPHABET, 512) || '';
}

export function buildValidatedLocalHubUrl(rawHost, rawPort) {
  const portNum = Number(rawPort);
  const safePort = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 18790;
  const hostKey = String(rawHost || '').trim().toLowerCase();
  const literalLoopback = LOOPBACK_HOST_LITERALS.get(hostKey);
  if (literalLoopback) return `http://${literalLoopback}:${safePort}`;
  // Support explicit numeric IPv4 LAN bind addresses via validated octets (0..255)
  const parts = hostKey.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p))) {
    const octets = parts.map((p) => Number.parseInt(p, 10));
    if (octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return `http://${octets.join('.')}:${safePort}`;
    }
  }
  return `http://127.0.0.1:${safePort}`;
}

export function parseValidatedHubUrl(rawUrl, fallbackUrl = 'http://127.0.0.1:18790') {
  const candidate = stripTrailingSlashes(String(rawUrl || '').trim());
  if (!candidate) return fallbackUrl;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid Utazora URL: ${candidate}`);
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
    throw new Error(`Unsupported Utazora URL: ${candidate}`);
  }
  const proto = parsed.protocol === 'https:' ? 'https:' : 'http:';
  const hostKey = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const portNum = parsed.port ? Number.parseInt(parsed.port, 10) : 0;
  const portPart = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? `:${portNum}` : '';
  const rawPath = parsed.pathname && parsed.pathname !== '/' ? stripTrailingSlashes(parsed.pathname) : '';
  const safePath = rawPath ? rebuildFromAlphabet(rawPath, URL_PATH_ALPHABET, 512) : '';
  if (safePath === null) throw new Error(`Unsupported Utazora URL path: ${candidate}`);
  const literalLoopback = LOOPBACK_HOST_LITERALS.get(hostKey);
  if (literalLoopback) return `${proto}//${literalLoopback}${portPart}${safePath}`;
  const safeHost = rebuildFromAlphabet(hostKey, HOST_ALPHABET, 255);
  if (!safeHost) throw new Error(`Unsupported Utazora URL host: ${candidate}`);
  return `${proto}//${safeHost.includes(':') ? `[${safeHost}]` : safeHost}${portPart}${safePath}`;
}
