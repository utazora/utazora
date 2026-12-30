import assert from 'node:assert/strict';
import test from 'node:test';
import { buildValidatedLocalHubUrl, parseValidatedHubUrl, sanitizeAuthToken } from '../src/hub-url.mjs';

test('A room is reached at the address that was given, and at no odd one', () => {
  for (const [given, used] of [
    ['', 'http://127.0.0.1:18790'],
    ['http://localhost:18790/', 'http://localhost:18790'],
    ['http://0.0.0.0:5', 'http://127.0.0.1:5'],
    ['http://[::1]:5/', 'http://[::1]:5'],
    ['http://[fe80::1]:5/x', 'http://[fe80::1]:5/x'],
    ['http://agent_hub:18790', 'http://agent_hub:18790'], // the name of a Docker Compose service
    ['https://rooms.example/a/b//', 'https://rooms.example/a/b'],
  ]) assert.equal(parseValidatedHubUrl(given), used);
  for (const odd of ['nonsense', 'ftp://rooms.example', 'http://name:word@rooms.example']) assert.throws(() => parseValidatedHubUrl(odd), /Utazora URL/);

  assert.equal(buildValidatedLocalHubUrl('192.168.1.9', 80), 'http://192.168.1.9:80');
  assert.equal(buildValidatedLocalHubUrl('rooms.example', 99_999), 'http://127.0.0.1:18790');
  assert.equal(sanitizeAuthToken(' abc-123 '), 'abc-123');
  assert.equal(sanitizeAuthToken('abc\r\nx-more: 1'), '');
});
