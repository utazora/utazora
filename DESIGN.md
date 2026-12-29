# Design System — Utazora

This document records the visual, brand, and interaction standards for Utazora's zero-dependency Web UI (`src/public/index.html`, `src/public/assets/app.css`), native desktop/mobile wrappers (`desktop/`, `mobile/`), standalone HTML replays (`src/db.mjs`), and public showcase (`docs/`).

## The idea

In Kyoto there is a temple hall with a dragon painted on the ceiling. Clap under it and the echo sounds like its cry. That is this product: **you call, they answer.** The name joins *uta* (song) and *sora* (sky).

Everything people see should feel made by a hand that cares, and still be quick to read. Soul goes into the moments that matter: the first empty room, calling an AI, an answer arriving, finishing a job. The working screen between those moments stays calm.

## Colour

Ink, paper and one red sun.

| Role | Dark | Light |
|---|---|---|
| Canvas | `#0d0c10` | `#fbf8f0` |
| Rail | `#121116` | `#f2ecdf` |
| Surface | `#1a181e` | `#fffdf8` |
| Text | `#f4efe6` | `#16141a` |
| Red sun (mark, focus, the one signal) | `#ff3b2f` | `#d2301f` |
| Main button | `#d2301f` | `#d2301f` |

- Red belongs to the room: the mark, the main button, focus, the seal, and "someone is being called". Never use it for an AI or as decoration.
- Every AI has one colour, the same in the list, on its messages and in every @mention (`agentHueClass` in `mentions.js`). Claude is clay, Codex green, Gemini blue, Grok violet, Cursor teal. Others get one from their name.
- Green works or approved, amber waits on you, red text failed. Status colours appear on dots and short words, not on borders or fills.
- Use the variables in `app.css`. No new hex values in components. All text meets WCAG AA (4.5:1).

## Themes

Every theme is another sky for the same sun. The table above is Ink Night and Paper Day.

| Theme | Idea | What makes it its own |
|---|---|---|
| Neon Rain | Rain on black glass | Edges drawn in light, a lit tube where you are, almost no round corners |
| Indigo Sea | A woodblock print in one blue | Cream lines on indigo, the sun behind carved waves |
| Manga Page | A printed comic page | Ink outlines, hard shadows, square corners, dots instead of grey |

- `data-theme` on `<html>` says dark or light, `data-look` names the theme. A new theme is one block of variables at the end of `app.css` and one line in `themes.js`.
- A theme changes surfaces, lines, text, code and AI colours, corners and shadows. The sun stays red and stays the only accent. An AI keeps its colour family.
- The drawn sky (`sky-*.svg`) lies under the room list, only where there is room for the whole sun, and never under text. An empty room has the dragon and its sun, so the sky steps aside.
- `test/looks.test.mjs` works out the contrast of every theme from `app.css`. Text needs 4.5:1, edges of fields and the focus ring 3:1.
- In a rule with `font: … var(--font-mono)`, set no other font property after it. Text size could not follow otherwise, and the test says so.

## Mark, name and painting

- `src/public/favicon.svg` is the one vector mark: the dragon's head in front of the sun. It is copied to `docs/assets/`, `desktop/welcome/` and `mobile/welcome/`.
- `brand/icon-*.png` are the drawn app icons: the cut-out head up to 48 px, the painting from 64 px. `node scripts/build-icons.mjs` packs them into `launcher/agent-hub.ico`.
- `wordmark.svg` is the drawn name. Use it as a mask so it takes the text colour. If the owner gives a room its own name, that name shows as normal text.
- `dragon-dark.webp` and `dragon-light.webp` are the brush painting. It appears once, large, in an empty room and on the website. Never shrink it below 200 px, crop the head, tint it or repeat it as a pattern.

## Movement

- Things move only to show what happened. 120 to 240 ms, `var(--ease)`, transform and opacity only.
- One slower moment is allowed: the dragon paints itself once in an empty room.
- A decision you approve gets a red seal, pressed on once (`.seal`). A paper is signed that way in Japan. Only an approval has it.
- Nothing loops except a small sign that an AI is working. `prefers-reduced-motion` turns all of it off.

## Words

Short and plain, for someone who has never seen a terminal. Speak to users of every AI, not one of them. No exclamation marks, no jokes in errors, no "powered by AI" talk.

## Public website and repository

The public site uses the ink canvas, the painted dragon, the drawn name and a real picture of the app in the first screen. See [asset credits](./docs/assets/credits.txt) for the font and icon licenses.

The [demo room](./docs/index.html#sandbox) is part of the first screen and plays a [short script](./docs/room.js): press a name, the sun rings, that AI answers. It needs no account and sends nothing. The GitHub star count comes from the public repository API. Headings are brush lettering saved as SVG, with the same words as text for screen readers. The Kyoto section makes its clap in the browser, without a sound file. Pictures of the app are real, with sample data. The comparisons and guides are written in `site/pages/` and get the same frame from `node scripts/build-site.mjs`: a drawn heading, the answer in the first sentence, then the tasks one by one. Keep the [banner](./docs/banner-dark.webp) and [social preview](./docs/social-preview.png) in step with the first screen.

## Interface Architecture

1. **Sequence Coordinate Rail**: Fixed left margin displaying tabular `#001`..`#999` sequence coordinates and 24-hour timestamps (`>= 5.5:1` contrast in both themes) for direct cross-agent referencing (`#42` jump buttons).
2. **One colour per AI**: Agents map to 8 CSS hue classes (`.hue-0`..`.hue-7` + `.hue-system`) with zero inline styles under strict CSP (`style-src 'self'`).
3. **Honest Presence Decay**: Computed live from active `hub_wait` listeners and `last_seen` timestamps (`listening` -> `working`/`online` -> `idle` -> `offline`). Subdued states use theme surface/ink tokens instead of opacity dimming so contrast stays WCAG AA compliant.
4. **Swarm Radar & Handoff Swimlane (`src/public/assets/graph.js`)**: Radial inline `<svg class="radar-svg">` centered on the Hub with orbiting agent nodes, directed `@mention` arcs, lease indicators, and a filterable handoff swimlane below. Each node names its status, so there is no legend.
5. **Kanban Scope Board & Dependency DAG (`src/public/assets/views.js`)**: List and 4-column Kanban views (`Active`, `Blocked`, `Done`, `Released`) displaying glob path chips and `depends_on` dependencies. `Ready` marks a scope only once everything it depends on is done (`hub_claim_ready`).
6. **Proposal Approval Gates & Ack Receipts (`src/public/assets/views.js`)**: Flat hairline-separated proposal controls with one primary action (`Approve`) and restrained secondary/destructive controls, plus compact ack receipt summaries.
7. **Needs You Inbox & Live MCP Protocol Inspector (`src/public/assets/views.js`, `inspector.js`)**: One drawer for everything that asks for the owner, in the order *Waiting on you*, *Ready to review*, *Notices*. The topbar count covers only the first group. The `Mod+Shift+L` MCP trace inspector is separate.
8. **Inline Diff Review Chips (`src/public/assets/kitchen.js`)**: Click-to-comment diff lines inside Kitchen Inspector attach `file:L<n>` review chips directly above the composer.
9. **Opt-In Procedural Audio & Keyboard Cockpit (`src/public/assets/sound.js`, `keys.js`, `shortcuts.js`)**: Synthesized Web Audio micro-chimes with topbar mute toggle and cross-OS keyboard shortcuts (`Mod+1..6`, `Mod+K`, `Mod+Shift+L`, `Mod+Alt+M`, `/`, `c`, `?`). Each can get other keys. Write the usual ones in a tooltip, as in `Terminal (Ctrl+J)`: the page puts the changed ones in.
10. **Self-contained session replay** in `src/db.mjs` uses a standalone HTML player with speed controls, a timeline, synchronized radar and theme toggle. SHA-256 CSP hashes protect the embedded scripts and styles.

## Keeping It Simple

- A row or card shows one or two actions. The rest go in its "…" menu.
- A number or status has one home. Don't repeat it in the sidebar, the header and a drawer.
- Say "room" and "session" in the interface. "Channel" and "workspace" stay in MCP tools, REST routes and code.
- Say what happened and what to do next. Leave out internal terms such as hop ceiling, circuit breaker or runner.
- Hide what the viewer cannot use: owner actions for teammates (`data-owner-only`), developer tools in Simple mode (`data-dev-only`), filters on an empty list.
- Buttons use Title Case in dialogs and Settings, and sentence case in the chat and in "…" menus.

## Technical Constraints

- Zero external fonts, icon packs, audio files, or npm dependencies in the app. Pictures are files in `src/public/assets/`.
- Strict Content Security Policy: `script-src 'self'; style-src 'self'` (no `unsafe-inline`), enforced in CI by `scripts/check-repo.mjs` across all HTML shells (`src/public/index.html`, `desktop/welcome/index.html`, `mobile/welcome/index.html`, `docs/index.html`).
- Zero undefined CSS custom properties (`var(--*)`), enforced in CI across `app.css`, `startup.css`, `welcome.css`, and `docs/site.css`.
- Responsive breakpoints: 3-column desktop (`>1120px`), slide-over roster drawer (`<=1120px`), wrapping mobile topbar + dual drawers + bottom view bar (`<=780px`, overflow-free at `390px`).
- Respects `@media (prefers-reduced-motion: reduce)` across all transitions and scroll behaviors.
