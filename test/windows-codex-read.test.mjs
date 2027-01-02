import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAutoSafe } from '../src/runners/protected.mjs';

const cwd = process.cwd();
const opts = { cwd, allowedRoots: [cwd] };
function request(command) {
  const display = JSON.stringify(command).replace(/[$^]/g, (ch) => '"' + "'" + ch + "'" + '"');
  const prefix = JSON.stringify('C:\\Program Files\\PowerShell\\7\\pwsh.exe') + ' -Command ';
  return { command: prefix + display, cwd, commandActions: [{ type: 'unknown', command }] };
}

test('auto_safe recognizes literal Codex PowerShell reads only on Windows', () => {
  for (const cmd of [
    "rg --count '^' 'README.md'",
    "rg -n -e '[[:blank:]]+$' README.md",
    'rg -n "alpha|beta" README.md',
    "rg -C 1 'a|b' 'docs/two words.md' -m 7",
    'Get-FileHash -Algorithm SHA256 README.md',
    'Test-Path README.md',
  ]) {
    const input = request(cmd);
    const result = evaluateAutoSafe('exec_command', input, opts);
    if (process.platform === 'win32') assert.equal(result.allow, true, cmd);
    else assert.equal(result.reason.includes('literal workspace'), false);
  }
});

test('auto_safe keeps ambiguous and nonliteral PowerShell requests gated', () => {
  for (const cmd of [
    "rg 'a|b' README.md | Select-Object Name",
    "rg 'a|b' README.md > result.txt",
    "rg 'a|b' --pre filter README.md",
    "rg 'a|b' ../other.txt",
    "rg 'a|b' .env",
    "rg 'a|b' .git/config",
    "rg 'a|b' README.md; git push",
    'rg "a|$env:USER" README.md',
    "rg 'a|b' README.md $(Get-Date)",
    'Get-FileHash -InputStream sample',
    'Test-Path ../other',
    'Test-Path *.md',
  ]) assert.equal(evaluateAutoSafe('exec_command', request(cmd), opts).allow, false, cmd);

  const input = request('rg "a|b" README.md');
  for (const commandActions of [undefined, [], [{ command: 'rg other' }], [...input.commandActions, ...input.commandActions]]) {
    assert.equal(evaluateAutoSafe('exec_command', { ...input, commandActions }, opts).allow, false);
  }
  assert.equal(evaluateAutoSafe('exec_command', input, { cwd, allowedRoots: [] }).allow, false);
});
