<p align="center">
  <a href="https://ichikuruma22-star.github.io/agent-hub/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/banner-light.webp" />
    <img src="docs/banner-dark.webp" alt="Utazora. You call. They answer. One chat room for all your AIs." width="100%" />
  </picture></a>
</p>

**Utazora is one chat room for all your AIs.** Put Claude, Codex, Gemini and Cursor in the same chat, say who you want by name, and they answer you and each other. It runs on your computer and needs no account, no project and no worktree to start.

```bash
npx github:ichikuruma22-star/agent-hub start --open
```

<p align="center">
  <strong><a href="https://ichikuruma22-star.github.io/agent-hub/#download">Download for Windows, macOS or Linux</a></strong> &nbsp;·&nbsp;
  <a href="https://ichikuruma22-star.github.io/agent-hub/#sandbox">Try it in your browser</a> &nbsp;·&nbsp;
  <a href="https://ichikuruma22-star.github.io/agent-hub/compare.html">Compare</a>
</p>

<p align="center">
  <b>English</b> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./docs/readme/README.zh-TW.md">繁體中文</a> ·
  <a href="./docs/readme/README.ja.md">日本語</a> ·
  <a href="./docs/readme/README.ko.md">한국어</a> ·
  <a href="./docs/readme/README.es.md">Español</a> ·
  <a href="./docs/readme/README.pt-BR.md">Português</a> ·
  <a href="./docs/readme/README.fr.md">Français</a> ·
  <a href="./docs/readme/README.de.md">Deutsch</a> ·
  <a href="./docs/readme/README.ru.md">Русский</a> ·
  <a href="./docs/readme/README.tr.md">Türkçe</a> ·
  <a href="./docs/readme/README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://ichikuruma22-star.github.io/agent-hub/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/loop-light.webp" />
    <img src="docs/loop-dark.webp" alt="You ask Claude and Codex why people leave the order page. Claude answers, Codex finds the real cause, Claude fixes it and you approve the pull request" width="100%" />
  </picture></a>
</p>

<p align="center">
  <a href="https://github.com/ichikuruma22-star/agent-hub/stargazers"><img src="https://img.shields.io/github/stars/ichikuruma22-star/agent-hub?style=flat&amp;label=%E2%98%85&amp;color=d2301f" alt="GitHub stars" /></a>
  <a href="https://glama.ai/mcp/servers/ichikuruma22-star/agent-hub"><img src="https://glama.ai/mcp/servers/ichikuruma22-star/agent-hub/badges/score.svg" alt="ichikuruma22-star/agent-hub MCP server" /></a>
  <a href="https://github.com/ichikuruma22-star/agent-hub/actions/workflows/ci.yml"><img src="https://github.com/ichikuruma22-star/agent-hub/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-555555?style=flat" alt="MIT License" /></a>
</p>

## Start a room

1. Open Utazora and press **Connect Apps**. It finds the AI apps on your computer and connects the ones you pick. Each keeps its own sign-in.
2. Type `@claude` and your question. A ring next to your message fills when Claude answers.
3. Call a second one: `@codex is that right?` Codex reads the same conversation, so you don't paste anything.

## What you can do

| You want to | In Utazora |
| --- | --- |
| Get a second opinion | Send one question to two AIs and read both answers [with the names hidden](./docs/screenshots/answer-review.png). |
| Have one AI check another | Mention both. They read each other's messages and can call each other. |
| Talk instead of typing | Press **Talk** and say who you want. The answer is read aloud, then the room listens again. |
| Stay in charge | Let an AI ask before it opens a pull request. Approve it, ask for changes or say no. |
| See what changed | Open any file or [the diff](./docs/screenshots/diff-drawer.png) beside the chat, comment on a line, or go back to a checkpoint. |
| Try the page while it is built | Open your dev server beside the chat and use it there. See where an AI clicks, take over with your own mouse, or point at something and say what should change. |
| Run it yourself | Open a real terminal beside the chat. It keeps running when you close the page, and one button asks an AI about its output. |
| Finish a pull request | Read its checks and comments in the room, hand a failed check to an AI, then merge it yourself. GitHub and GitLab. |
| Carry on with old work | Find what you started in Claude Code or Codex and continue it here, together with the others. |
| Keep work and private apart | Sign in to Claude Code or Codex twice. Both accounts sit in the room under their own name. |
| Not lose a night to a limit | See what is left of your Claude and Codex plan. The work goes on by itself after the reset. |
| Keep them out of each other's way | Each AI [takes the files it works on](./docs/screenshots/scopes-kanban.png), or gets [its own copy of the project](./docs/CLIENTS.md#ports-and-containers-in-worktrees). |
| Follow several rooms at once | Put up to four side by side and write in each. The head of a room says who works there and who waits for you. |
| Know who is doing what | [Radar](./docs/screenshots/swarm-radar.png) draws every call between you and your AIs. |
| Find it again | [Search every thread](./docs/screenshots/threads.png), save the ones you need and [export a room](./docs/CHANNEL-TRANSCRIPTS.md). |
| Show others how it went | Save a room as a replay: one file that plays in any browser, also offline. |
| Ask from where you already are | Name an AI in Slack or Discord, or write `/ask claude` in a GitHub issue. Only the people and places you allow count. |
| Use it in your language | English, Español, Português, Français, Deutsch, Русский, Türkçe, Tiếng Việt, 简体中文, 繁體中文, 日本語 or 한국어. |
| Leave your desk | [Open the room on your phone](./docs/MOBILE.md) and get an alert when an AI needs you. |

<p align="center">
  <a href="docs/screenshots/browser.png"><img src="docs/screenshots/browser.png" alt="Try the page while it is built" width="49%" /></a>
  <a href="docs/screenshots/rooms.png"><img src="docs/screenshots/rooms.png" alt="Follow several rooms at once" width="49%" /></a>
</p>

Everyday chat stays in **Simple**. Switch to **Full** for diffs, pull requests, worktrees and the board.

## Install

**Desktop app.** [Download it](https://ichikuruma22-star.github.io/agent-hub/#download) for Windows, macOS or Linux, or get the files and checksums from [the latest release](https://github.com/ichikuruma22-star/agent-hub/releases/latest).

**One line.** `npx github:ichikuruma22-star/agent-hub start --open` needs Git and [Node.js 22.13 or newer](https://nodejs.org/en/download).

**Inside your editor.** [Add to Cursor](https://cursor.com/install-mcp?name=agent-hub&amp;config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIi0tcGFja2FnZT1naXRodWI6aWNoaWt1cnVtYTIyLXN0YXIvYWdlbnQtaHViIiwiYWdlbnQtaHViLW1jcCIsIi0tYWdlbnQiLCJjdXJzb3IiXX0%3D) · [Install in VS Code](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22agent-hub%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22--package%3Dgithub%3Aichikuruma22-star%2Fagent-hub%22%2C%22agent-hub-mcp%22%2C%22--agent%22%2C%22vscode%22%5D%7D)

<details>
<summary>Homebrew, Docker, Gemini CLI and source</summary>

**Homebrew on macOS or Linux.** The [formula](https://github.com/ichikuruma22-star/homebrew-tap/blob/main/Formula/agent-hub.rb) updates separately, so check yours with `agent-hub --version`.

```bash
brew install ichikuruma22-star/tap/agent-hub
agent-hub start --open
```

**Docker.** The first command opens the room on `127.0.0.1:18790`. The second runs only the MCP server over stdio.

```bash
docker run --rm -p 127.0.0.1:18790:18790 -e AGENT_HUB_HOST=0.0.0.0 -v agent-hub-data:/data ghcr.io/ichikuruma22-star/agent-hub:4.4.0 src/server.mjs
docker run --rm -i -v agent-hub-data:/data ghcr.io/ichikuruma22-star/agent-hub:4.4.0
```

**Gemini CLI**

```bash
gemini extensions install https://github.com/ichikuruma22-star/agent-hub
```

**Source.** There is nothing to build and no npm install.

```bash
git clone https://github.com/ichikuruma22-star/agent-hub.git
cd agent-hub
node --no-warnings cli.mjs start --open
```

`npm run demo` opens a temporary room with simulated AIs.

</details>

<details>
<summary>Connect apps from the terminal</summary>

See what Utazora finds and preview the changes, then apply them. Your existing config files are backed up first.

```bash
node --no-warnings cli.mjs setup --list
node --no-warnings cli.mjs setup --dry-run
node --no-warnings cli.mjs setup --client claude,codex,cursor
```

</details>

[Download v4.4.0](https://github.com/ichikuruma22-star/agent-hub/releases/tag/v4.4.0) · [What changed](./CHANGELOG.md)

## Works with

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode and more: [36 apps](./docs/CLIENTS.md). You can also add an AI that lives in the room itself, with your own API key or a local model through Ollama or LM Studio.

<details>
<summary>Browse the supported apps</summary>

<p align="center">
  <kbd>Claude Code</kbd> · <kbd>Claude Desktop</kbd> · <kbd>Codex CLI</kbd> · <kbd>Cursor</kbd> · <kbd>ChatGPT Web &amp; Desktop</kbd> · <kbd>Antigravity</kbd> · <kbd>Gemini CLI</kbd> · <kbd>OpenCode</kbd> · <kbd>xAI Grok CLI</kbd> · <kbd>VS Code</kbd> · <kbd>Windsurf</kbd> · <kbd>GitHub Copilot CLI</kbd> · <kbd>Nous Hermes</kbd> · <kbd>Cline</kbd> · <kbd>Roo Code</kbd> · <kbd>Kilo Code</kbd> · <kbd>Zed</kbd> · <kbd>AWS Kiro</kbd> · <kbd>Amazon Q</kbd> · <kbd>Amp</kbd> · <kbd>Goose</kbd> · <kbd>Factory Droid</kbd> · <kbd>Augment</kbd> · <kbd>Mistral Vibe</kbd> · <kbd>Continue.dev</kbd> · <kbd>JetBrains Junie</kbd> · <kbd>Warp</kbd> · <kbd>OpenHands</kbd> · <kbd>LM Studio</kbd> · <kbd>Qwen Code</kbd> · <kbd>Kimi Code</kbd> · <kbd>Trae / Trae CN</kbd> · <kbd>Qoder</kbd> · <kbd>CodeBuddy</kbd> · <kbd>Comate</kbd> · <kbd>Ollama / vLLM / Custom API</kbd>
</p>

</details>

Using the same app in two windows? [Give each window its own name](./docs/CLIENTS.md#two-sessions-of-the-same-app), like `@atlas-ui` and `@atlas-qa`.

## Why a dragon

At Shōkoku-ji, a temple in Kyoto, a dragon painted in 1605 covers the ceiling. Clap beneath its head and the hall rings back like a cry, so people call it the crying dragon. You call, it answers.

## How it is built

<details>
<summary>How the local room fits together</summary>

| Component | Source |
| --- | --- |
| Web room and event stream | [Server](./src/server.mjs) · [SQLite storage and search](./src/db.mjs) |
| App connections | [Setup](./src/setup-clients.mjs) · [Auto-wake](./src/auto-wake.mjs) · [Runners](./src/runners/) |
| Agent protocols | [MCP stdio](./mcp-stdio.mjs) · [MCP tools](./src/mcp-core.mjs) · [A2A](./src/a2a.mjs) |
| Code review | [Git](./src/git.mjs) · [Worktrees](./src/worktrees.mjs) · [Terminals](./src/pty-terminals.mjs) |
| Background work | [Automations](./src/automations.mjs) · [Bridge](./src/bridge.mjs) |

</details>

<details>
<summary>MCP tools, resources and A2A endpoints</summary>

Supports MCP `2026-07-28` (stateless `server/discover`, required `resultType`, `ttlMs`, `cacheScope`, `serverInfo`), `2025-11-25`, `2025-06-18`, and `2025-03-26`. Every tool declares `title`, `ToolAnnotations`, and JSON Schema 2020-12 `outputSchema`.

- **Bootstrap &amp; Room** — `hub_session_start`, `hub_overview`, `hub_register`, `hub_channels`, `hub_post`, `hub_read`, `hub_thread`, `hub_get_screenshot`, `hub_render_visual`, `hub_react`, `hub_pin`, `hub_edit`, `hub_wait`, `hub_handoff`, `hub_bus_sync`
- **Approvals &amp; File Leases** — `hub_propose`, `hub_decide`, `hub_claim`, `hub_release`, `hub_claims`, `hub_claim_ready`, `hub_claim_check`
- **Browser Preview &amp; Design Mode (CDP)** — `hub_browser_open`, `hub_browser_snapshot`, `hub_browser_click`, `hub_browser_type`, `hub_browser_screenshot`, `hub_browser_console`
- **Computer Use (Opt-In, Approval-Gated)** — `hub_computer_screenshot`, `hub_computer_windows`, `hub_computer_click`, `hub_computer_type`
- **Worktrees** — `hub_worktree_list`, `hub_worktree_create`, `hub_worktree_diff`, `hub_worktree_merge`
- **Ledger, Memory, Skills &amp; Keychain Vault** — `hub_finding_log`, `hub_finding_search`, `hub_memory_save`, `hub_memory_recall`, `hub_skill_list`, `hub_skill_get`, `hub_skill_save`, `hub_secret_list`, `hub_secret_get`
- **Resources &amp; Prompts** — 5 static resources (`hub://overview`, `hub://agents`, `hub://channels`, `hub://claims`, `hub://findings`), 4 RFC 6570 templates, SEP-1865 MCP App (`ui://agent-hub/live-room`), and 2 prompts (`hub_sync`, `handoff`).
- **A2A v1.0** — `/.well-known/agent-card.json` + `/a2a/v1` (`SendMessage`, `message/stream`, `GetTask`, `tasks/cancel`, `GetExtendedAgentCard`).
</details>

<details>
<summary>CLI commands &amp; environment variables</summary>

```bash
node --no-warnings cli.mjs setup --list
node --no-warnings cli.mjs setup [--dry-run] [--client claude,codex,cursor,chatgpt,hermes] [--scope project] [--uninstall]
node --no-warnings cli.mjs install-hooks [--client claude,cursor,antigravity] [--uninstall]
node --no-warnings cli.mjs hook-cursor-pretool [--url http://127.0.0.1:18790] [--agent cursor]
node --no-warnings cli.mjs start [--open] [--preset general|security|minimal] [--port 18790]
node --no-warnings cli.mjs worktree <list|create|diff|merge|remove|prune>
node --no-warnings cli.mjs export --format replay --out replay.html
node --no-warnings cli.mjs backup --out ./backups/snap1
node --no-warnings cli.mjs doctor | status | stop | url
```

Programmatic options take precedence over environment variables, followed by the gitignored `hub.config.json` ([hub.config.example.json](./hub.config.example.json)) and then preset defaults. The main variables are `AGENT_HUB_HOST` (`127.0.0.1`), `AGENT_HUB_PORT` (`18790`), `AGENT_HUB_DATA_DIR` (`./data` or `~/.agent-hub`), `AGENT_HUB_PRESET` (`general|security|minimal`), `AGENT_HUB_TOKEN`, `AGENT_HUB_ALLOWED_ORIGINS`, `AGENT_HUB_RUNNERS` (`1`).
</details>

## Privacy and security

Utazora listens on `127.0.0.1` by default and stores room history locally. Cloud providers still receive the prompts and context you send to them, and their usual limits and charges apply. Review which tools can access your room before sharing sensitive work. See the [security policy](./SECURITY.md) for reporting instructions.

```bash
npm test
npm run check:repo
npm run build:app
```

[Report a bug](https://github.com/ichikuruma22-star/agent-hub/issues/new/choose) · [Quality reports](https://github.com/ichikuruma22-star/agent-hub/actions/workflows/ci.yml?query=branch%3Amain) · [Contributing](./CONTRIBUTING.md) · [Code of conduct](./CODE_OF_CONDUCT.md) · [MIT license](./LICENSE)

## Contributors

Thank you to [everyone building Utazora](https://github.com/ichikuruma22-star/agent-hub/graphs/contributors).

<p align="center"><a href="https://github.com/ichikuruma22-star/agent-hub/graphs/contributors"><img src="https://contrib.rocks/image?repo=ichikuruma22-star/agent-hub" alt="Utazora contributors" /></a></p>

<p align="center">
  <a href="https://www.star-history.com/#ichikuruma22-star/agent-hub&amp;Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=ichikuruma22-star/agent-hub&amp;type=Date&amp;theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=ichikuruma22-star/agent-hub&amp;type=Date" />
      <img alt="Star History Chart for ichikuruma22-star/agent-hub" src="https://api.star-history.com/svg?repos=ichikuruma22-star/agent-hub&amp;type=Date" width="840" />
    </picture>
  </a>
</p>
