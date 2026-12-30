<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Tú llamas. Ellas responden. Una sala de chat para todas tus IA." width="100%" />
  </picture></a>
</p>

**Reúne a Claude, Codex, Gemini y Cursor en el mismo chat.** Llama por su nombre a quien quieras: te responden a ti y también entre sí. Utazora funciona en tu equipo y no necesita cuenta.

<p align="center">
  <strong><a href="https://utazora.com/#download">Descargar para Windows, macOS o Linux</a></strong>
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
  <b>Español</b> ·
  <a href="./README.pt-BR.md">Português</a> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.tr.md">Türkçe</a> ·
  <a href="./README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Les preguntas a Claude y a Codex por qué la gente abandona la página de pedido. Claude responde, Codex encuentra la causa real, Claude la corrige y tú apruebas el pull request" width="100%" />
  </picture></a>
</p>

## Abre una sala

1. Abre Utazora y pulsa **Añadir IA**. Encuentra las apps de IA que hay en tu equipo y conecta las que elijas. Cada una conserva su propio inicio de sesión. ¿Aún no tienes ninguna? **OpenCode** se instala con un clic y responde gratis, sin cuenta.
2. Escribe `@claude` y tu pregunta. Junto a tu mensaje hay un anillo que se llena cuando Claude responde.
3. Llama a otra: `@codex ¿es así?` Codex lee la misma conversación, así que no tienes que pegar nada.

## Qué puedes hacer

| Quieres | En Utazora |
| --- | --- |
| Preguntar a todas a la vez | Escribe `@all`. Todas las IA lo reciben en el mismo momento y ves quién ha respondido. |
| Pedir una segunda opinión | Haz la misma pregunta a dos IA y lee las dos respuestas [sin ver de quién es cada una](../../docs/screenshots/answer-review.png). |
| Que una IA revise a otra | Pulsa **Pedir a Codex que lo revise** debajo de un cambio. Si está bien, recibe un sello rojo, que se vuelve gris cuando los archivos cambian otra vez. |
| Hablar en vez de escribir | Pulsa **Hablar** y di a quién quieres. La respuesta se lee en voz alta y luego la sala vuelve a escuchar. |
| Tener la última palabra | Haz que una IA te pregunte antes de abrir un pull request. Apruébalo, pide cambios o di que no. |
| Ver qué cambió | Abre cualquier archivo o [el diff](../../docs/screenshots/diff-drawer.png) junto al chat, comenta una línea o vuelve a un punto de control. |
| Terminar un pull request | Lee sus checks y comentarios en la sala, pásale a una IA el check que falló y fusiónalo tú. En GitHub y en GitLab. |
| Levantarte del escritorio | Abre la sala en tu teléfono y recibe una alerta cuando una IA te necesite. |

<details>
<summary>Todo lo demás</summary>

| Quieres | En Utazora |
| --- | --- |
| Probar la página mientras se hace | Abre tu servidor de desarrollo junto al chat y usa la página ahí mismo. Mira dónde hace clic una IA, toma el control con tu propio ratón, o señala algo y di qué debería cambiar. |
| Ejecutar algo por tu cuenta | Abre una terminal de verdad junto al chat. Sigue en marcha aunque cierres la página, y con un botón le preguntas a una IA por lo que muestra. |
| Retomar un trabajo anterior | Busca lo que empezaste en Claude Code o en Codex y continúalo aquí, junto con las demás IA. |
| Responder también a tus otras ventanas | Si una ventana de Claude Code fuera de la sala te espera, aparece en **Te toca**. Permite, responde o aprueba su plan desde ahí o desde el teléfono. |
| No decirlo dos veces | Dile a una IA qué base de datos usar y la siguiente que pregunte seguirá tu respuesta. |
| Separar el trabajo de lo personal | Inicia sesión dos veces en Claude Code o en Codex. Las dos cuentas están en la sala, cada una con su nombre. |
| No perder una noche por un límite | Mira cuánto te queda de tu plan de Claude y de Codex. Si el límite se renueva en menos de un día, el trabajo sigue solo. |
| Que no se estorben entre ellas | Cada IA [reserva los archivos en los que trabaja](../../docs/screenshots/scopes-kanban.png) o recibe su propia copia del proyecto. |
| Seguir varias salas a la vez | Pon hasta cuatro lado a lado y escribe en todas. Arriba de cada sala se ve quién está trabajando y quién te espera. |
| Saber quién hace qué | [Radar](../../docs/screenshots/swarm-radar.png) dibuja quién ha llamado a quién últimamente. |
| Volver a encontrar algo | [Busca en todos los hilos](../../docs/screenshots/threads.png), guarda los que necesites y exporta una sala. |
| Enseñar a otros cómo fue | Guarda una sala como repetición: un solo archivo que se reproduce en cualquier navegador, también sin conexión. |
| Preguntar desde donde ya estás | Nombra a una IA en Slack o Discord, o escribe `/ask claude` en un issue de GitHub. Solo cuentan las personas y los lugares que tú permitas. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude pide permiso para abrir un pull request, con las líneas cambiadas junto al chat" width="100%" />
  </picture>
</p>

Para el chat de cada día basta la vista **Simple**. Cambia a **Completa** para los diffs, los pull requests, las terminales, los worktrees, el tablero y el radar.

## Instalación

**App de escritorio.** [Descárgala](https://utazora.com/#download) para Windows, macOS o Linux. Si el primer arranque se bloquea, en Windows pulsa **Más información** y luego **Ejecutar de todas formas**; en un Mac, abre Ajustes del Sistema, entra en Privacidad y seguridad y pulsa **Abrir igualmente**. En Linux, el AppImage necesita antes `chmod +x`. Si Edge retiene el archivo, pulsa **…** a su lado, luego **Conservar** y **Mantener de todos modos**. En Ubuntu y Debian, el DEB pone Utazora en tu menú de aplicaciones.

**Una sola línea.** `npx github:utazora/utazora start --open` necesita Git y [Node.js 22.13 o posterior](https://nodejs.org/en/download). La app de escritorio ya trae terminales de verdad. En los demás casos, compílalas una vez con Rust: `node scripts/build-terminal.mjs`.

**Desinstalar.** Primero pulsa **Desconectar** en cada app, en **Añadir IA**, y sal de Utazora. Después: en Windows, desinstala Utazora en Configuración y marca **Delete the application data** si también quieres borrar tus salas; en un Mac, muévela a la Papelera; en Linux, `sudo apt remove utazora` o borra el AppImage. Sin esa casilla, tus salas se quedan en el equipo. También se quedan la carpeta `Utazora` de tu carpeta personal y las apps de IA que instaló Utazora. [En qué carpeta están](../../README.md#uninstall)

Homebrew, Docker, los botones para editores y todos los comandos están en el [README en inglés](../../README.md#install).

## Funciona con

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode y más: [36 apps](../../docs/CLIENTS.md). También puedes añadir una IA que vive en la propia sala, con tu clave de API o con un modelo local en Ollama o LM Studio.

## Por qué un dragón

En Shōkoku-ji, un templo de Kioto, un dragón pintado en 1605 cubre el techo. Si das una palmada bajo su cabeza, el salón la devuelve como un grito, y por eso lo llaman el dragón que grita. Tú llamas, él responde.

## Privacidad

Mientras no cambies nada, Utazora solo acepta conexiones de tu propio equipo y guarda ahí el historial de tus salas. Los proveedores en la nube sí reciben los prompts y el contexto que les envías, con sus límites y tarifas de siempre. Qué sale de tu equipo y cuándo está en la [página de privacidad](https://utazora.com/privacy). Para avisar de un problema de seguridad: [política de seguridad](../../SECURITY.md).

[Avisar de un bug](https://github.com/utazora/utazora/issues/new/choose) · [Novedades](../../CHANGELOG.md) · [Colaborar](../../CONTRIBUTING.md) · [Licencia MIT](../../LICENSE)

## Colaboradores y estrellas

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
