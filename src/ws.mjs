// The part of the WebSocket protocol (RFC 6455) the terminals and the live page need: text both ways, pictures out, no extensions.
import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const PING_MS = 30_000;

export const isWebSocketRequest = (req) =>
  req.method === 'GET' && String(req.headers.upgrade || '').toLowerCase() === 'websocket';

/** Answers an upgrade with a plain HTTP error. */
export function refuseWebSocket(socket, status, message) {
  const body = JSON.stringify({ error: message });
  const names = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 503: 'Service Unavailable' };
  socket.on('error', () => {});
  socket.end(
    `HTTP/1.1 ${status} ${names[status] || 'Error'}\r\nContent-Type: application/json; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
}

function frame(opcode, payload) {
  const { length } = payload;
  const head = Buffer.alloc(length < 126 ? 2 : length < 65_536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (length < 126) head[1] = length;
  else if (length < 65_536) {
    head[1] = 126;
    head.writeUInt16BE(length, 2);
  } else {
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([head, payload]);
}

/**
 * Finishes the handshake. The caller has already checked who is asking.
 * @returns {{ send(data: string | Buffer): void, close(code?: number, reason?: string): void, waiting: number, open: boolean } | null}
 */
export function acceptWebSocket(req, socket, head, { maxBytes = 1_048_576, onMessage, onClose = () => {} }) {
  const key = String(req.headers['sec-websocket-key'] || '');
  if (!isWebSocketRequest(req) || req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
    refuseWebSocket(socket, 400, 'Bad WebSocket request');
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.setTimeout(0);
  socket.setNoDelay(true);
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

  let open = true;
  let answered = true;
  let input = Buffer.alloc(0);
  let parts = [];
  let partBytes = 0;

  const end = () => {
    if (!open) return;
    open = false;
    clearInterval(ping);
    onClose();
  };
  const close = (code = 1000, reason = '') => {
    if (!open) return;
    const payload = Buffer.concat([Buffer.alloc(2), Buffer.from(reason).subarray(0, 120)]);
    payload.writeUInt16BE(code, 0);
    socket.end(frame(8, payload));
    // A page that never answers must not keep the connection.
    setTimeout(() => socket.destroy(), 1_000).unref();
    end();
  };
  const ping = setInterval(() => {
    if (!answered) {
      socket.destroy();
      return end();
    }
    answered = false;
    socket.write(frame(9, Buffer.alloc(0)));
  }, PING_MS);
  ping.unref();

  const receive = (opcode, fin, payload) => {
    if (opcode === 8) return close(1000);
    if (opcode === 9) return socket.write(frame(10, payload));
    if (opcode === 10) return;
    if ((opcode === 0) !== parts.length > 0) return close(1002);
    parts.push(payload);
    partBytes += payload.length;
    if (partBytes > maxBytes) return close(1009);
    if (!fin) return;
    const message = Buffer.concat(parts);
    parts = [];
    partBytes = 0;
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(message);
    } catch {
      return close(1007);
    }
    onMessage(text);
  };

  const read = (chunk) => {
    answered = true;
    input = input.length ? Buffer.concat([input, chunk]) : chunk;
    while (open && input.length >= 2) {
      const fin = Boolean(input[0] & 0x80);
      const opcode = input[0] & 0x0f;
      let length = input[1] & 0x7f;
      let at = 2;
      if (length === 126) {
        if (input.length < 4) return;
        length = input.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (input.length < 10) return;
        length = Number(input.readBigUInt64BE(2));
        at = 10;
      }
      // Browsers always mask, and none of the reserved bits or other kinds were agreed on.
      const known = opcode <= 1 || (opcode >= 8 && opcode <= 10 && fin && length < 126);
      if (input[0] & 0x70 || !(input[1] & 0x80) || !known) return close(1002);
      if (length > maxBytes) return close(1009);
      if (input.length < at + 4 + length) return;
      const mask = input.subarray(at, at + 4);
      const payload = Buffer.from(input.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < length; i += 1) payload[i] ^= mask[i & 3];
      input = input.subarray(at + 4 + length);
      receive(opcode, fin, payload);
    }
  };

  socket.on('data', read);
  socket.on('error', () => socket.destroy());
  socket.on('close', end);
  // Data that came with the request waits until the caller holds the connection.
  if (head?.length) queueMicrotask(() => read(head));

  return {
    send(data) {
      if (open) socket.write(typeof data === 'string' ? frame(1, Buffer.from(data)) : frame(2, data));
    },
    close,
    get waiting() {
      return socket.writableLength;
    },
    get open() {
      return open;
    },
  };
}
