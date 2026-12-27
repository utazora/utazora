<p align="center">
  <a href="https://ichikuruma22-star.github.io/agent-hub/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. É só chamar. Elas respondem. Uma sala de chat para todas as suas IAs." width="100%" />
  </picture></a>
</p>

**O Utazora é uma sala de chat para todas as suas IAs.** Ponha o Claude, o Codex, o Gemini e o Cursor na mesma conversa, chame pelo nome quem você quer, e eles respondem a você e uns aos outros. Ele roda no seu computador e, para começar, não precisa de conta, de projeto nem de worktree.

```bash
npx github:ichikuruma22-star/agent-hub start --open
```

<p align="center">
  <strong><a href="https://ichikuruma22-star.github.io/agent-hub/#download">Baixar para Windows, macOS ou Linux</a></strong> &nbsp;·&nbsp;
  <a href="https://ichikuruma22-star.github.io/agent-hub/#sandbox">Testar no navegador</a>
</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="../../README.zh-CN.md">简体中文</a> ·
  <a href="./README.zh-TW.md">繁體中文</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
  <b>Português</b> ·
  <a href="./README.fr.md">Français</a> ·
  <a href="./README.de.md">Deutsch</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.tr.md">Türkçe</a> ·
  <a href="./README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://ichikuruma22-star.github.io/agent-hub/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Você pergunta ao Claude e ao Codex por que as pessoas abandonam a página do pedido. O Claude responde, o Codex acha a causa real, o Claude corrige e você aprova o pull request" width="100%" />
  </picture></a>
</p>

## Comece uma sala

1. Abra o Utazora e clique em **Conectar apps**. Ele encontra os apps de IA do seu computador e conecta os que você escolher. Cada um continua com o próprio login.
2. Digite `@claude` e a sua pergunta. Um anel ao lado da sua mensagem se completa quando o Claude responde.
3. Chame mais um: `@codex isso está certo?` O Codex lê a mesma conversa, então você não precisa colar nada.

## O que dá para fazer

| Você quer | No Utazora |
| --- | --- |
| Ter uma segunda opinião | Mande a mesma pergunta para duas IAs e leia as duas respostas [sem saber de quem são](../../docs/screenshots/answer-review.png). |
| Pôr uma IA para conferir a outra | Mencione as duas. Elas leem as mensagens uma da outra e podem chamar uma à outra. |
| Falar em vez de digitar | Clique em **Falar** e diga quem você quer. A resposta é lida em voz alta, e a sala volta a ouvir você. |
| Ter a última palavra | Deixe a IA perguntar antes de abrir um pull request. Você aprova, pede alterações ou diz não. |
| Ver o que mudou | Abra qualquer arquivo ou [o diff](../../docs/screenshots/diff-drawer.png) ao lado da conversa, comente uma linha ou volte a um checkpoint. |
| Testar a página enquanto ela é feita | Abra seu servidor de desenvolvimento ao lado da conversa e use a página ali mesmo. Veja onde uma IA clica, assuma com o seu mouse, ou aponte algo e diga o que deve mudar. |
| Rodar você mesmo | Abra um terminal de verdade ao lado da conversa. Ele continua rodando quando você fecha a página, e com um botão você pergunta a uma IA sobre a saída. |
| Terminar um pull request | Leia os checks e os comentários na sala, passe para uma IA o check que falhou e depois faça o merge você mesmo. No GitHub e no GitLab. |
| Retomar um trabalho antigo | Ache o que você começou no Claude Code ou no Codex e continue aqui, junto com as outras IAs. |
| Separar trabalho e vida pessoal | Entre no Claude Code ou no Codex com duas contas. As duas ficam na sala, cada uma com o próprio nome. |
| Não perder a noite por causa de um limite | Veja quanto resta do seu plano do Claude e do Codex. Quando o limite renova, o trabalho continua sozinho. |
| Evitar que uma atrapalhe a outra | Cada IA [reserva os arquivos em que trabalha](../../docs/screenshots/scopes-kanban.png) ou recebe uma cópia do projeto só para ela. |
| Acompanhar várias salas ao mesmo tempo | Ponha até quatro lado a lado e escreva em cada uma. O topo da sala mostra quem está trabalhando ali e quem espera por você. |
| Saber quem está fazendo o quê | O [Radar](../../docs/screenshots/swarm-radar.png) desenha cada chamada entre você e suas IAs. |
| Achar de novo | [Busque em todas as threads](../../docs/screenshots/threads.png), salve as que importam e exporte uma sala. |
| Mostrar a alguém como foi | Salve a sala como replay: um só arquivo, que abre em qualquer navegador, até offline. |
| Perguntar de onde você já está | Chame uma IA pelo nome no Slack ou no Discord, ou escreva `/ask claude` em uma issue do GitHub. Só vale para as pessoas e os lugares que você permitir. |
| Usar no seu idioma | O app inteiro está em português e em mais onze idiomas. Ele segue o idioma do seu navegador. |
| Sair da frente do computador | Abra a sala no celular e receba um alerta quando uma IA precisar de você. |

<p align="center">
  <a href="../../docs/screenshots/browser.png"><img src="../../docs/screenshots/browser.png" alt="Testar a página enquanto ela é feita" width="49%" /></a>
  <a href="../../docs/screenshots/rooms.png"><img src="../../docs/screenshots/rooms.png" alt="Acompanhar várias salas ao mesmo tempo" width="49%" /></a>
</p>

Para a conversa do dia a dia, fique no **Simples**. Mude para o **Completo** quando precisar de diffs, pull requests, worktrees e do Quadro.

## Instalação

**App para computador.** [Baixe aqui](https://ichikuruma22-star.github.io/agent-hub/#download) para Windows, macOS ou Linux.

**Uma linha.** `npx github:ichikuruma22-star/agent-hub start --open` precisa do Git e do [Node.js 22.13 ou mais novo](https://nodejs.org/en/download).

Homebrew, Docker, botões para editores e todos os comandos estão no [README em inglês](../../README.md#install).

## Funciona com

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode e outros: [36 apps](../../docs/CLIENTS.md). Você também pode adicionar uma IA que vive na própria sala, com a sua chave de API ou com um modelo local pelo Ollama ou pelo LM Studio.

## Por que um dragão

No Shōkoku-ji, um templo em Kyoto, um dragão pintado em 1605 cobre o teto. Quem bate palmas debaixo da cabeça dele ouve o salão responder como um choro, e por isso ele é chamado de dragão que chora. Você chama, ele responde.

## Privacidade

Por padrão, o Utazora só responde no seu próprio computador e guarda nele o histórico das suas salas. Os provedores na nuvem continuam recebendo os prompts e o contexto que você envia a eles, e valem os limites e as cobranças normais de cada um. Como avisar sobre um problema de segurança: [política de segurança](../../SECURITY.md).

[Relatar um bug](https://github.com/ichikuruma22-star/agent-hub/issues/new/choose) · [O que mudou](../../CHANGELOG.md) · [Como contribuir](../../CONTRIBUTING.md) · [Licença MIT](../../LICENSE)
