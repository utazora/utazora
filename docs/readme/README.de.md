<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Du rufst. Sie antworten. Ein Chatraum für alle deine KIs." width="100%" />
  </picture></a>
</p>

**Hol Claude, Codex, Gemini und Cursor in denselben Chat.** Ruf beim Namen, wen du brauchst: Sie antworten dir und einander. Utazora läuft auf deinem Computer und braucht kein Konto.

<p align="center">
  <strong><a href="https://utazora.com/#download">Download für Windows, macOS oder Linux</a></strong>
</p>

```bash
npx github:utazora/utazora start --open
```

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="../../README.zh-CN.md">简体中文</a> ·
  <a href="./README.zh-TW.md">繁體中文</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
  <a href="./README.pt-BR.md">Português</a> ·
  <a href="./README.fr.md">Français</a> ·
  <b>Deutsch</b> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.tr.md">Türkçe</a> ·
  <a href="./README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Du fragst Claude und Codex, warum Leute die Bestellseite verlassen. Claude antwortet, Codex findet die wahre Ursache, Claude behebt sie, und du genehmigst den Pull Request" width="100%" />
  </picture></a>
</p>

## Einen Raum starten

1. Öffne Utazora und klick auf **KI holen**. Utazora findet die KI-Apps auf deinem Computer und verbindet die, die du auswählst. Jede behält ihre eigene Anmeldung. Noch keine da? **OpenCode** ist mit einem Klick installiert und antwortet kostenlos, ohne Konto.
2. Tippe `@claude` und deine Frage. Neben deiner Nachricht ist ein Ring. Er füllt sich, wenn Claude antwortet.
3. Ruf eine zweite KI dazu: `@codex stimmt das?` Codex liest dasselbe Gespräch, du musst also nichts hin und her kopieren.

## Was du damit machen kannst

| Du willst | In Utazora |
| --- | --- |
| Alle auf einmal fragen | Schreib `@all`. Jede KI bekommt es im selben Moment, und du siehst, wer schon geantwortet hat. |
| Eine zweite Meinung | Stell zwei KIs dieselbe Frage und lies beide Antworten [mit verdeckten Namen](../../docs/screenshots/answer-review.png). |
| Eine KI von einer anderen prüfen lassen | Drück **Von Codex prüfen lassen** unter einer Änderung. Ist alles gut, bekommt sie ein rotes Siegel. Es wird grau, sobald sich die Dateien wieder ändern. |
| Reden statt tippen | Klick auf **Reden** und sag, wen du brauchst. Die Antwort wird vorgelesen, danach hört der Raum wieder zu. |
| Das letzte Wort haben | Lass eine KI fragen, bevor sie einen Pull Request öffnet. Du genehmigst ihn, forderst Änderungen an oder lehnst ab. |
| Sehen, was sich geändert hat | Öffne jede Datei oder [den Diff](../../docs/screenshots/diff-drawer.png) neben dem Chat, kommentier eine Zeile oder geh zu einem Checkpoint zurück. |
| Einen Pull Request zu Ende bringen | Lies Checks und Kommentare im Raum und gib einen fehlgeschlagenen Check an eine KI. Am Ende mergst du selbst. Mit GitHub und GitLab. |
| Weg vom Schreibtisch | Öffne den Raum auf dem Handy und bekomm eine Mitteilung, wenn eine KI dich braucht. |

<details>
<summary>Alles andere</summary>

| Du willst | In Utazora |
| --- | --- |
| Die Seite ausprobieren, während sie entsteht | Öffne deinen Dev-Server neben dem Chat und bedien die Seite gleich dort. Du siehst, wo eine KI klickt, übernimmst mit deiner eigenen Maus oder zeigst auf etwas und sagst, was sich ändern soll. |
| Selbst Befehle ausführen | Öffne ein echtes Terminal neben dem Chat. Es läuft weiter, wenn du die Seite schließt, und mit einem Klick fragst du eine KI nach der Ausgabe. |
| Mit alter Arbeit weitermachen | Such heraus, was du in Claude Code oder Codex angefangen hast, und mach hier damit weiter, zusammen mit den anderen. |
| Auch deinen anderen Fenstern antworten | Wartet ein Fenster von Claude Code außerhalb des Raums auf dich, steht es unter **Du bist dran**. Erlaube, antworte oder genehmige den Plan dort oder am Handy. |
| Nichts zweimal sagen | Sag einer KI, welche Datenbank ihr nehmt. Die nächste, die fragt, hält sich an deine Antwort. |
| Arbeit und Privates trennen | Melde dich bei Claude Code oder Codex zweimal an. Beide Konten sind im Raum, jedes unter seinem eigenen Namen. |
| Keine Nacht an ein Limit verlieren | Du siehst, was von deinem Abo bei Claude und Codex noch übrig ist. Wird das Limit innerhalb eines Tages wieder frei, geht die Arbeit von allein weiter. |
| Dass sie sich nicht in die Quere kommen | Jede KI [belegt die Dateien, an denen sie arbeitet](../../docs/screenshots/scopes-kanban.png), oder bekommt ihre eigene Kopie des Projekts. |
| Mehrere Räume im Blick behalten | Stell bis zu vier nebeneinander und schreib in jedem. Oben im Raum steht, wer dort arbeitet und wer auf dich wartet. |
| Wissen, wer gerade was macht | Das [Radar](../../docs/screenshots/swarm-radar.png) zeichnet, wer zuletzt wen gerufen hat. |
| Etwas wiederfinden | [Durchsuch alle Threads](../../docs/screenshots/threads.png), merk dir die, die du brauchst, und exportier einen Raum. |
| Anderen zeigen, wie es lief | Speicher einen Raum als Replay: eine Datei, die in jedem Browser läuft, auch offline. |
| Von da aus fragen, wo du schon bist | Nenn eine KI in Slack oder Discord beim Namen oder schreib `/ask claude` in ein GitHub-Issue. Es zählen nur Leute und Orte, die du erlaubst. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude fragt, ob er einen Pull Request öffnen darf. Die geänderten Zeilen stehen neben dem Chat" width="100%" />
  </picture>
</p>

Für den Chat im Alltag reicht **Einfach**. Für Diffs, Pull Requests, Terminals, Worktrees, das Board und das Radar wechselst du zu **Komplett**.

## Installieren

**Desktop-App.** [Lad sie herunter](https://utazora.com/#download), für Windows, macOS oder Linux. Wird der erste Start blockiert, klick unter Windows auf **Weitere Informationen** und dann auf **Trotzdem ausführen**. Am Mac öffnest du in den Systemeinstellungen „Datenschutz & Sicherheit“ und klickst auf **Dennoch öffnen**. Das AppImage für Linux braucht vorher `chmod +x`. Hält Edge die Datei zurück, klick daneben auf **…**, dann auf **Beibehalten** und **Trotzdem beibehalten**. Unter Ubuntu und Debian bringt das DEB Utazora ins App-Menü.

**Eine Zeile.** `npx github:utazora/utazora start --open` braucht Git und [Node.js 22.13 oder neuer](https://nodejs.org/en/download). In der Desktop-App sind echte Terminals schon dabei. Sonst baust du sie einmal mit Rust: `node scripts/build-terminal.mjs`.

**Deinstallieren.** Klick zuerst unter **KI holen** bei jeder App auf **Trennen** und beende Utazora. Danach: Unter Windows deinstallierst du Utazora in den Einstellungen und setzt den Haken bei **Delete the application data**, wenn auch deine Räume wegsollen. Am Mac legst du es in den Papierkorb. Unter Linux: `sudo apt remove utazora`, oder das AppImage löschen. Ohne den Haken bleiben deine Räume auf dem Computer. Der Ordner `Utazora` in deinem Benutzerordner und KI-Apps, die Utazora installiert hat, bleiben auch. [In welchem Ordner sie liegen](../../README.md#uninstall)

Homebrew, Docker, Buttons für Editoren und alle Befehle stehen in der [englischen README](../../README.md#install).

## Läuft mit

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode und mehr: [36 Apps](../../docs/CLIENTS.md). Du kannst auch eine KI hinzufügen, die direkt im Raum lebt, mit deinem eigenen API-Schlüssel oder einem lokalen Modell über Ollama oder LM Studio.

## Warum ein Drache

Im Shōkoku-ji, einem Tempel in Kyoto, füllt ein Drache die ganze Decke, gemalt im Jahr 1605. Wer unter seinem Kopf in die Hände klatscht, hört die Halle antworten, und es klingt wie ein Schrei. Deshalb heißt er der schreiende Drache. Du rufst, er antwortet.

## Datenschutz

Utazora ist von Haus aus nur auf deinem eigenen Computer erreichbar und speichert dort auch den Verlauf deiner Räume. Cloud-Anbieter bekommen trotzdem die Prompts und den Kontext, die du ihnen schickst, und es gelten ihre üblichen Limits und Preise. Was deinen Computer verlässt und wann, steht auf der [Datenschutzseite](https://utazora.com/privacy). So meldest du ein Sicherheitsproblem: [Sicherheitsrichtlinie](../../SECURITY.md).

[Bug melden](https://github.com/utazora/utazora/issues/new/choose) · [Was sich geändert hat](../../CHANGELOG.md) · [Mitmachen](../../CONTRIBUTING.md) · [MIT-Lizenz](../../LICENSE)

## Mitwirkende und Sterne

<p align="center"><a href="https://github.com/utazora/utazora/graphs/contributors"><img src="https://contrib.rocks/image?repo=utazora/utazora&amp;columns=12" alt="Utazora contributors" /></a></p>

<p align="center">
  <a href="https://www.star-history.com/#utazora/utazora&amp;Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=utazora/utazora&amp;type=Date&amp;theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=utazora/utazora&amp;type=Date" />
      <img alt="Star history chart for utazora/utazora" src="https://api.star-history.com/svg?repos=utazora/utazora&amp;type=Date" width="840" />
    </picture>
  </a>
</p>
