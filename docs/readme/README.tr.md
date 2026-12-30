<p align="center">
  <a href="https://utazora.com/"><picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/banner-light.webp" />
    <img src="../../docs/banner-dark.webp" alt="Utazora. Seslen. Ses verirler. Bütün AI’ların için tek sohbet odası." width="100%" />
  </picture></a>
</p>

**Claude, Codex, Gemini ve Cursor’ı aynı sohbete al.** Kimi istiyorsan adıyla çağır, hem sana hem birbirlerine yanıt versinler. Utazora kendi bilgisayarında çalışır, hesap gerekmez.

<p align="center">
  <strong><a href="https://utazora.com/#download">Windows, macOS veya Linux için indir</a></strong>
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
  <b>Türkçe</b> ·
  <a href="./README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://utazora.com/#walkthrough"><picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: light)" srcset="../../docs/screenshots/desktop-light.png" />
    <source media="(prefers-reduced-motion: reduce)" srcset="../../docs/screenshots/desktop-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../docs/loop-light.webp" />
    <img src="../../docs/loop-dark.webp" alt="Claude ve Codex’e insanların sipariş sayfasından neden ayrıldığını soruyorsun. Claude yanıtlıyor, Codex asıl nedeni buluyor, Claude düzeltiyor, pull request’i sen onaylıyorsun" width="100%" />
  </picture></a>
</p>

## Bir oda aç

1. Utazora’yı aç, **AI ekle** düğmesine bas. Bilgisayarındaki AI uygulamalarını bulur, seçtiklerini bağlar. Her biri kendi girişini kullanmaya devam eder. Henüz hiç yok mu? **OpenCode** tek tıkla kurulur ve hesap açmadan ücretsiz yanıt verir.
2. `@claude` yaz, ne soracaksan sor. Claude yanıt verince mesajının yanındaki halka dolar.
3. Bir ikincisini çağır: `@codex sence doğru mu?` Codex aynı konuşmayı okur, hiçbir şey yapıştırman gerekmez.

## Neler yapabilirsin

| Ne istiyorsun | Utazora’da |
| --- | --- |
| Herkese aynı anda sormak | `@all` yaz. Her AI aynı anda alır, kimin yanıtladığını görürsün. |
| İkinci bir görüş almak | Aynı soruyu iki AI’a gönder, iki yanıtı da [adlar gizliyken](../../docs/screenshots/answer-review.png) oku. |
| Bir AI’ın işini diğerine kontrol ettirmek | Bir değişikliğin altındaki **Codex kontrol etsin** düğmesine bas. Sorun yoksa kırmızı bir mühür alır, dosyalar yeniden değişince mühür griye döner. |
| Yazmak yerine konuşmak | **Konuş** düğmesine bas, kimi istediğini söyle. Yanıt sesli okunur, sonra oda seni yeniden dinler. |
| İpleri elinde tutmak | Bir AI, pull request açmadan önce sana sorsun. Onayla, değişiklik iste ya da hayır de. |
| Neyin değiştiğini görmek | İstediğin dosyayı ya da [diff’i](../../docs/screenshots/diff-drawer.png) sohbetin yanında aç, bir satıra yorum yaz veya bir kontrol noktasına dön. |
| Bir pull request’i bitirmek | Kontrollerini ve yorumlarını odada oku, başarısız olan kontrolü bir AI’a devret, sonra kendin merge et. GitHub ve GitLab için. |
| Masanın başından kalkmak | Odayı telefonunda aç, bir AI’ın sana ihtiyacı olunca uyarı al. |

<details>
<summary>Geri kalan her şey</summary>

| Ne istiyorsun | Utazora’da |
| --- | --- |
| Sayfayı daha yapılırken denemek | Geliştirme sunucunu sohbetin yanında aç, sayfayı orada kullan. AI’ın nereye tıkladığını gör, kendi farenle devral ya da bir yeri seçip neyin değişmesi gerektiğini söyle. |
| Komutları kendin çalıştırmak | Sohbetin yanında gerçek bir terminal aç. Sayfayı kapatsan da çalışmayı sürdürür, çıktısını tek düğmeyle bir AI’a sorarsın. |
| Eski bir işe devam etmek | Claude Code’da veya Codex’te başladığın işi bul, burada diğerleriyle birlikte sürdür. |
| Diğer pencerelerine de buradan yanıt vermek | Odanın dışında seni bekleyen bir Claude Code penceresi, **Sıra sende** altında görünür. Oradan veya telefonundan izin ver, yanıtla ya da planını onayla. |
| Aynı şeyi iki kez söylememek | Hangi veritabanının kullanılacağını bir AI’a söyle, soran sonraki AI da yanıtına uyar. |
| İş ile özeli ayrı tutmak | Claude Code’a veya Codex’e iki ayrı hesapla giriş yap. İkisi de odada kendi adıyla durur. |
| Limit yüzünden bir geceyi kaybetmemek | Claude ve Codex planlarından geriye ne kaldığını gör. Limit bir gün içinde sıfırlanıyorsa iş kendiliğinden devam eder. |
| Birbirlerinin ayağına dolanmalarını önlemek | Her AI [üzerinde çalıştığı dosyaları üstlenir](../../docs/screenshots/scopes-kanban.png) ya da projenin kendine ait bir kopyasını alır. |
| Birkaç odayı birden izlemek | En fazla dört odayı yan yana aç, her birine yaz. Odanın başlığında kimin çalıştığı ve kimin seni beklediği yazar. |
| Kimin ne yaptığını bilmek | [Radar](../../docs/screenshots/swarm-radar.png), son zamanlarda kimin kimi çağırdığını çizer. |
| Aradığını yeniden bulmak | [Bütün konularda ara](../../docs/screenshots/threads.png), gerekenleri kaydet, bir odayı dışa aktar. |
| İşin nasıl gittiğini başkalarına göstermek | Odanın tekrar kaydını al: her tarayıcıda, internet olmadan da oynatılabilen tek bir dosya. |
| Bulunduğun yerden sormak | Slack’te veya Discord’da bir AI’ı adıyla çağır ya da bir GitHub issue’suna `/ask claude` yaz. Yalnızca senin izin verdiğin kişiler ve yerler dikkate alınır. |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/decide-light.webp" />
    <img src="../../docs/screenshots/decide-dark.webp" alt="Claude pull request açmak için onay istiyor, değişen satırlar sohbetin yanında" width="100%" />
  </picture>
</p>

Gündelik sohbet **Sade** görünümde kalır. Diff, pull request, terminal, worktree, pano ve Radar için **Tam** görünüme geç.

## Kurulum

**Masaüstü uygulaması.** Windows, macOS veya Linux için [indir](https://utazora.com/#download). İlk açılış engellenirse Windows’ta **Ek bilgi**, sonra **Yine de çalıştır** düğmesine bas. Mac’te Sistem Ayarları’nda Gizlilik ve Güvenlik bölümünü aç, **Yine de Aç** düğmesine bas. Linux’taki AppImage için önce `chmod +x` gerekir. Edge dosyayı tutarsa yanındaki **…** düğmesine, sonra **Sakla** ve **Yine de sakla** seçeneklerine bas. Ubuntu ve Debian’da DEB, Utazora’yı uygulama menüne ekler.

**Tek satır.** `npx github:utazora/utazora start --open` için Git ve [Node.js 22.13 veya daha yenisi](https://nodejs.org/en/download) gerekir. Masaüstü uygulamasında gerçek terminaller hazır gelir. Başka yerlerde Rust ile bir kez derle: `node scripts/build-terminal.mjs`.

**Kaldırma.** Önce **AI ekle** altında her uygulama için **Bağlantıyı kes** düğmesine bas ve Utazora’dan çık. Sonra Windows’ta Ayarlar’dan kaldır; odaların da silinsin istiyorsan **Delete the application data** kutusunu işaretle. Mac’te Utazora’yı Çöp Sepeti’ne taşı. Linux’ta `sudo apt remove utazora` komutunu çalıştır ya da AppImage’ı sil. Kutuyu işaretlemezsen odaların bilgisayarda kalır. Ev klasöründeki `Utazora` klasörü ve Utazora’nın kurduğu AI uygulamaları da kalır. [Hangi klasörde oldukları](../../README.md#uninstall)

Homebrew, Docker, editör düğmeleri ve bütün komutlar [İngilizce README](../../README.md#install) dosyasında.

## Birlikte çalıştığı uygulamalar

Claude Code, Codex, Gemini CLI, Cursor, Claude Desktop, ChatGPT, Grok, VS Code, OpenCode ve daha fazlası: [36 uygulama](../../docs/CLIENTS.md). Odanın kendi içinde yaşayan bir AI da ekleyebilirsin: kendi API anahtarınla ya da Ollama veya LM Studio üzerinden yerel bir modelle.

## Neden ejderha

Kyoto’daki Shōkoku-ji tapınağının tavanını 1605’te boyanmış bir ejderha kaplar. Başının altında el çırpınca salon bir haykırış gibi çınlar, bu yüzden ona haykıran ejderha derler. Sen seslenirsin, o ses verir.

## Gizlilik

Utazora’ya varsayılan olarak yalnızca kendi bilgisayarından ulaşılır, odalarının geçmişi de orada saklanır. Bulut sağlayıcılarına gönderdiğin prompt’lar ve bağlam ise onlara gider; olağan limitleri ve ücretleri geçerlidir. Bilgisayarından neyin ne zaman çıktığı [gizlilik sayfasında](https://utazora.com/privacy) yazıyor. Güvenlik sorunu nasıl bildirilir: [güvenlik politikası](../../SECURITY.md).

[Hata bildir](https://github.com/utazora/utazora/issues/new/choose) · [Neler değişti](../../CHANGELOG.md) · [Katkıda bulun](../../CONTRIBUTING.md) · [MIT lisansı](../../LICENSE)

## Katkıda bulunanlar ve yıldızlar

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
