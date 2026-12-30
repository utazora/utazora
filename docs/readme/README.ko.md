<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. 부르면, 답한다. 내 모든 AI가 모이는 대화방." width="100%" />
  </picture></a>
</p>

**Claude, Codex, Gemini, Cursor를 한 대화에 모으세요.** 이름으로 부르면 나에게도 답하고, 서로에게도 답해요. Utazora는 내 컴퓨터에서 실행되고, 계정이 필요 없어요.

<p align="center">
  <strong><a href="https://utazora.com/#download">Windows, macOS, Linux용 다운로드</a></strong>
</p>

```bash
npx github:utazora/utazora start --open
```

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="../../README.zh-CN.md">简体中文</a> ·
  <a href="./README.zh-TW.md">繁體中文</a> ·
  <a href="./README.ja.md">日本語</a> ·
  <b>한국어</b> ·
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
    <img src="../../docs/loop-dark.webp" alt="사람들이 왜 주문 페이지에서 나가는지 Claude와 Codex에게 물어요. Claude가 답하고, Codex가 진짜 원인을 찾고, Claude가 고치고, 내가 풀 리퀘스트를 승인해요" width="100%" />
  </picture></a>
</p>

## 대화방 시작하기

1. Utazora를 열고 **AI 추가**를 누르세요. 컴퓨터에 있는 AI 앱을 찾아서, 고른 앱을 연결해요. 로그인은 앱마다 쓰던 그대로예요. 아직 하나도 없다면 **OpenCode**를 클릭 한 번으로 설치하세요. 계정 없이 무료로 답해요.
2. `@claude`와 질문을 입력하세요. Claude가 답하면 내 메시지 옆의 동그라미가 채워져요.
3. 하나 더 불러 보세요. `@codex 이 말이 맞아?` Codex도 같은 대화를 읽으니 아무것도 붙여 넣지 않아도 돼요.

## 할 수 있는 일

| 하고 싶은 일 | Utazora에서는 |
| --- | --- |
| 모두에게 한꺼번에 묻기 | `@all`이라고 쓰면 모든 AI가 동시에 받고, 누가 답했는지 볼 수 있어요. |
| 다른 의견도 듣기 | 질문 하나를 두 AI에게 보내고, [이름을 가린 채](../../docs/screenshots/answer-review.png) 두 답변을 읽어요. |
| 한 AI의 답을 다른 AI가 확인하게 하기 | 변경 아래에서 **Codex님에게 확인 요청** 버튼을 누르세요. 문제가 없으면 빨간 도장이 찍히고, 파일이 다시 바뀌면 회색이 돼요. |
| 타자 대신 말로 하기 | **말하기**를 누르고 부를 AI를 말하세요. 답변을 소리 내어 읽어 준 다음 다시 들어요. |
| 결정은 내가 하기 | AI가 풀 리퀘스트를 열기 전에 먼저 묻게 하세요. 승인하거나, 수정을 요청하거나, 거절하면 돼요. |
| 바뀐 내용 보기 | 어떤 파일이든 [diff](../../docs/screenshots/diff-drawer.png)든 대화 옆에 열 수 있어요. 줄에 댓글을 달거나 체크포인트로 돌아가세요. |
| 풀 리퀘스트 마무리하기 | 검사와 댓글을 대화방에서 읽고, 실패한 검사는 AI에게 맡기고, 병합은 직접 하세요. GitHub와 GitLab에서 돼요. |
| 자리 비우기 | 휴대폰에서도 대화방을 열 수 있고, AI에게 내가 필요하면 알림이 와요. |

<details>
<summary>그 밖에 할 수 있는 일</summary>

| 하고 싶은 일 | Utazora에서는 |
| --- | --- |
| 만드는 중인 페이지 써 보기 | 개발 서버를 대화 옆에 열고 거기서 바로 써 보세요. AI가 어디를 클릭하는지 보다가 내 마우스로 이어받거나, 한 곳을 가리켜 무엇을 바꿀지 말하세요. |
| 직접 실행하기 | 대화 옆에 진짜 터미널을 여세요. 페이지를 닫아도 계속 실행되고, 버튼 하나로 출력에 대해 AI에게 물어볼 수 있어요. |
| 하던 작업 이어가기 | Claude Code나 Codex에서 시작한 작업을 찾아, 여기서 다른 AI와 함께 이어가세요. |
| 다른 창에도 여기서 답하기 | 대화방 밖의 Claude Code 창이 나를 기다리면 **내 차례**에 나타나요. 거기서, 또는 휴대폰에서 허용하고 답하고 계획을 승인하세요. |
| 두 번 말하지 않기 | 어떤 데이터베이스를 쓸지 한 AI에게 말하면, 다음에 묻는 AI도 그 답을 따라요. |
| 업무와 개인 계정 나누기 | Claude Code나 Codex에 두 번 로그인하세요. 두 계정이 각자 이름으로 대화방에 있어요. |
| 한도 때문에 밤을 날리지 않기 | Claude와 Codex 요금제가 얼마나 남았는지 볼 수 있어요. 한도가 하루 안에 초기화되면 작업이 자동으로 계속돼요. |
| 서로 부딪치지 않게 하기 | AI마다 [작업할 파일을 맡거나](../../docs/screenshots/scopes-kanban.png), 프로젝트 사본을 따로 받아요. |
| 여러 대화방 한꺼번에 보기 | 네 개까지 나란히 놓고 각각에 글을 쓸 수 있어요. 대화방 맨 위에 누가 일하고 있고 누가 나를 기다리는지 나와요. |
| 누가 무엇을 하는지 알기 | 최근에 누가 누구를 불렀는지 [레이더](../../docs/screenshots/swarm-radar.png)가 그려 줘요. |
| 다시 찾기 | [모든 스레드를 검색하고](../../docs/screenshots/threads.png), 필요한 스레드는 저장하고, 대화방은 내보낼 수 있어요. |
| 어떻게 진행됐는지 보여 주기 | 대화방을 리플레이로 저장하세요. 파일 하나로 어떤 브라우저에서나 재생되고, 오프라인에서도 돼요. |
| 지금 있는 곳에서 묻기 | Slack이나 Discord에서 AI를 이름으로 부르거나, GitHub 이슈에 `/ask claude`라고 쓰세요. 내가 허용한 사람과 장소에서만 돼요. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude가 풀 리퀘스트를 열어도 되는지 묻고, 바뀐 줄이 대화 옆에 보여요" width="100%" />
  </picture>
</p>

평소 대화는 **간단**에서 하고, diff나 풀 리퀘스트, 터미널, 워크트리, 보드, 레이더가 필요하면 **전체**로 바꾸세요.

## 설치

**데스크톱 앱.** Windows, macOS, Linux용을 [다운로드하세요](https://utazora.com/#download). 처음 열 때 막히면 Windows에서는 **추가 정보**를 누른 다음 **실행**을 누르고, Mac에서는 시스템 설정의 개인정보 보호 및 보안에서 **그래도 열기**를 누르세요. Linux용 AppImage는 먼저 `chmod +x`로 실행 권한을 주세요. Edge가 파일을 막으면 옆의 **…**을 누르고 **유지**, 그다음 **그래도 계속**을 누르세요. Ubuntu와 Debian에서는 DEB로 설치하면 앱 메뉴에 나타나요.

**명령 한 줄.** `npx github:utazora/utazora start --open` 명령에는 Git과 [Node.js 22.13 이상](https://nodejs.org/en/download)이 필요해요. 데스크톱 앱에는 진짜 터미널이 들어 있어요. 다른 방법으로 실행할 때는 Rust로 한 번 빌드하세요: `node scripts/build-terminal.mjs`.

**제거하기.** 먼저 **AI 추가**에서 앱마다 **연결 끊기**를 누르고 Utazora를 종료하세요. 그다음 Windows에서는 설정에서 제거하고, 대화방도 지우려면 **Delete the application data**에 체크하세요. Mac에서는 Utazora를 휴지통으로 옮기고, Linux에서는 `sudo apt remove utazora`를 실행하거나 AppImage를 지우세요. 체크하지 않으면 대화방은 컴퓨터에 남아요. 홈 폴더의 `Utazora` 폴더와 Utazora가 설치한 AI 앱도 남아요. [대화방이 있는 폴더](../../README.md#uninstall)

Homebrew, Docker, 편집기 버튼, 모든 명령은 [영어 README](../../README.md#install)에 있어요.

## 함께 쓰는 앱

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode 등 [앱 36개](../../docs/CLIENTS.md)와 함께 쓸 수 있어요. 내 API 키나 Ollama, LM Studio의 로컬 모델로 대화방 안에서 바로 실행되는 AI를 추가할 수도 있어요.

## 왜 용일까요

교토의 절 쇼코쿠지에는 1605년에 그린 용이 천장을 가득 채우고 있어요. 용의 머리 아래에서 손뼉을 치면 법당이 울음소리처럼 울려서, 사람들은 이 용을 ‘우는 용’이라고 불러요. 부르면, 답해요.

## 개인 정보

Utazora는 기본적으로 내 컴퓨터에서만 접속할 수 있고, 대화방 기록도 내 컴퓨터에 저장해요. 다만 클라우드 제공사에 보내는 프롬프트와 컨텍스트는 그 제공사가 받고, 평소와 같은 한도와 요금이 적용돼요. 무엇이 언제 컴퓨터 밖으로 나가는지는 [개인정보 페이지](https://utazora.com/privacy)에 있어요. 보안 문제를 알리는 방법은 [보안 정책](../../SECURITY.md)에 있어요.

[버그 신고](https://github.com/utazora/utazora/issues/new/choose) · [바뀐 점](../../CHANGELOG.md) · [기여하기](../../CONTRIBUTING.md) · [MIT 라이선스](../../LICENSE)

## 기여자와 스타 추이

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
