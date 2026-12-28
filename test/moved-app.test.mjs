import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { applyHooksConfig, isClientConfigured, repairAppPaths, setupClients } from '../src/setup-clients.mjs';

const posix = (p) => p.replaceAll('\\', '/');

function computer(t) {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "o'moved-"));
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const folder = (name) => path.join(homeDir, 'Programs', name, 'runtime');
  const install = (name) => {
    fs.mkdirSync(folder(name), { recursive: true });
    for (const file of ['mcp-stdio.mjs', 'cli.mjs']) fs.writeFileSync(path.join(folder(name), file), '');
    return folder(name);
  };
  const appDataDir = path.join(homeDir, 'AppData', 'Roaming');
  const env = { APPDATA: appDataDir };
  const connect = (rootDir, clients) => {
    const report = setupClients({
      clients, homeDir, appDataDir, env, detectCli: false, scope: 'user', config: { rootDir, port: 18790 },
      nodePath: path.join(homeDir, 'nodejs', 'node.exe'), stdioPath: path.join(rootDir, 'mcp-stdio.mjs'),
    });
    assert.ok(report.ok, JSON.stringify(report.results));
    return report.results;
  };
  return { homeDir, folder, install, connect, repair: (rootDir) => repairAppPaths({ rootDir, homeDir, appDataDir, env }) };
}

test('AI apps connected to Agent Hub start the room from the new folder after the update', (t) => {
  const pc = computer(t);
  const old = pc.install('Agent Hub');
  const kinds = ['claude', 'claude-desktop', 'codex', 'opencode', 'goose', 'continue', 'hermes', 'vibe', 'zed'];
  const results = pc.connect(old, kinds);
  assert.equal(new Set(results.map((r) => r.format)).size >= 7, true, 'every way to write settings is covered');
  for (const client of ['claude-code', 'cursor']) {
    applyHooksConfig({ client, homeDir: pc.homeDir, cliPath: path.join(old, 'cli.mjs'), nodePath: process.execPath });
  }
  const files = [...results.map((r) => r.path), path.join(pc.homeDir, '.claude', 'settings.json'), path.join(pc.homeDir, '.cursor', 'hooks.json')];
  const before = files.map((file) => fs.readFileSync(file, 'utf8'));

  const now = pc.install('Utazora');
  assert.deepEqual(pc.repair(now), [], 'nothing changes while the old app is still there');
  fs.rmSync(path.dirname(old), { recursive: true });
  assert.deepEqual(pc.repair(now).sort(), [...files].sort());

  files.forEach((file, i) => {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!text.includes('Agent Hub'), file);
    assert.equal(text.replaceAll('Utazora', ''), before[i].replaceAll('Agent Hub', '').replaceAll('Utazora', ''), 'only the folder changed');
    const dir = path.dirname(file);
    const kept = fs.readdirSync(dir).filter((name) => name.startsWith(`${path.basename(file)}.bak-`));
    assert.ok(kept.some((name) => fs.readFileSync(path.join(dir, name), 'utf8') === before[i]), 'the settings from before are kept next to it');
  });
  for (const r of results) assert.ok(isClientConfigured(r.path, r.format), r.path);
  assert.ok(fs.readFileSync(files.at(-1), 'utf8').includes(posix(path.join(now, 'cli.mjs'))));
  assert.deepEqual(pc.repair(now), [], 'the second start has nothing to do');
});

test('A room that is not the desktop app, and settings that are not from it, stay as they are', (t) => {
  const pc = computer(t);
  const file = path.join(pc.homeDir, '.cursor', 'mcp.json');
  const gone = path.join(pc.homeDir, 'elsewhere', 'agent-hub', 'mcp-stdio.mjs');
  const text = JSON.stringify({
    note: `see ${path.join(pc.folder('Agent Hub'), 'mcp-stdio.mjs')} please`,
    mcpServers: {
      'agent-hub': { command: 'node', args: [gone] },
      other: { command: 'node', args: [path.join(pc.folder('Agent Hub'), 'other.mjs')] },
    },
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  assert.deepEqual(pc.repair(pc.install('Utazora')), []);

  pc.connect(pc.folder('Agent Hub'), ['cursor']);
  const connected = fs.readFileSync(file, 'utf8');
  const source = path.join(pc.homeDir, 'agent-hub');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'mcp-stdio.mjs'), '');
  assert.deepEqual(pc.repair(source), []);
  assert.equal(fs.readFileSync(file, 'utf8'), connected);
});
