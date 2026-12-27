// Writes the three files that `winget install Utazora` needs, for one release.
//   node scripts/winget.mjs <version> <SHA256SUMS.txt> <folder>
// Check them with `winget validate <folder>`, then send the folder to microsoft/winget-pkgs under manifests/u/Utazora/Utazora/<version>.
import fs from 'node:fs';
import path from 'node:path';

const [version, sums, out] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || '') || !sums || !out) {
  console.error('Usage: node scripts/winget.mjs <version> <SHA256SUMS.txt> <folder>');
  process.exit(1);
}
const file = `Utazora_${version}_x64-setup.exe`;
const hash = fs.readFileSync(sums, 'utf8').split(/\r?\n/).map((line) => /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim())).find((m) => m?.[2] === file)?.[1];
if (!hash) {
  console.error(`${sums} has no checksum for ${file}`);
  process.exit(1);
}

const ID = 'Utazora.Utazora';
const REPO = 'https://github.com/ichikuruma22-star/agent-hub';
const manifest = (type, body) => `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.1.10.0.schema.json

PackageIdentifier: ${ID}
PackageVersion: ${version}
${body}
ManifestType: ${type}
ManifestVersion: 1.10.0
`;

fs.mkdirSync(out, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(out, name), text);
write(`${ID}.yaml`, manifest('version', 'DefaultLocale: en-US'));
write(`${ID}.installer.yaml`, manifest('installer', `InstallerType: nullsoft
Scope: user
InstallModes:
- interactive
- silent
- silentWithProgress
UpgradeBehavior: install
ProductCode: Utazora
Installers:
- Architecture: x64
  InstallerUrl: ${REPO}/releases/download/v${version}/${file}
  InstallerSha256: ${hash.toUpperCase()}`));
write(`${ID}.locale.en-US.yaml`, manifest('defaultLocale', `PackageLocale: en-US
Publisher: Utazora
PublisherUrl: ${REPO}
PublisherSupportUrl: ${REPO}/issues
PackageName: Utazora
PackageUrl: ${REPO}
License: MIT
LicenseUrl: ${REPO}/blob/main/LICENSE
ShortDescription: One chat room for all your AIs.
Description: Put Claude, Codex, Gemini and Cursor in the same chat, say who you want by name, and they answer you and each other. It runs on your computer and needs no account.
Moniker: utazora
Tags:
- ai
- chat
- claude
- codex
- coding-agent
- gemini
- mcp
ReleaseNotesUrl: ${REPO}/releases/tag/v${version}`));
console.log(`winget files for ${version} are in ${out}`);
