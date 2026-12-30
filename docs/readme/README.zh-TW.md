<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora。一呼，百應。你所有的 AI，都在同一個聊天室。" width="100%" />
  </picture></a>
</p>

**把 Claude、Codex、Gemini 和 Cursor 放進同一個聊天室。** 想找誰就叫誰的名字，它們會回答你，也會互相回答。Utazora 在你自己的電腦上執行，不用註冊帳號。

<p align="center">
  <strong><a href="https://utazora.com/#download">下載 Windows、macOS 或 Linux 版</a></strong>
</p>

```bash
npx github:utazora/utazora start --open
```

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="../../README.zh-CN.md">简体中文</a> ·
  <b>繁體中文</b> ·
  <a href="./README.ja.md">日本語</a> ·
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
    <img src="../../docs/loop-dark.webp" alt="你問 Claude 和 Codex，為什麼客人會離開訂購頁面。Claude 先回答，Codex 找到真正的原因，Claude 修好它，最後由你核准 pull request" width="100%" />
  </picture></a>
</p>

## 開一個聊天室

1. 開啟 Utazora，按**加入 AI**。它會找出你電腦上的 AI App，再接上你選的那些。每個 App 都保留自己的登入。還沒有任何 AI？**OpenCode** 按一下就能安裝，免費回答，不需要帳號。
2. 輸入 `@claude` 和你的問題。Claude 回答後，訊息旁的圓圈就會填滿。
3. 再叫一個來：`@codex 這樣對嗎？` Codex 讀的是同一段對話，所以你什麼都不用貼。

## 可以做什麼

| 你想要 | 在 Utazora 裡 |
| --- | --- |
| 一次問所有 AI | 寫 `@all`，每個 AI 會同時收到，也看得到誰已經回答。 |
| 多聽一個意見 | 同一個問題問兩個 AI，[先隱藏名字](../../docs/screenshots/answer-review.png)，再讀兩邊的回答。 |
| 讓一個 AI 檢查另一個 | 在修改下方按**請 Codex 檢查**。沒有問題就會蓋上紅色印章，檔案再次變動時印章會變灰。 |
| 用說的，不打字 | 按**說話**，說出你要找誰。回答會唸給你聽，唸完聊天室會繼續聽你說。 |
| 自己做決定 | 讓 AI 開 pull request 之前先問你。你可以核准、要求修改，或拒絕。 |
| 看改了什麼 | 在聊天旁開啟任何檔案或 [diff](../../docs/screenshots/diff-drawer.png)，在某一行留言，或回到先前的檢查點。 |
| 完成一個 pull request | 在聊天室裡讀它的檢查和留言，把失敗的檢查交給 AI，最後由你自己合併。GitHub 和 GitLab 都可以。 |
| 離開座位 | 用手機開啟聊天室，有 AI 需要你時會收到通知。 |

<details>
<summary>其他功能</summary>

| 你想要 | 在 Utazora 裡 |
| --- | --- |
| 網頁邊做邊試 | 在聊天旁開啟你的開發伺服器，直接在那裡使用。你看得到 AI 點了哪裡，可以用自己的滑鼠接手，也可以選取某個地方，說要改什麼。 |
| 自己動手執行 | 在聊天旁開一個真正的終端機。關掉頁面，它還是會繼續執行。按一個按鈕，就能拿它的輸出去問 AI。 |
| 接著做之前的工作 | 找出你在 Claude Code 或 Codex 開始的工作，在這裡和其他 AI 一起接著做。 |
| 其他視窗也在這裡回答 | 聊天室外的 Claude Code 視窗在等你時，會出現在**等你處理**裡。直接在那裡或用手機允許、回答或核准計畫。 |
| 不用說兩次 | 告訴一個 AI 要用哪個資料庫，下一個問的 AI 就會照你的回答做。 |
| 公私分開 | Claude Code 或 Codex 可以登入兩個帳號。兩個都在聊天室裡，各用各的名字。 |
| 不因為上限白等一晚 | 看得到你的 Claude 和 Codex 方案還剩多少。如果一天內就重設，工作會自己接下去。 |
| 不讓它們互相干擾 | 每個 AI 會[先認領要改的檔案](../../docs/screenshots/scopes-kanban.png)，或拿到自己的一份專案。 |
| 同時顧好幾個聊天室 | 最多四個並排，每個都能直接輸入。聊天室上方會顯示誰在工作、誰在等你。 |
| 知道誰在做什麼 | [雷達](../../docs/screenshots/swarm-radar.png)會畫出最近誰呼叫了誰。 |
| 把東西找回來 | [搜尋所有討論串](../../docs/screenshots/threads.png)，儲存你需要的，也能匯出聊天室。 |
| 給別人看過程 | 把聊天室存成重播：只有一個檔案，任何瀏覽器都能播放，離線也行。 |
| 在你平常的地方提問 | 在 Slack 或 Discord 叫 AI 的名字，或在 GitHub issue 寫 `/ask claude`。只有你允許的人和地方才算數。 |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude 請求開 pull request，改動的程式碼就在聊天旁邊" width="100%" />
  </picture>
</p>

平常聊天用**簡易**就夠了。需要 diff、pull request、終端機、worktree、看板和雷達時，再切換到**完整**。

## 安裝

**桌面 App。** [下載](https://utazora.com/#download) Windows、macOS 或 Linux 版。第一次開啟如果被擋下：在 Windows 上按**其他資訊**，再按**仍要執行**；在 Mac 上開啟「系統設定」裡的「隱私權與安全性」，按**強制打開**。Linux 的 AppImage 要先用 `chmod +x` 設為可執行。如果 Edge 攔下檔案，按旁邊的 **…**，再按**保留**和**仍要保留**。在 Ubuntu 和 Debian 上，用 DEB 安裝會出現在應用程式選單裡。

**一行指令。** `npx github:utazora/utazora start --open` 需要 Git 和 [Node.js 22.13 或更新版本](https://nodejs.org/en/download)。桌面應用程式內建真正的終端機。用其他方式執行時，需要 Rust，並先建置一次：`node scripts/build-terminal.mjs`。

**解除安裝。** 先在**加入 AI** 裡對每個應用程式按**中斷連接**，再結束 Utazora。接著：Windows 在系統設定裡解除安裝，如果聊天室也要刪掉，就勾選 **Delete the application data**；Mac 把 Utazora 移到垃圾桶；Linux 用 `sudo apt remove utazora`，或刪掉 AppImage。不勾選的話，聊天室會留在電腦上。家目錄裡的 `Utazora` 資料夾，以及 Utazora 幫你安裝的 AI App 也會留下。[它們在哪個資料夾](../../README.md#uninstall)

Homebrew、Docker、編輯器按鈕和所有指令，都在[英文版 README](../../README.md#install)。

## 可搭配的 App

Claude Code、Codex、Gemini CLI、Cursor、Claude Desktop、ChatGPT、Grok、VS Code、OpenCode 等，共 [36 個 App](../../docs/CLIENTS.md)。你也可以加入直接在聊天室裡執行的 AI，用自己的 API 金鑰，或透過 Ollama、LM Studio 使用本機模型。

## 為什麼是龍

京都的相國寺裡，有一條 1605 年畫的龍，佔滿整面天花板。站在龍頭下拍手，法堂會傳回鳴叫般的回聲，所以大家叫它「鳴龍」。你一呼叫，它就回應。

## 隱私

Utazora 預設只接受你自己這台電腦的連線，聊天室的歷史也存在這台電腦上。你傳給雲端供應商的提示詞和上下文，供應商還是會收到，平常的上限和收費也照樣適用。哪些內容會離開你的電腦、什麼時候離開，都寫在[隱私頁面](https://utazora.com/privacy)上。如何回報資安問題：[安全性政策](../../SECURITY.md)。

[回報 bug](https://github.com/utazora/utazora/issues/new/choose) · [更新內容](../../CHANGELOG.md) · [參與貢獻](../../CONTRIBUTING.md) · [MIT 授權](../../LICENSE)

## 貢獻者與 Star 趨勢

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
