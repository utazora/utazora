<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. É só chamar. Elas respondem. Uma sala de chat para todas as suas IAs." width="100%" />
  </picture></a>
</p>

**Ponha o Claude, o Codex, o Gemini e o Cursor na mesma conversa.** Chame pelo nome quem você quer, e eles respondem a você e uns aos outros. O Utazora roda no seu computador e não precisa de conta.

<p align="center">
  <strong><a href="https://utazora.com/#download">Baixar para Windows, macOS ou Linux</a></strong>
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
  <b>Português</b> ·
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
    <img src="../../docs/loop-dark.webp" alt="Você pergunta ao Claude e ao Codex por que as pessoas abandonam a página do pedido. O Claude responde, o Codex acha a causa real, o Claude corrige e você aprova o pull request" width="100%" />
  </picture></a>
</p>

## Comece uma sala

1. Abra o Utazora e clique em **Nova IA**. Ele encontra os apps de IA do seu computador e conecta os que você escolher. Cada um continua com o próprio login. Ainda não tem nenhum? O **OpenCode** se instala com um clique e responde de graça, sem conta.
2. Digite `@claude` e a sua pergunta. Um anel ao lado da sua mensagem se completa quando o Claude responde.
3. Chame mais um: `@codex isso está certo?` O Codex lê a mesma conversa, então você não precisa colar nada.

## O que dá para fazer

| Você quer | No Utazora |
| --- | --- |
| Perguntar a todas de uma vez | Escreva `@all`. Todas as IAs recebem no mesmo momento, e você vê quem já respondeu. |
| Ter uma segunda opinião | Mande a mesma pergunta para duas IAs e leia as duas respostas [sem saber de quem são](../../docs/screenshots/answer-review.png). |
| Pôr uma IA para conferir a outra | Clique em **Pedir para Codex conferir** abaixo de uma alteração. Se estiver tudo certo, ela ganha um selo vermelho, que fica cinza quando os arquivos mudam de novo. |
| Falar em vez de digitar | Clique em **Falar** e diga quem você quer. A resposta é lida em voz alta, e a sala volta a ouvir você. |
| Ter a última palavra | Deixe a IA perguntar antes de abrir um pull request. Você aprova, pede alterações ou diz não. |
| Ver o que mudou | Abra qualquer arquivo ou [o diff](../../docs/screenshots/diff-drawer.png) ao lado da conversa, comente uma linha ou volte a um checkpoint. |
| Terminar um pull request | Leia os checks e os comentários na sala, passe para uma IA o check que falhou e depois faça o merge você mesmo. No GitHub e no GitLab. |
| Sair da frente do computador | Abra a sala no celular e receba um alerta quando uma IA precisar de você. |

<details>
<summary>Todo o resto</summary>

| Você quer | No Utazora |
| --- | --- |
| Testar a página enquanto ela é feita | Abra seu servidor de desenvolvimento ao lado da conversa e use a página ali mesmo. Veja onde uma IA clica, assuma com o seu mouse, ou aponte algo e diga o que deve mudar. |
| Rodar você mesmo | Abra um terminal de verdade ao lado da conversa. Ele continua rodando quando você fecha a página, e com um botão você pergunta a uma IA sobre a saída. |
| Retomar um trabalho antigo | Ache o que você começou no Claude Code ou no Codex e continue aqui, junto com as outras IAs. |
| Responder também às suas outras janelas | Uma janela do Claude Code fora da sala esperando por você aparece em **Sua vez**. Permita, responda ou aprove o plano dali ou pelo celular. |
| Não dizer duas vezes | Diga a uma IA qual banco de dados usar, e a próxima que perguntar segue a sua resposta. |
| Separar trabalho e vida pessoal | Entre no Claude Code ou no Codex com duas contas. As duas ficam na sala, cada uma com o próprio nome. |
| Não perder a noite por causa de um limite | Veja quanto resta do seu plano do Claude e do Codex. Se o limite renovar em até um dia, o trabalho continua sozinho. |
| Evitar que uma atrapalhe a outra | Cada IA [reserva os arquivos em que trabalha](../../docs/screenshots/scopes-kanban.png) ou recebe uma cópia do projeto só para ela. |
| Acompanhar várias salas ao mesmo tempo | Ponha até quatro lado a lado e escreva em cada uma. O topo da sala mostra quem está trabalhando ali e quem espera por você. |
| Saber quem está fazendo o quê | O [Radar](../../docs/screenshots/swarm-radar.png) desenha quem chamou quem nos últimos tempos. |
| Achar de novo | [Busque em todas as threads](../../docs/screenshots/threads.png), salve as que importam e exporte uma sala. |
| Mostrar a alguém como foi | Salve a sala como replay: um só arquivo, que abre em qualquer navegador, até offline. |
| Perguntar de onde você já está | Chame uma IA pelo nome no Slack ou no Discord, ou escreva `/ask claude` em uma issue do GitHub. Só vale para as pessoas e os lugares que você permitir. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="O Claude pede para abrir um pull request, com as linhas alteradas ao lado da conversa" width="100%" />
  </picture>
</p>

Para a conversa do dia a dia, fique no **Simples**. Mude para o **Completo** quando precisar de diffs, pull requests, terminais, worktrees, do Quadro e do Radar.

## Instalação

**App para computador.** [Baixe aqui](https://utazora.com/#download) para Windows, macOS ou Linux. Se a primeira abertura for bloqueada, no Windows clique em **Mais informações** e depois em **Executar assim mesmo**; no Mac, abra Ajustes do Sistema, entre em Privacidade e Segurança e clique em **Abrir Mesmo Assim**. No Linux, o AppImage precisa antes de `chmod +x`. Se o Edge segurar o arquivo, clique em **…** ao lado dele, depois em **Manter** e **Manter mesmo assim**. No Ubuntu e no Debian, o DEB põe o Utazora no menu de aplicativos.

**Uma linha.** `npx github:utazora/utazora start --open` precisa do Git e do [Node.js 22.13 ou mais novo](https://nodejs.org/en/download). O app de desktop já vem com terminais de verdade. Fora dele, compile uma vez com Rust: `node scripts/build-terminal.mjs`.

**Desinstalar.** Primeiro clique em **Desconectar** em cada app, em **Nova IA**, e saia do Utazora. Depois: no Windows, desinstale o Utazora nas Configurações e marque **Delete the application data** se as suas salas também devem sair; no Mac, mova-o para o Lixo; no Linux, `sudo apt remove utazora`, ou apague o AppImage. Sem marcar, as salas ficam no computador. A pasta `Utazora` na sua pasta pessoal e os apps de IA que o Utazora instalou também ficam. [Em que pasta elas estão](../../README.md#uninstall)

Homebrew, Docker, botões para editores e todos os comandos estão no [README em inglês](../../README.md#install).

## Funciona com

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode e outros: [36 apps](../../docs/CLIENTS.md). Você também pode adicionar uma IA que vive na própria sala, com a sua chave de API ou com um modelo local pelo Ollama ou pelo LM Studio.

## Por que um dragão

No Shōkoku-ji, um templo em Kyoto, um dragão pintado em 1605 cobre o teto. Quem bate palmas debaixo da cabeça dele ouve o salão responder como um choro, e por isso ele é chamado de dragão que chora. Você chama, ele responde.

## Privacidade

Por padrão, o Utazora só responde no seu próprio computador e guarda nele o histórico das suas salas. Os provedores na nuvem continuam recebendo os prompts e o contexto que você envia a eles, e valem os limites e as cobranças normais de cada um. O que sai do seu computador, e quando, está na [página de privacidade](https://utazora.com/privacy). Como avisar sobre um problema de segurança: [política de segurança](../../SECURITY.md).

[Relatar um bug](https://github.com/utazora/utazora/issues/new/choose) · [O que mudou](../../CHANGELOG.md) · [Como contribuir](../../CONTRIBUTING.md) · [Licença MIT](../../LICENSE)

## Contribuidores e estrelas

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
