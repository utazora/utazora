<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Gọi một tiếng. Cả phòng đáp. Một phòng chat cho mọi AI của bạn." width="100%" />
  </picture></a>
</p>

**Đưa Claude, Codex, Gemini và Cursor vào cùng một phòng chat.** Gọi tên AI bạn cần, chúng sẽ trả lời bạn và trả lời cả nhau. Utazora chạy trên máy của bạn và không cần tài khoản.

<p align="center">
  <strong><a href="https://utazora.com/#download">Tải về cho Windows, macOS hoặc Linux</a></strong>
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
  <a href="./README.ru.md">Русский</a> ·
  <a href="./README.tr.md">Türkçe</a> ·
  <b>Tiếng Việt</b>
</p>

<p align="center">
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Bạn hỏi Claude và Codex vì sao khách bỏ ngang ở trang đặt hàng. Claude trả lời, Codex tìm ra nguyên nhân thật, Claude sửa và bạn duyệt pull request" width="100%" />
  </picture></a>
</p>

## Mở một phòng

1. Mở Utazora và bấm **Thêm AI**. Utazora tìm các app AI trên máy và kết nối những app bạn chọn. App nào vẫn giữ đăng nhập của app đó. Chưa có app nào? **OpenCode** cài bằng một cú bấm và trả lời miễn phí, không cần tài khoản.
2. Gõ `@claude` kèm câu hỏi. Cạnh tin nhắn của bạn có một vòng tròn, Claude trả lời là vòng tròn đầy lên.
3. Gọi thêm một AI nữa: `@codex đúng vậy không?` Codex đọc cùng cuộc trò chuyện đó, nên bạn không phải dán lại gì.

## Bạn làm được gì

| Bạn muốn | Trong Utazora |
| --- | --- |
| Hỏi tất cả cùng lúc | Viết `@all`. Mọi AI nhận được cùng một lúc, và bạn thấy ai đã trả lời. |
| Hỏi thêm một ý kiến | Gửi một câu hỏi cho hai AI rồi đọc cả hai câu trả lời [khi tên còn được giấu](../../docs/screenshots/answer-review.png). |
| Nhờ AI này kiểm tra AI kia | Bấm **Nhờ Codex kiểm tra** dưới một thay đổi. Nếu ổn, thay đổi đó nhận con dấu đỏ, và con dấu chuyển xám khi các file lại thay đổi. |
| Nói thay vì gõ | Bấm **Nói** rồi gọi tên AI bạn cần. Câu trả lời được đọc thành tiếng, xong phòng lại nghe bạn nói tiếp. |
| Giữ quyền quyết định | Để AI hỏi bạn trước khi mở pull request. Bạn duyệt, yêu cầu sửa hoặc từ chối. |
| Xem đã thay đổi gì | Mở bất kỳ file nào hoặc [diff](../../docs/screenshots/diff-drawer.png) ngay cạnh khung chat, nhận xét từng dòng, hoặc quay về một điểm lưu. |
| Làm xong một pull request | Đọc check và nhận xét ngay trong phòng, giao check bị lỗi cho một AI, rồi tự tay merge. Dùng được với GitHub và GitLab. |
| Rời bàn làm việc | Mở phòng trên điện thoại và nhận thông báo khi một AI cần bạn. |

<details>
<summary>Những việc khác</summary>

| Bạn muốn | Trong Utazora |
| --- | --- |
| Thử trang web trong lúc đang làm | Mở dev server của bạn cạnh khung chat và dùng ngay ở đó. Bạn thấy AI bấm vào đâu, tự cầm chuột làm thay, hoặc chỉ vào một chỗ và nói cần đổi gì. |
| Tự chạy lệnh | Mở một terminal thật cạnh khung chat. Bạn đóng trang thì nó vẫn chạy, và chỉ một nút bấm là hỏi được AI về kết quả. |
| Làm tiếp việc cũ | Tìm lại việc bạn đã bắt đầu trong Claude Code hoặc Codex và làm tiếp ở đây, cùng các AI khác. |
| Trả lời cả các cửa sổ khác | Một cửa sổ Claude Code ngoài phòng đang chờ bạn sẽ hiện trong **Cần bạn**. Cho phép, trả lời hoặc duyệt kế hoạch ngay ở đó, hoặc từ điện thoại. |
| Không phải nói hai lần | Nói với một AI nên dùng cơ sở dữ liệu nào, AI tiếp theo hỏi sẽ làm theo câu trả lời của bạn. |
| Tách việc công ty và việc riêng | Đăng nhập Claude Code hoặc Codex hai lần. Cả hai tài khoản cùng ở trong phòng, mỗi tài khoản một tên. |
| Không mất cả đêm vì hết hạn mức | Xem gói Claude và Codex của bạn còn bao nhiêu. Nếu hạn mức được làm mới trong vòng một ngày, công việc tự chạy tiếp. |
| Để các AI không giẫm chân nhau | Mỗi AI [nhận những file nó đang làm](../../docs/screenshots/scopes-kanban.png), hoặc có một bản sao riêng của dự án. |
| Theo dõi nhiều phòng cùng lúc | Đặt tối đa bốn phòng cạnh nhau và viết được trong từng phòng. Đầu mỗi phòng cho biết ai đang làm ở đó và ai đang chờ bạn. |
| Biết ai đang làm gì | [Radar](../../docs/screenshots/swarm-radar.png) vẽ ra gần đây ai đã gọi ai. |
| Tìm lại chuyện cũ | [Tìm trong mọi luồng](../../docs/screenshots/threads.png), lưu những luồng bạn cần và xuất một phòng ra file. |
| Cho người khác xem đã làm thế nào | Lưu phòng thành bản phát lại: một file duy nhất, xem được trong mọi trình duyệt, kể cả khi offline. |
| Hỏi ngay từ nơi bạn đang chat | Gọi tên một AI trong Slack hoặc Discord, hoặc viết `/ask claude` trong một issue trên GitHub. Chỉ những người và những nơi bạn cho phép mới gọi được. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude xin mở pull request, các dòng đã đổi nằm ngay cạnh khung chat" width="100%" />
  </picture>
</p>

Chat hằng ngày thì cứ để ở **Đơn giản**. Khi cần diff, pull request, terminal, worktree, Bảng và Radar, hãy chuyển sang **Đầy đủ**.

## Cài đặt

**App cho máy tính.** [Tải về](https://utazora.com/#download) cho Windows, macOS hoặc Linux. Nếu lần mở đầu tiên bị chặn, trên Windows bạn bấm **Thông tin thêm** (More info) rồi **Vẫn chạy** (Run anyway). Trên máy Mac, vào Cài đặt hệ thống, mở Quyền riêng tư & Bảo mật rồi bấm **Vẫn mở**. File AppImage cho Linux cần `chmod +x` trước. Nếu Edge giữ file lại, bấm **…** bên cạnh, chọn **Tiếp tục** (Keep) rồi **Vẫn tiếp tục** (Keep anyway). Trên Ubuntu và Debian, bản DEB đưa Utazora vào menu ứng dụng.

**Một dòng lệnh.** `npx github:utazora/utazora start --open` cần có Git và [Node.js 22.13 trở lên](https://nodejs.org/en/download). Ứng dụng máy tính đã có sẵn terminal thật. Ở nơi khác, hãy dựng một lần bằng Rust: `node scripts/build-terminal.mjs`.

**Gỡ cài đặt.** Trước hết, trong **Thêm AI**, bấm **Ngắt kết nối** ở từng app rồi thoát Utazora. Sau đó: trên Windows, gỡ Utazora trong Cài đặt và đánh dấu **Delete the application data** nếu muốn xóa cả các phòng; trên máy Mac, chuyển Utazora vào Thùng rác; trên Linux, chạy `sudo apt remove utazora` hoặc xóa file AppImage. Nếu không đánh dấu, các phòng vẫn ở lại trên máy. Thư mục `Utazora` trong thư mục cá nhân và các app AI do Utazora cài cũng ở lại. [Chúng nằm trong thư mục nào](../../README.md#uninstall)

Homebrew, Docker, nút cài cho trình soạn thảo và mọi lệnh khác nằm trong [README tiếng Anh](../../README.md#install).

## Dùng được với

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode và nhiều app khác: [36 app](../../docs/CLIENTS.md). Bạn cũng có thể thêm một AI chạy ngay trong phòng, bằng API key của bạn hoặc một model trên máy qua Ollama hay LM Studio.

## Vì sao là rồng

Ở Shōkoku-ji, một ngôi chùa tại Kyoto, có con rồng vẽ năm 1605 phủ kín trần điện. Đứng dưới đầu rồng mà vỗ tay, cả gian điện vang lại như một tiếng kêu, nên người ta gọi nó là con rồng biết kêu. Bạn gọi, rồng đáp.

## Quyền riêng tư

Mặc định, Utazora chỉ nhận kết nối từ chính máy của bạn và lưu lịch sử các phòng ngay trên máy đó. Các nhà cung cấp AI trên cloud vẫn nhận prompt và ngữ cảnh bạn gửi cho họ, giới hạn và chi phí của họ vẫn áp dụng như thường. Những gì rời khỏi máy của bạn và khi nào đều có ở [trang quyền riêng tư](https://utazora.com/privacy). Cách báo lỗi bảo mật: [chính sách bảo mật](../../SECURITY.md).

[Báo lỗi](https://github.com/utazora/utazora/issues/new/choose) · [Có gì thay đổi](../../CHANGELOG.md) · [Đóng góp](../../CONTRIBUTING.md) · [Giấy phép MIT](../../LICENSE)

## Người đóng góp và lượt sao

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
