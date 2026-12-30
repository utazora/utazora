<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="./docs/banner-light.webp" />
    <img src="./docs/banner-dark.webp" alt="Utazora。一呼，百应。你的所有 AI，都在一个聊天室里。" width="100%" />
  </picture></a>
</p>

**把 Claude、Codex、Gemini 和 Cursor 放进同一个聊天。** 想找谁就叫谁的名字，它们会回答你，也会互相回答。Utazora 在你自己的电脑上运行，不需要注册账号。

<p align="center">
  <strong><a href="https://utazora.com/#download">下载 Windows、macOS 或 Linux 版</a></strong>
</p>

```bash
npx github:utazora/utazora start --open
```

<p align="center">
  <a href="./README.md">English</a> ·
  <b>简体中文</b> ·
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
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="./docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="./docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/loop-light.webp" />
    <img src="./docs/loop-dark.webp" alt="你问 Claude 和 Codex，为什么有人在下单页面离开。Claude 先回答，Codex 找到真正的原因，Claude 修好它，你批准 Pull Request" width="100%" />
  </picture></a>
</p>

## 开一个房间

1. 打开 Utazora，点**添加 AI**。它会找出你电脑上的 AI 应用，你选哪些，就连接哪些。每个应用继续用自己原来的登录。还没有 AI？**OpenCode** 点一下就能装好，免费回答，不需要账号。
2. 输入 `@claude` 和你的问题。Claude 回答后，消息旁边的圆环就会填满。
3. 再叫一个：`@codex 是这样吗？` Codex 看到的是同一段对话，你不用复制粘贴。

## 能做什么

| 你想 | 在 Utazora 里 |
| --- | --- |
| 一次问所有 AI | 写 `@all`，每个 AI 会同时收到，谁已经回答也一目了然。 |
| 多听一个意见 | 把一个问题同时发给两个 AI，[隐去名字](./docs/screenshots/answer-review.png)读两份回答。 |
| 让一个 AI 检查另一个 | 在改动下方点击**请 Codex 检查**。没有问题就会盖上红色印章，文件再次改动时印章变灰。 |
| 不打字，直接说 | 点**通话**，说出你想找谁。回答会读给你听，读完房间接着听你说。 |
| 自己拿主意 | 让 AI 在创建 Pull Request 之前先问你。你可以批准、要求修改，也可以拒绝。 |
| 看清改了什么 | 在聊天旁边打开任意文件或 [Diff](./docs/screenshots/diff-drawer.png)，给某一行写评论，或者回到之前的检查点。 |
| 把 Pull Request 收尾 | 在房间里看它的检查和评论，把失败的检查交给 AI，最后由你自己合并。GitHub 和 GitLab 都可以。 |
| 离开电脑 | 在手机上打开房间，AI 需要你时会提醒你。 |

<details>
<summary>其他功能</summary>

| 你想 | 在 Utazora 里 |
| --- | --- |
| 边开发边试页面 | 在聊天旁边打开你的开发服务器，直接在那里使用页面。你能看到 AI 点了哪里，可以用自己的鼠标接手，也可以选取一处，说说要改什么。 |
| 自己动手运行 | 在聊天旁边打开真正的终端。关掉页面，它也会继续运行。点一个按钮，就能拿它的输出去问 AI。 |
| 接着做以前的事 | 找到你在 Claude Code 或 Codex 里开始的对话，在这里继续，其他 AI 也一起参与。 |
| 其他窗口也在这里回答 | 房间外的 Claude Code 窗口在等你时，会出现在**等你处理**里。直接在那里或用手机允许、回答或批准计划。 |
| 不用说两遍 | 告诉一个 AI 用哪个数据库，下一个问同样问题的 AI 就会照你的回答做。 |
| 把工作和个人分开 | 用两个账号登录 Claude Code 或 Codex。两个账号都在房间里，各用各的名字。 |
| 不因为额度白等一晚 | 看得到 Claude 和 Codex 的套餐额度还剩多少。如果一天之内就重置，工作会自动继续。 |
| 让它们互不干扰 | 每个 AI [认领自己在改的文件](./docs/screenshots/scopes-kanban.png)，或者各用一份项目副本。 |
| 同时看几个房间 | 最多四个房间并排，每个都能直接写消息。房间顶部显示谁在工作，谁在等你。 |
| 知道谁在做什么 | [雷达](./docs/screenshots/swarm-radar.png)会画出最近谁呼叫了谁。 |
| 以后还找得到 | [搜索所有话题](./docs/screenshots/threads.png)，收藏需要的，也可以导出整个房间。 |
| 给别人看过程 | 把房间存成回放：只有一个文件，任何浏览器都能播放，离线也行。 |
| 在你常用的地方提问 | 在 Slack 或 Discord 里叫 AI 的名字，或者在 GitHub Issue 里写 `/ask claude`。只有你允许的人和地方才算数。 |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshots/decide-light.webp" />
    <img src="./docs/screenshots/decide-dark.webp" alt="Claude 请求创建 Pull Request，改动的代码就在聊天旁边" width="100%" />
  </picture>
</p>

日常聊天用**简洁**就够了。要看 Diff、Pull Request、终端、Worktree、看板和雷达，就切换到**完整**。

## 安装

**桌面应用。** [下载](https://utazora.com/#download) Windows、macOS 或 Linux 版。第一次打开如果被拦住：在 Windows 上点**更多信息**，再点**仍要运行**；在 Mac 上打开“系统设置”里的“隐私与安全性”，点**仍要打开**。Linux 的 AppImage 要先用 `chmod +x` 设为可执行。如果 Edge 拦下文件，点旁边的 **…**，再点**保留**和**仍然保留**。在 Ubuntu 和 Debian 上，用 DEB 安装会出现在应用菜单里。

**一行命令。** `npx github:utazora/utazora start --open` 需要 Git 和 [Node.js 22.13 或更新的版本](https://nodejs.org/en/download)。桌面应用自带真正的终端。用其他方式运行时，需要 Rust，并先构建一次：`node scripts/build-terminal.mjs`。

**卸载。** 先在**添加 AI** 里对每个应用点**断开**，再退出 Utazora。然后：Windows 在系统设置里卸载，如果房间也要删掉，就勾选 **Delete the application data**；Mac 把 Utazora 移到废纸篓；Linux 用 `sudo apt remove utazora`，或者删掉 AppImage。不勾选的话，房间会留在电脑上。主文件夹里的 `Utazora` 文件夹，以及 Utazora 帮你安装的 AI 应用也会留下。[它们在哪个文件夹](./README.md#uninstall)

Homebrew、Docker、编辑器按钮和所有命令，都在[英文版 README](./README.md#install) 里。

## 支持哪些应用

Claude Code、Codex、Gemini CLI、Cursor、Claude Desktop、ChatGPT、Grok、VS Code、OpenCode 等，一共 [36 款应用](./docs/CLIENTS.md)。你也可以添加一个就住在房间里的 AI，用你自己的 API 密钥，或者通过 Ollama、LM Studio 用本地模型。

## 为什么是龙

京都有座相国寺，天花板上是一条画于 1605 年的龙，占满了整个殿顶。站在龙头下拍一下手，大殿里就会传来鸣叫般的回响，所以人们叫它“鸣龙”。你一呼，它就应。

## 隐私

Utazora 默认只在你自己的电脑上监听，房间的历史记录也保存在那里。你发给云端服务商的提示词和上下文，对方仍然会收到，平时的额度和收费也照常适用。哪些内容会离开你的电脑、什么时候离开，都写在[隐私页面](https://utazora.com/privacy)上。怎样报告安全问题，请看[安全政策](./SECURITY.md)。

[报告 Bug](https://github.com/utazora/utazora/issues/new/choose) · [更新记录](./CHANGELOG.md) · [参与贡献](./CONTRIBUTING.md) · [MIT 许可证](./LICENSE)

## 贡献者与 Star 趋势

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
