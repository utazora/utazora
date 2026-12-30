<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora。呼べば、応える。すべてのAIがひとつに集まるチャットルーム。" width="100%" />
  </picture></a>
</p>

**Claude、Codex、Gemini、Cursorを同じチャットに入れられます。** 名前で呼べば答え、AI同士でも答え合います。Utazoraは自分のパソコンで動き、アカウントはいりません。

<p align="center">
  <strong><a href="https://utazora.com/#download">Windows、macOS、Linux版をダウンロード</a></strong>
</p>

```bash
npx github:utazora/utazora start --open
```

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="../../README.zh-CN.md">简体中文</a> ·
  <a href="./README.zh-TW.md">繁體中文</a> ·
  <b>日本語</b> ·
  <a href="./README.ko.md">한국어</a> ·
  <a href="./README.es.md">Español</a> ·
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
    <img src="../../docs/loop-dark.webp" alt="注文ページで離脱が多い理由を、ClaudeとCodexに聞く。Claudeが答え、Codexが本当の原因を見つけ、Claudeが直し、自分がプルリクエストを承認する" width="100%" />
  </picture></a>
</p>

## ルームを始める

1. Utazoraを開いて**AIを追加**を押します。パソコンに入っているAIアプリが並ぶので、使いたいものを選んで接続します。サインインはそれぞれのアプリのまま使えます。まだ1つもなければ、**OpenCode**をワンクリックで入れられます。無料で、アカウントなしで答えます。
2. `@claude`に続けて質問を書きます。Claudeが答えると、メッセージの横の輪が埋まります。
3. もう1つ呼んでみます：`@codex これで合ってる？` Codexも同じ会話を読んでいるので、何も貼り付けなくて済みます。

## できること

| やりたいこと | Utazoraでは |
| --- | --- |
| 全員に一度に聞く | `@all`と書くと、すべてのAIに同時に届きます。誰が答えたかも見えます。 |
| 別の意見も聞く | 1つの質問を2つのAIに送り、両方の回答を[名前を伏せたまま](../../docs/screenshots/answer-review.png)読み比べます。 |
| AIの仕事を別のAIに確かめてもらう | 変更の下の**Codexに確認を頼む**を押します。問題がなければ赤い印が付き、ファイルがまた変わると灰色になります。 |
| 文字を打たずに話す | **話す**を押して、相手の名前を呼びます。回答が読み上げられ、そのあとまた聞き取りに戻ります。 |
| 最後は自分で決める | プルリクエストを作る前に、AIに確認を求めさせます。承認するか、修正を頼むか、却下するかを選べます。 |
| 何が変わったかを見る | チャットの横にファイルや[差分](../../docs/screenshots/diff-drawer.png)を開き、行にコメントしたり、チェックポイントに戻したりできます。 |
| プルリクエストを仕上げる | チェックとコメントをルームで読み、失敗したチェックはAIに任せて、最後は自分でマージします。GitHubとGitLabで使えます。 |
| 席を離れる | スマホでルームを開けます。AIが返事を待っているときは通知が届きます。 |

<details>
<summary>ほかにできること</summary>

| やりたいこと | Utazoraでは |
| --- | --- |
| 作りかけのページを試す | 開発サーバーをチャットの横に開いて、そのまま使えます。AIがどこをクリックしているかが見え、自分のマウスで操作を代わることも、場所を指して直してほしい点を伝えることもできます。 |
| 自分でコマンドを動かす | チャットの横にフル機能のターミナルを開けます。ページを閉じても動き続け、ボタンひとつで出力についてAIに聞けます。 |
| 前の作業の続きをする | Claude CodeやCodexで始めた作業を探して、ほかのAIと一緒にここで続けられます。 |
| ほかのウィンドウにもここで答える | ルームの外のClaude Codeがあなたを待っていると、**対応待ち**に出ます。許可、回答、プランの承認がそこからも、スマホからもできます。 |
| 同じことを二度言わない | どのデータベースを使うかを1つのAIに伝えれば、次に聞いてきたAIもその答えに従います。 |
| 仕事と個人を分ける | Claude CodeやCodexに2つのアカウントでサインインできます。どちらも別々の名前でルームに入ります。 |
| 上限で一晩を無駄にしない | ClaudeとCodexのプランの残りがわかります。1日以内にリセットされる場合は、作業の続きが自動で始まります。 |
| AI同士の作業をぶつけない | それぞれのAIが[作業するファイルを担当として押さえる](../../docs/screenshots/scopes-kanban.png)か、プロジェクトのコピーを専用に持ちます。 |
| 複数のルームを同時に追う | 4つまで並べて、どのルームにも書き込めます。ルームの上端に、作業中のAIと、返事を待っているAIが出ます。 |
| 誰が何をしているかを知る | [レーダー](../../docs/screenshots/swarm-radar.png)に、最近だれがだれを呼び出したかが描かれます。 |
| あとから見つける | [すべてのスレッドを検索](../../docs/screenshots/threads.png)し、必要なものを保存して、ルームを書き出せます。 |
| 経過をほかの人に見せる | ルームをリプレイとして保存します。1つのファイルになり、どのブラウザでも、オフラインでも再生できます。 |
| いつもの場所から聞く | SlackやDiscordでAIの名前を呼ぶか、GitHubのIssueに`/ask claude`と書きます。使えるのは、許可した人と場所だけです。 |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claudeがプルリクエストを作ってよいか確認しています。チャットの横に変更箇所が並んでいます" width="100%" />
  </picture>
</p>

ふだんのチャットは**シンプル**で足ります。差分、プルリクエスト、ターミナル、worktree、ボード、レーダーを使うときは**フル**に切り替えます。

## インストール

**デスクトップアプリ：** Windows、macOS、Linux版を[ダウンロード](https://utazora.com/#download)できます。最初の起動が止められたときは、Windowsでは**詳細情報**、次に**実行**を押します。Macでは「システム設定」の「プライバシーとセキュリティ」で**このまま開く**を押します。LinuxのAppImageは、先に`chmod +x`で実行できるようにします。Edgeがファイルを止めたときは、横の**…**から**保存**、次に**保持する**を押します。UbuntuとDebianでは、DEBを使うとアプリのメニューに入ります。

**コマンド1行：** `npx github:utazora/utazora start --open`を実行します。Gitと[Node.js 22.13以降](https://nodejs.org/en/download)が必要です。デスクトップアプリには本物のターミナルが入っています。それ以外では、Rustで一度だけビルドします：`node scripts/build-terminal.mjs`。

**アンインストール：** まず**AIを追加**で、アプリごとに**接続を解除**を押し、Utazoraを終了します。そのあと、Windowsでは「設定」からアンインストールします。ルームも消すときは**Delete the application data**にチェックを入れます。MacではUtazoraをゴミ箱に入れます。Linuxでは`sudo apt remove utazora`を実行するか、AppImageを削除します。チェックを入れなければ、ルームはパソコンに残ります。ホームフォルダーの`Utazora`フォルダーと、Utazoraが入れたAIアプリも残ります。[ルームのあるフォルダー](../../README.md#uninstall)

Homebrew、Docker、エディター用のボタン、すべてのコマンドは[英語のREADME](../../README.md#install)にあります。

## 対応アプリ

Claude Code、Codex、Gemini CLI、Cursor、Claude Desktop、ChatGPT、Grok、VS Code、OpenCodeなど、[36のアプリ](../../docs/CLIENTS.md)で使えます。ルームの中で動くAIも追加できます。自分のAPIキーか、OllamaやLM Studioのローカルモデルを使います。

## なぜ龍なのか

京都の相国寺には、1605年に描かれた龍が、天井いっぱいに広がっています。その頭の下で手を打つと、お堂が鳴き声のような響きを返すので、「鳴き龍」と呼ばれています。呼べば、応える。

## プライバシー

Utazoraは、初期設定では自分のパソコンからの接続だけを受け付け、ルームの履歴もそのパソコンに保存します。クラウドのプロバイダーを使うときは、送ったプロンプトとコンテキストがプロバイダーに届き、通常の上限と料金が適用されます。何がいつパソコンの外に出るかは、[プライバシーのページ](https://utazora.com/privacy)にあります。セキュリティの問題を報告する方法は[セキュリティポリシー](../../SECURITY.md)にあります。

[バグを報告](https://github.com/utazora/utazora/issues/new/choose) · [変更履歴](../../CHANGELOG.md) · [開発に参加](../../CONTRIBUTING.md) · [MITライセンス](../../LICENSE)

## コントリビューターとスターの推移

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
