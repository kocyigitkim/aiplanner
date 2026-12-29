[← AIPlanner’a dön](README.md)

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

[Codex veya Claude Code bağlantısını ayarlayın →](README.md#yapay-zekâ-bağlantıları)
