[← AIPlanner’a dön](README.md)　·　[Codex CLI kurulumu](#codex-cli)　·　[Claude Code kurulumu](#claude-code)

# AIPlanner’ı VS Code’a kurun

**VS Code 1.120.0 veya üzeri** ile başlayın. Yerel planınızı oluşturmak için Codex veya Claude hesabı gerekmez. Ekran görüntüleri macOS üzerinde VS Code’dan alındı. Komutların adları arayüz dilinize göre değişebilir.

**Komut paleti** için macOS’ta **⌘ ⇧ P**, Windows ve Linux’ta **Ctrl + Shift + P** kullanın. Menüden **View → Command Palette…** seçeneğiyle de açabilirsiniz.

## 1. Kurulum paketini indirin

[**codex-plan-manager-0.9.0.vsix dosyasını indirin**](https://github.com/kocyigitkim/aiplanner/releases/download/v0.9.0/codex-plan-manager-0.9.0.vsix) veya [sürüm sayfasındaki](https://github.com/kocyigitkim/aiplanner/releases/tag/v0.9.0) **Assets** bölümünü açın. Kurulum için `.vsix` uzantılı dosyayı seçin. **Source code** arşivleri geliştirme içindir.

![İndirilen codex-plan-manager-0.9.0.vsix dosyası VS Code gezgininde](assets/download.jpg)

## 2. Paketi VS Code’a yükleyin

Komut paletinde `Install from VSIX` aratın. **Extensions: Install from VSIX...** komutunu seçin. Dosya penceresinde indirdiğiniz paketi açın ve kurulum bildirimini bekleyin.

![Komut paletinde Extensions: Install from VSIX... komutu](assets/install.jpg)

## 3. Pencereyi yeniden yükleyin

Açık dosyalarınızı kaydedin. Komut paletinde **Developer: Reload Window** çalıştırın. Pencere açıldığında **Extensions** bölümünde `@installed Codex Plan Manager` aratın. Eklenti listesinde **Codex Plan Manager** adı ve **0.9.0** sürümü görünmelidir.

![Komut paletinde Developer: Reload Window seçili](assets/reload.jpg)

![VS Code eklenti ayrıntılarında Codex Plan Manager, Version 0.9.0 ve Source VSIX](assets/version.jpg)

## 4. Projenizi açın

**File → Open Folder…** ile yerel proje klasörünüzü seçin. Etkinlik çubuğundaki liste simgesine tıklayın veya komut paletinde **Plan Manager: Planı aç** komutunu çalıştırın.

![Proje klasörünü açtıktan sonra Plan Manager: Planı aç komutunu seçin](assets/open.jpg)

## İlk görevinizi oluşturun

**Geliştirme Planı** bölümünde proje adının üzerine gelin. **+ Alt öğe ekle** ile bir faz oluşturun. Aynı işlemi faz üzerinde tekrarlayarak bir sprint, sprint üzerinde tekrarlayarak bir görev ekleyin. Görevi seçtiğinizde ayrıntılar açılır.

![Örnek proje ağacı ve seçili görevin kabul kriterleri](assets/panel.jpg)

*Bu ekran görüntüsünde örnek bir sprint açık. Yeni projenizde kendi eklediğiniz görevler listelenir.*

Panel boşsa tek bir dosya yerine proje klasörünü açtığınızı kontrol edin. Komut görünmüyorsa eklentinin geçerli VS Code profilinde etkin olduğunu doğrulayın.

## Yapay zekâ araçlarını bağlayın

[Codex CLI](#codex-cli) veya [Claude Code](#claude-code) seçeneklerinden kullandığınızı kurun. İkisini de kurarsanız plan oluştururken araç seçebilirsiniz. Burada terminal araçlarını kuruyoruz. VS Code’un eklenti mağazasındaki sohbet eklentileri ayrı kurulur.

VS Code’da **Terminal → New Terminal** açın. Bu rehberdeki npm yöntemi için [Node.js](https://nodejs.org/en/download) ve npm gerekir. AIPlanner’ın MCP bağlantısı için Node.js 22.13 veya üzerini kullanın.

```sh
node --version
npm --version
```

Her iki komut da sürüm göstermeli. Aşağıdaki ekran görüntüleri macOS’ta geçici bir kurulum dizininde alındı. Sizde sürüm numaraları ve süreler değişebilir. Bir araç zaten kuruluysa önce sürümünü kontrol edin, yeniden kurmadan oturum adımına geçebilirsiniz.

## Codex CLI

**1. Kurun ve sürümü kontrol edin.** [OpenAI’ın Codex kurulum rehberindeki](https://github.com/openai/codex#quickstart) npm komutunu kullanın.

```sh
npm install -g @openai/codex
codex --version
```

![VS Code terminalinde OpenAI Codex paketinin kurulumu ve codex-cli 0.180.0 çıktısı](assets/codex-setup.jpg)

**2. ChatGPT hesabınızla giriş yapın.** İlk komutu çalıştırın, tarayıcıdaki girişi tamamlayın ve terminale dönün. İkinci komutla oturumunuzu doğrulayın.

```sh
codex login
codex login status
```

**3. Plan Manager’a bağlayın.** Güvendiğiniz projenin klasörünü açın. Hazır bir görevde **App Server ile çalıştır** seçeneği Codex’i doğrudan başlatır. Bu yol için ayrıca sohbet eklentisi kurmanız gerekmez.

**Resmî Codex sohbetini kullanıyorsanız** komut paletinde **MCP sunucusunu kur** komutunu arayın. Değişikliği inceleyip onaylayın. Proje kökünde `codex mcp get plan_manager` komutuyla kaydı kontrol edin. Yeni bir sohbette “Plan Manager üzerinden bu projenin görevlerini listele, değişiklik yapma” diyerek erişimi sınayın.

## Claude Code

**1. Kurun ve sürümü kontrol edin.** [Anthropic’in kurulum rehberindeki](https://code.claude.com/docs/en/setup) npm yöntemini kullanın.

```sh
npm install -g @anthropic-ai/claude-code@latest
claude --version
```

![VS Code terminalinde Anthropic Claude Code paketinin kurulumu ve 2.1.358 sürüm çıktısı](assets/claude-setup.jpg)

**2. Hesabınızla giriş yapın.** İlk komutla giriş akışını başlatın. Tarayıcıda yetkilendirmeyi tamamladıktan sonra ikinci komutu çalıştırın.

```sh
claude auth login
claude auth status
```

Çıktıda `"loggedIn": true` görmelisiniz. Giriş kodlarını ve oturum bilgilerini paylaşmayın.

**3. Plan Manager’a bağlayın.** Hazır bir görevde **Claude Code ile çalıştır** seçeneğini kullanın. AIPlanner, o terminal oturumu için MCP bağlantısını kendisi kurar. Claude proje planını okuyabilir ve seçilen görevin ilerlemesini bildirebilir. Terminaldeki dosya ve komut izinlerini inceleyin.

## İlk AI planınızı oluşturun

VS Code’u tamamen kapatıp yeniden açın. Proje klasöründe komut paletinden **Plan Manager: AI planı üret** komutunu seçin.

![VS Code komut paletinde Plan Manager: AI planı üret seçeneği](assets/ai-plan.jpg)

1. Hedefinizi yazın. Örneğin “Kitaplıkta yazar filtresi ve Türkçe arama için iki görevlik bir sprint hazırla.”
2. **Yalnız geliştirme planı** seçeneğini, ardından **Codex CLI** veya **Claude Code** aracını seçin. Model kullanımı ücretli olabilir.
3. Taslaktaki görevleri ve kabul kriterlerini inceleyip onaylayın. Başlatmak istediğiniz görevin ayrıntılarını açın.

![Görev ekranında Codex sohbeti, Claude Code ile çalıştır ve App Server ile çalıştır seçenekleri](assets/launch.jpg)

**Komut bulunamadı mı?** VS Code’un yeni terminalinde ilgili sürüm komutunu tekrar deneyin. Normal terminalde çalışıyor ama VS Code’da çalışmıyorsa `npm prefix -g` ile kurulum konumunu bulun. macOS ve Linux’ta bu dizinin `bin` alt klasörünü, Windows’ta dizinin kendisini `PATH` içinde kontrol edin. VS Code’u yeniden başlatın.

[README’ye dön →](README.md)
