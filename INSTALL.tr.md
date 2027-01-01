# AIPlanner kurulumu

[English](INSTALL.md) · [Türkçe kullanım rehberi](README.tr.md)

## Eklentiyi kurun

1. VS Code 1.120.0 veya sonraki bir sürümü açın.
2. Türkçe arayüz için 0.27.0 VSIX dosyasını kullanın. Elinizde yerel paket yoksa [yayımlanan sürümleri](https://github.com/kocyigitkim/aiplanner/releases) kontrol edin. 0.26.2 dil seçimini içermez.
3. macOS’ta **Command + Shift + P**, Windows veya Linux’ta **Ctrl + Shift + P** ile komut paletini açın.
4. **Extensions: Install from VSIX...** komutunu seçin. VSIX dosyasını açın.
5. Dosyalarınızı kaydedin. **Developer: Reload Window** komutunu çalıştırın. Eklentiler görünümünde `@id:local.codex-plan-manager` aramasıyla sürümü doğrulayın.

![VSIX kurulum komutu](assets/install.jpg)

## Dil seçimi

Komut paletinde **Plan Manager: Change Language** veya **Plan Yöneticisi: Dili değiştir** komutunu çalıştırın. **Türkçe**, **English** veya otomatik seçeneğini seçin. Otomatik seçim VS Code dilini izler. Desteklenmeyen bir dilde İngilizce kullanılır.

Panel dili hemen değişir. Komut paleti ve yerleşik menüler VS Code görüntüleme dilini kullanır. Bu dili değiştirmek için **Configure Display Language** komutunu açın. Türkçeyi seçin. Gerekirse dil paketini kurun ve VS Code’u yeniden başlatın.

![Pencereyi yenileme komutu](assets/reload.jpg)

## Yeni sohbetler

1. Kullanacağınız aracı kurun ve oturum açın. [Codex CLI](INSTALL.md#codex-cli) veya [Claude Code](INSTALL.md#claude-code) adımlarını izleyin.
2. Ayarlarda `aiPlanner.conversationLanguage` değerini seçin. `tr` Türkçe, `en` İngilizce, `auto` ise mesajınızın dilini kullanır.
3. Güvendiğiniz proje klasöründe **Plan Yöneticisi: Yeni sohbetleri ayarla** komutunu çalıştırın. Önizlemede AGENTS.md ve CLAUDE.md değişikliklerini kontrol edin. Uygun bulursanız onaylayın.
4. [Aracı Plan Manager’a bağlayın](INSTALL.md#connect-your-tool). Yeni bir sohbette sıradaki görevi sorun. Proje adını ve görev kimliğini kontrol edin.

Teknik kayıtların dili İngilizcedir. Komutları, dosya yollarını ve test çıktılarını özgün biçimleriyle saklayın. Dil değişikliği için çalışan görevi yeniden başlatmayın.
