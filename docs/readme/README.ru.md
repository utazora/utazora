<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Позовите — отзовутся. Один чат для всех ваших ИИ." width="100%" />
  </picture></a>
</p>

**Соберите Claude, Codex, Gemini и Cursor в одном чате.** Обратитесь к нужному по имени, и они ответят вам и друг другу. Utazora работает на вашем компьютере, аккаунт не нужен.

<p align="center">
  <strong><a href="https://utazora.com/#download">Скачать для Windows, macOS или Linux</a></strong>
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
  <a href="./README.de.md">Deutsch</a> ·
  <b>Русский</b> ·
  <a href="./README.tr.md">Türkçe</a> ·
  <a href="./README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Вы спрашиваете Claude и Codex, почему люди уходят со страницы заказа. Claude отвечает, Codex находит настоящую причину, Claude её устраняет, а вы одобряете пул-реквест" width="100%" />
  </picture></a>
</p>

## Откройте комнату

1. Запустите Utazora и нажмите **Добавить ИИ**. Она найдёт ИИ-приложения на вашем компьютере и подключит те, которые вы выберете. Вход в каждом остаётся свой. Ещё нет ни одного? **OpenCode** ставится одним нажатием и отвечает бесплатно, без аккаунта.
2. Напишите `@claude` и свой вопрос. Когда Claude ответит, кольцо рядом с вашим сообщением заполнится.
3. Позовите второго: `@codex всё верно?` Codex читает тот же разговор, так что копировать ничего не нужно.

## Что можно делать

| Вы хотите | В Utazora |
| --- | --- |
| Узнать второе мнение | Задайте один вопрос двум ИИ и прочитайте оба ответа, [не зная, где чей](../../docs/screenshots/answer-review.png). |
| Поручить одному ИИ проверить другого | Нажмите **Попросить Codex проверить** под изменением. Если всё в порядке, на нём появится красная печать. Она станет серой, когда файлы снова изменятся. |
| Говорить, а не печатать | Нажмите **Голос** и скажите, кто вам нужен. Ответ прозвучит вслух, и комната снова начнёт слушать. |
| Оставить решение за собой | Пусть ИИ спросит вас, прежде чем открыть пул-реквест. Одобрите, запросите правки или откажите. |
| Увидеть, что изменилось | Откройте рядом с чатом любой файл или [diff](../../docs/screenshots/diff-drawer.png), оставьте комментарий к строке или вернитесь к чекпоинту. |
| Довести пул-реквест до конца | Читайте его проверки и комментарии в комнате, отдайте упавшую проверку ИИ, а потом слейте его сами. Работает с GitHub и GitLab. |
| Отойти от стола | Откройте комнату на телефоне, и вы получите уведомление, когда понадобитесь ИИ. |

<details>
<summary>Всё остальное</summary>

| Вы хотите | В Utazora |
| --- | --- |
| Попробовать страницу, пока её делают | Откройте рядом с чатом свой dev-сервер и пользуйтесь страницей прямо там. Видно, куда нажимает ИИ. Можно перехватить управление своей мышью или указать на что-нибудь и сказать, что изменить. |
| Запустить что-то своими руками | Откройте рядом с чатом настоящий терминал. Он продолжит работать, даже если закрыть страницу, а спросить ИИ о его выводе можно одной кнопкой. |
| Продолжить старую работу | Найдите то, что начали в Claude Code или Codex, и продолжайте здесь, вместе с остальными. |
| Разделить рабочее и личное | Войдите в Claude Code или Codex дважды. Оба аккаунта будут в комнате, каждый под своим именем. |
| Не потерять ночь из-за лимита | Видно, сколько осталось от вашего тарифа Claude и Codex. Если лимит сбросится в течение суток, работа продолжится сама. |
| Сделать так, чтобы ИИ не мешали друг другу | Каждый ИИ [занимает файлы, с которыми работает](../../docs/screenshots/scopes-kanban.png), или получает свою копию проекта. |
| Следить за несколькими комнатами сразу | Поставьте рядом до четырёх комнат и пишите в любую. В шапке комнаты видно, кто там работает и кто ждёт вас. |
| Знать, кто чем занят | [Радар](../../docs/screenshots/swarm-radar.png) рисует, кто кого недавно звал. |
| Найти это потом | [Ищите по всем тредам](../../docs/screenshots/threads.png), сохраняйте нужные и экспортируйте комнаты. |
| Показать другим, как всё было | Сохраните комнату как запись. Это один файл, который проигрывается в любом браузере, даже без интернета. |
| Спрашивать там, где вы уже сидите | Назовите ИИ в Slack или Discord либо напишите `/ask claude` в issue на GitHub. Сработает только у тех, кому вы разрешили, и только там, где вы разрешили. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude спрашивает, можно ли открыть пул-реквест. Изменённые строки видны рядом с чатом" width="100%" />
  </picture>
</p>

Для обычной переписки хватает режима **Простой**. Когда нужны diff, пул-реквесты, терминалы, worktree, доска и радар, переключитесь на **Полный**.

## Установка

**Приложение для компьютера.** [Скачайте его](https://utazora.com/#download) для Windows, macOS или Linux. Если первый запуск заблокирован, в Windows нажмите **Подробнее**, затем **Выполнить в любом случае**. На Mac откройте в Системных настройках раздел «Конфиденциальность и безопасность» и нажмите **Все равно открыть**. Файлу AppImage для Linux сначала нужен `chmod +x`. Если Edge задержал файл, нажмите рядом с ним **…**, затем **Сохранить** и **Все равно сохранить**. В Ubuntu и Debian пакет DEB добавит Utazora в меню приложений.

**Одной строкой.** Для `npx github:utazora/utazora start --open` нужны Git и [Node.js 22.13 или новее](https://nodejs.org/en/download). В настольном приложении настоящие терминалы уже есть. В остальных случаях соберите их один раз с Rust: `node scripts/build-terminal.mjs`.

**Удаление.** Сначала в разделе **Добавить ИИ** нажмите **Отключить** у каждого приложения и выйдите из Utazora. Затем: в Windows удалите Utazora в Параметрах и отметьте **Delete the application data**, если нужно убрать и комнаты; на Mac переместите её в Корзину; в Linux выполните `sudo apt remove utazora` или удалите AppImage. Без отметки комнаты останутся на компьютере. Папка `Utazora` в вашей домашней папке и ИИ-приложения, которые установила Utazora, тоже останутся. [В какой папке они лежат](../../README.md#uninstall)

Homebrew, Docker, кнопки для редакторов и все команды описаны в [английском README](../../README.md#install).

## С чем работает

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode и другие, всего [36 приложений](../../docs/CLIENTS.md). Ещё можно добавить ИИ, который живёт в самой комнате: с вашим API-ключом или с локальной моделью через Ollama или LM Studio.

## Почему дракон

Весь потолок в киотском храме Сёкоку-дзи занимает дракон, написанный в 1605 году. Если хлопнуть в ладоши под его головой, зал отзывается звуком, похожим на крик, поэтому дракона называют кричащим. Вы зовёте — он отзывается.

## Конфиденциальность

По умолчанию Utazora доступна только на вашем компьютере и там же хранит историю комнат. Облачные провайдеры по-прежнему получают промпты и контекст, которые вы им отправляете, и у них действуют их обычные лимиты и цены. Что и когда уходит с вашего компьютера, написано на [странице о конфиденциальности](https://utazora.com/privacy). Как сообщить о проблеме с безопасностью: [политика безопасности](../../SECURITY.md).

[Сообщить об ошибке](https://github.com/utazora/utazora/issues/new/choose) · [Что изменилось](../../CHANGELOG.md) · [Как помочь проекту](../../CONTRIBUTING.md) · [Лицензия MIT](../../LICENSE)

## Участники и звёзды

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
