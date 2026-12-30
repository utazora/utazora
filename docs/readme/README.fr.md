<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Vous appelez. Elles répondent. Un salon de discussion pour toutes vos IA." width="100%" />
  </picture></a>
</p>

**Réunissez Claude, Codex, Gemini et Cursor dans la même discussion.** Appelez qui vous voulez par son nom : les IA vous répondent, et se répondent entre elles. Utazora tourne sur votre ordinateur, sans compte à créer.

<p align="center">
  <strong><a href="https://utazora.com/#download">Télécharger pour Windows, macOS ou Linux</a></strong>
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
  <b>Français</b> ·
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
    <img src="../../docs/loop-dark.webp" alt="Vous demandez à Claude et à Codex pourquoi les gens quittent la page de commande. Claude répond, Codex trouve la vraie cause, Claude la corrige et vous approuvez la pull request" width="100%" />
  </picture></a>
</p>

## Ouvrir un salon

1. Ouvrez Utazora et cliquez sur **Ajouter une IA**. Il trouve les apps d’IA de votre ordinateur et relie celles que vous choisissez. Chacune garde sa propre connexion. Vous n’en avez pas encore ? **OpenCode** s’installe en un clic et répond gratuitement, sans compte.
2. Tapez `@claude` et votre question. Un anneau à côté de votre message se remplit quand Claude répond.
3. Appelez-en une deuxième : `@codex tu es d'accord ?` Codex lit la même conversation, vous n’avez donc rien à recopier.

## Ce que vous pouvez faire

| Vous voulez | Dans Utazora |
| --- | --- |
| Demander à tout le monde d’un coup | Écrivez `@all`. Chaque IA le reçoit au même moment, et vous voyez qui a répondu. |
| Un deuxième avis | Posez une question à deux IA et lisez les deux réponses [sans voir les noms](../../docs/screenshots/answer-review.png). |
| Qu’une IA en vérifie une autre | Cliquez sur **Faire vérifier par Codex** sous une modification. Si tout est bon, elle reçoit un sceau rouge, qui devient gris dès que les fichiers changent à nouveau. |
| Parler au lieu de taper | Cliquez sur **Parler** et dites qui vous voulez. La réponse est lue à voix haute, puis le salon écoute à nouveau. |
| Garder la main | Une IA peut vous demander avant d’ouvrir une pull request. Approuvez, demandez des changements ou dites non. |
| Voir ce qui a changé | Ouvrez un fichier ou [le diff](../../docs/screenshots/diff-drawer.png) à côté de la discussion, commentez une ligne ou revenez à un checkpoint. |
| Terminer une pull request | Lisez ses checks et ses commentaires dans le salon, confiez un check en échec à une IA, puis mergez-la vous-même. Avec GitHub et GitLab. |
| Quitter votre bureau | Ouvrez le salon sur votre téléphone et recevez une alerte quand une IA a besoin de vous. |

<details>
<summary>Tout le reste</summary>

| Vous voulez | Dans Utazora |
| --- | --- |
| Essayer la page pendant qu’elle se construit | Ouvrez votre serveur de développement à côté de la discussion et utilisez la page sur place. Voyez où une IA clique, prenez la main avec votre souris, ou pointez un élément et dites ce qui doit changer. |
| Lancer vos commandes vous-même | Ouvrez un vrai terminal à côté de la discussion. Il continue de tourner quand vous fermez la page, et un bouton suffit pour interroger une IA sur ce qu’il affiche. |
| Reprendre un travail commencé ailleurs | Retrouvez ce que vous avez commencé dans Claude Code ou Codex et continuez-le ici, avec les autres. |
| Répondre aussi à vos autres fenêtres | Une fenêtre Claude Code hors du salon vous attend ? Elle apparaît sous **À vous**. Autorisez, répondez ou approuvez son plan de là, ou depuis votre téléphone. |
| Ne pas le dire deux fois | Dites à une IA quelle base de données utiliser, et la suivante qui pose la question suit votre réponse. |
| Séparer le travail et le perso | Connectez-vous deux fois à Claude Code ou à Codex. Les deux comptes sont dans le salon, chacun sous son nom. |
| Ne pas perdre une nuit à cause d’une limite | Voyez ce qu’il reste de vos forfaits Claude et Codex. Si la limite se réinitialise dans la journée, le travail reprend tout seul. |
| Éviter qu’elles se gênent | Chaque IA [réserve les fichiers sur lesquels elle travaille](../../docs/screenshots/scopes-kanban.png), ou reçoit sa propre copie du projet. |
| Suivre plusieurs salons à la fois | Mettez-en jusqu’à quatre côte à côte et écrivez dans chacun. Le haut de chaque salon dit qui y travaille et qui vous attend. |
| Savoir qui fait quoi | Le [Radar](../../docs/screenshots/swarm-radar.png) dessine qui a appelé qui ces derniers temps. |
| Retrouver une conversation | [Cherchez dans tous les fils](../../docs/screenshots/threads.png), enregistrez ceux qu’il vous faut et exportez un salon. |
| Montrer comment ça s’est passé | Enregistrez un salon en replay : un seul fichier, qui se lit dans n’importe quel navigateur, même hors ligne. |
| Appeler une IA de là où vous êtes déjà | Nommez une IA dans Slack ou Discord, ou écrivez `/ask claude` dans une issue GitHub. Seuls comptent les personnes et les endroits que vous autorisez. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude demande à ouvrir une pull request, avec les lignes modifiées à côté de la discussion" width="100%" />
  </picture>
</p>

Pour discuter au quotidien, **Simple** suffit. Passez à **Complet** pour les diffs, les pull requests, les terminaux, les worktrees, le tableau et le Radar.

## Installer

**App de bureau.** [Téléchargez-la](https://utazora.com/#download) pour Windows, macOS ou Linux. Si le premier lancement est bloqué, cliquez sous Windows sur **Informations complémentaires**, puis sur **Exécuter quand même**. Sur Mac, ouvrez Réglages Système, puis Confidentialité et sécurité, et cliquez sur **Ouvrir quand même**. Sous Linux, l’AppImage a d’abord besoin de `chmod +x`. Si Edge retient le fichier, cliquez à côté sur **…**, puis sur **Conserver** et **Conserver quand même**. Sous Ubuntu et Debian, le DEB place Utazora dans votre menu d’applications.

**En une ligne.** `npx github:utazora/utazora start --open` demande Git et [Node.js 22.13 ou plus récent](https://nodejs.org/en/download). L’app de bureau contient déjà de vrais terminaux. Ailleurs, compilez-les une fois avec Rust : `node scripts/build-terminal.mjs`.

**Désinstaller.** Cliquez d’abord sur **Dissocier** pour chaque app, sous **Ajouter une IA**, puis quittez Utazora. Ensuite : sous Windows, désinstallez Utazora dans les Paramètres et cochez **Delete the application data** si vos salons doivent partir aussi ; sur Mac, mettez-la à la corbeille ; sous Linux, `sudo apt remove utazora`, ou supprimez l’AppImage. Sans la case cochée, vos salons restent sur l’ordinateur. Le dossier `Utazora` de votre dossier personnel et les apps d’IA installées par Utazora restent aussi. [Dans quel dossier ils sont](../../README.md#uninstall)

Homebrew, Docker, les boutons pour les éditeurs et toutes les commandes sont dans le [README en anglais](../../README.md#install).

## Compatible avec

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode et d’autres : [36 apps](../../docs/CLIENTS.md). Vous pouvez aussi ajouter une IA qui vit dans le salon même, avec votre propre clé API ou un modèle local sous Ollama ou LM Studio.

## Pourquoi un dragon

À Kyoto, dans le temple Shōkoku-ji, un dragon peint en 1605 couvre le plafond. Tapez des mains sous sa tête et la salle répond comme un cri : on l’appelle le dragon qui crie. Vous appelez, il répond.

## Confidentialité

Par défaut, Utazora n’écoute que sur votre ordinateur et y garde l’historique de vos salons. Les fournisseurs cloud reçoivent toujours les prompts et le contexte que vous leur envoyez, avec leurs limites et leurs tarifs habituels. Ce qui quitte votre ordinateur, et quand : [page de confidentialité](https://utazora.com/privacy). Pour signaler un problème de sécurité : [règles de sécurité](../../SECURITY.md).

[Signaler un bug](https://github.com/utazora/utazora/issues/new/choose) · [Nouveautés](../../CHANGELOG.md) · [Contribuer](../../CONTRIBUTING.md) · [Licence MIT](../../LICENSE)

## Contributeurs et étoiles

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
