![AIPlanner — VS Code görev panosunda sıradaki, çalışan, incelemedeki ve biten görevler](assets/aiplanner.jpg)

# AIPlanner

**Codex ve Claude Code ile çalışan ekipler için VS Code içinde sprint yönetimi.** Bir özellik fikrini görevlere ayırın, hangi işin neyi beklediğini görün ve her görevi test sonuçlarıyla teslim alın.

[**VSIX indir · v0.9.0**](https://github.com/kocyigitkim/aiplanner/releases/download/v0.9.0/codex-plan-manager-0.9.0.vsix)　·　[Görselli kurulum rehberi](KURULUM.md)　·　[Sürüm notları](https://github.com/kocyigitkim/aiplanner/releases)

## Geliştirme Planı paneli

Sol tarafta **proje → faz → sprint → görev** sırasını izleyin. Bir görev seçtiğinizde sağda o görevin adımları ve kabul kriterleri açılır.

![Plan Manager sol panelinde Kitaplık fazı, Sprint 10 ve yedi görev. Sağda seçili Notlarda ara görevinin kabul kriterleri ve çalışma geçmişi.](assets/panel.jpg)

Bu örnekte sprintin **7 görevinden 2’si** tamamlandı. Seçili görevdeki **%50** ise o görevin iki adımından birinin bittiğini gösteriyor.

## Bir görev nasıl ilerler?

Okuma uygulamanıza arama eklediğinizi düşünün. Kullanıcı “izmir” yazdığında “İzmir” geçen notları bulmalı. Aramayı temizlediğinde bütün kayıtlar geri gelmeli. Bu iki davranışı görevin kabul kriterlerine yazın.

![Notlarda ara görevinin kabul kriterleri çalışırken 0/2, kanıtlar eklendikten sonra 2/2.](assets/workflow.jpg)

*Görseller, AIPlanner 0.9.0 kurulu VS Code’da örnek bir Okuma Rafı sprintinden alınan ekran görüntüleridir. İlgili paneller okunabilirlik için kırpılıp yan yana yerleştirildi.*

1. **Planı oluşturun.** “Notlarda Türkçe arama ve sonuç sayacı ekle” gibi bir hedefle **AI planı üret** seçeneğini açın. Fazları, sprintleri ve görev bağımlılıklarını gözden geçirip taslağı onaylayın.
2. **Görevi başlatın.** Codex veya Claude Code seçin. Mevcut bileşenleri korumak için **Tasarım · Strict** altında proje kurallarını belirleyin.
3. **İlerlemeyi izleyin.** Model adımları bildirdikçe görevdeki ilerleme göstergesi güncellenir. Sprint panosunda inceleme bekleyen işleri görebilirsiniz.
4. **Sonucu doğrulayın.** **Test çalıştır** ile projenizin VS Code test görevini seçin. **Kanıtla tamamla** ile her kriterin karşısına sonucu kaydedin. Örneğin “Arama temizlenince beş kayıt yeniden listelendi.”

## Kurulum

[**Adım adım görselli kurulum rehberini açın →**](KURULUM.md)

VS Code **1.120.0 veya üzeri** gerekir. Yerel plan oluşturmak, düzenlemek ve takip etmek için model hesabı gerekmez.

1. [VSIX paketini indirin](https://github.com/kocyigitkim/aiplanner/releases/download/v0.9.0/codex-plan-manager-0.9.0.vsix).
2. Komut paletinde **Extensions: Install from VSIX...** komutuyla dosyayı seçin. Ardından **Developer: Reload Window** komutunu çalıştırın.
3. Yerel proje klasörünü açın. Etkinlik çubuğundan **Plan Manager** simgesini seçin.

### Yapay zekâ bağlantıları

[Codex CLI kurulumu](KURULUM.md#codex-cli)　·　[Claude Code kurulumu](KURULUM.md#claude-code)

![VS Code görev ekranında Resmi Codex sohbetinde çalış, Claude Code ile çalıştır ve App Server ile çalıştır düğmeleri](assets/launch.jpg)

| Araç | Nasıl başlarım? |
| --- | --- |
| **Codex** | Codex CLI oturumunu açın. Görevde **App Server ile çalıştır** seçin. Resmî sohbetten görev yönetimi için **MCP sunucusunu kur** komutunu kullanın ve proje kökünde yeni oturum açın. |
| **Claude Code** | Claude Code CLI kurulumundan sonra `claude auth status` ile oturumu doğrulayın. Hazır bir görevde **Claude Code ile çalıştır** seçin. Terminalde izinleri inceleyin. MCP bağlantısı o oturumda seçilen görevi günceller. |

Claude ve MCP için Node.js 22.13+ kullanın. Claude Code ile tek görev çalıştırabilirsiniz. Otomatik sprint yürütme Codex App Server üzerinden çalışır.

<details>
<summary><strong>Mevcut Markdown planınızı içe aktarın</strong></summary>

Proje menüsünden içe aktarmayı seçin. İkinci düzey başlık bir fazı, üçüncü düzey başlık bir sprinti, her onay kutusu bir görevi tanımlar.

```md
## Faz 1 — Kitaplık
### Sprint 1 — Arama
- [ ] Notlarda Türkçe arama yap
- [ ] Arama temizlendiğinde tüm kayıtları göster
```

</details>

<details>
<summary><strong>Veri, izinler ve maliyet</strong></summary>

Plan ve çalışma geçmişi VS Code’un yerel eklenti depolama alanında SQLite ile tutulur. Model kullandığınızda görev metni, proje bağlamı ve seçtiğiniz tasarım rehberleri sağlayıcıya iletilebilir. Sağlayıcının kullanım ücretleri geçerli olabilir.

Yalnız güvendiğiniz çalışma alanlarında görev çalıştırın. Strict, tasarım tercihlerini modele aktarır. Dosya ve komut izinlerini ayrıca inceleyin. İsteğe bağlı Codex hook’larını kurmadan önce önizlemeyi ve `/hooks` güven durumunu kontrol edin. Olay günlükleri dosya adları ve görev içeriği barındırabilir.

</details>

<details>
<summary><strong>Kaynak koddan geliştirme</strong></summary>

```sh
npm ci
npm run build
npm test
npm run package
```

VS Code’da F5 ile geliştirme penceresini açın. Testler kurulu Codex CLI kullanır. macOS üzerinde `npm run test:host` temiz profilde kurulumu, `npm run test:visual` ise Chrome ile farklı temaları ve panel genişliklerini sınar.

</details>
