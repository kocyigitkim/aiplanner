# AIPlanner · Codex ve Claude Code için Plan Manager

Yerel bir klasör açın ve etkinlik çubuğundaki Plan Manager simgesini seçin. Komut paletinden **Plan Manager: Planı aç** ile de ulaşabilirsiniz. Plan ağacı için Codex gerekmez.

## Claude Code ile çalışma

Claude Code CLI ve Node.js 22.13 veya üstünü kurun. Terminalde `claude auth status` ile oturumu kontrol edin. Gerekiyorsa `claude auth login` ile giriş yapın. VS Code güvenilen yerel bir klasörde çalışmalı.

1. **AI planı üret** menüsünden hedefi girin ve **Claude Code** seçin. Planlama isteği standart girdiden iletilir. Yerleşik araçlar ve MCP sunucuları bu aşamada kapalıdır. Proje notu veya tasarım rehberi seçtiğinizde ilgili içerik modele gönderilebilir. Taslağı kaydetmeden önce inceleyin.
2. Geliştirme modunda hazır görevin ayrıntılarından veya sağ tık menüsünden **Claude Code ile çalıştır** seçeneğini kullanın. Onay verdiğinizde VS Code terminalinde Claude açılır. Model kullanımı ücretli olabilir.
3. Claude proje bağlamını ve görevdeki Strict kurallarını Plan Manager üzerinden okur. Terminalde araç izinlerini inceleyin. MCP ilerleme bildirimleri geldikçe görev ekranı güncellenir. Testleri ve değişiklikleri kontrol edip **Kanıtla tamamla** ile kabul edin.

MCP bağlantısı bu terminal oturumuna özeldir. Proje planı okunabilir. Görev güncellemeleri seçili görevle sınırlıdır. Dosya erişimini Claude Code izinleri yönetir. Claude için ayrı çalışma ağacı, Codex App Server oturumuna bağlanma ve otomatik sprint yürütme desteklenmez.

## Canlı çalışma

**Codex akışı** seçili görevin durumunu ve sprint ilerlemesini gösterir. Codex planı geldiğinde halka tamamlanan adımların yüzdesini gösterir. İlk adım bitene kadar çalışan adımın numarası görünür. Sprint sayacı yalnızca kabul edilen görevleri sayar. Planın %100 olması görevi otomatik olarak tamamlamaz. Kabul kriterleri ayrıca sayılır. Dar panellerde simgelerin üzerine gelerek komut adını görebilirsiniz. **Bağlantılar** bölümünde görev kimliğini ve sohbet ayarlarını bulabilirsiniz. VS Code veya sistemde hareketi azaltma açıksa akış animasyonu durur.

- **Codex içinde aç** için geliştirme ağacındaki göreve sağ tıklayın. Plan Manager, VS Code’un Codex kenar çubuğunda ayrı bir bölüm açar. Bu pencere açıkken seçtiğiniz görevler ve canlı çıktı burada görünür. Başlıktaki kapatma simgesiyle normal editör görünümüne dönebilirsiniz. Bu seçenek kurulu Codex eklentisinin görünüm kimliklerine bağlıdır. Açık sohbete mesaj göndermez ve o sohbetin oturumunu devralmaz.
- Güvendiğiniz klasörde görev seçip **App Server ile çalıştır** düğmesine basın. Bu düğme kendi Codex App Server oturumunu açar ve görev talimatını gönderir. Hesabınızın model kullanımı geçerlidir. Bu yol için hook veya MCP kurulumu gerekmez.
- Plan Manager, panelden açılan yeni oturumlarda Codex App Server’ın deneysel araç desteğiyle `update_plan` aracını sunar. Çok adımlı görevlerde modelden planı güncellemesi istenir. Başarılı çağrılar görev geçmişinde görünür. Sprint menüsünde **Plan adımlarını içe aktar** ile güncellemeyi seçip onaylayın. Mevcut sohbetlerin araç listesi ve MCP görevleri değişmez.
- Aktif turda **Yönlendir** ile ek bilgi gönderin veya **Durdur** ile turu kesin. Paneldeki çıktı doğrudan bu turun bildirimlerinden gelir. Bağlantı koparsa **Yeniden bağlan** ile son turu okuyun.
- **Codex sohbeti** kurulu Codex eklentisini açar. Mevcut sohbetteki araçları takip etmek için aşağıdaki hook adımlarını izleyin. Güven onayları ve görev eşlemesi gerekir. Dosya olayları bildirimle, yedek olarak 1,2 saniyede bir okunur. MCP değişiklikleri SQLite WAL bildirimiyle izlenir. Yedek kontrol 1,2 saniyede bir, izleyici açılamazsa 250 ms aralıkla çalışır.

## İlk kullanım

1. Proje satırında **+** ile faz, faz altında sprint, sprint altında görev ekleyin. **Markdown planı içe aktar** komutu da aynı ağacı bir önizleme ve onayla oluşturur.
2. **Düzenle** ile kabul kriterlerini `|` karakteriyle ayırın. Bir görevi başka sprintin üzerine bırakın veya **Taşı** kullanın. Kardeş bir öğenin üzerine bırakmak o öğenin önüne taşır.
3. Görevi seçin. Ağaçta **Alt+Enter** ayrıntıları açar, **F2** seçimi düzenler. Yan editörde ayrıntılar, denemeler ve bildirilen dosyalar görünür. Sprintin bağlam menüsünden **Ayrıntıları aç** ile özete ulaşın.
4. **Yerel çalışma başlat** ile kayıt açın. **Test görevi çalıştır** komutunda projenin VS Code test grubuna ait görevi seçin ve saklanacak test adını onaylayın. **Kanıtla tamamla** her kriter için kanıt ister.
5. **Maddeyi geliştir** ayrı bir Codex oturumu başlatır ve model kullanımına yol açabilir. Tur bittiğinde görevi inceleyin. **Tur farkını incele** son oturumun bildirdiği değişen bölümleri gösterir. **Sprinti çalıştır** onayladığınız kapsamda tek tek ilerler. İnceleme ve engellerden sonra **Kuyruğu sürdür** kullanın. Hata veya ret durumunda yeniden deneyebilir, görevi atlayabilir ya da kuyruğu iptal edebilirsiniz. Kuyruğu duraklatmak çalışan turu kesmez. Dosya ve komut izinleri siz karar verene kadar bekler. Pencereyi kapatmak isteği reddeder. Kullanıcı ayarlarında `planManager.approvalTimeoutSeconds` ile yeni oturumlar için isteğe bağlı bir süre belirleyebilirsiniz. Varsayılan değer 0 süre sınırını kaldırır. Pozitif değerlerde süre aşımı isteği reddeder. Geç yanıtlar uygulanmaz.

Ara komutların çıkış kodları geçmişte kalır. Tamamlanmış bir turda tek başına sıfırdan farklı bir komut çıkışı incelemeyi engellemez. Reddedilen izinler görevi engeller. Başarısız kabul testleri başarısız olarak kalır.

### İçe aktarma biçimi

```md
## Faz 1 — Uygulama
### Sprint 1 — Başlangıç
- [ ] İlk ekranı oluştur
- [ ] İlk ekranı test et
```

Markdown görevleri beklemede başlar. Aynı taslak ikinci kez eklenmez. Codex'in tamamlandı bildirimleri kabul kanıtı yerine geçmez.

## İsteğe bağlı bağlantılar

Apple Silicon üzerinde Plan Manager, Codex eklentisinin model listesiyle uyumlu çalışmak için öncelikle o eklentinin paketlediği CLI’ı kullanır. Bulamazsa VS Code PATH içindeki `codex` komutunu arar. Hook ve MCP kurulumu için ayrıca `node` gerekir. Doğrulanan ortam macOS arm64, VS Code 1.151.1, Node.js 22.23.2 ve Codex CLI 0.163.0. Canlı panel oturumu için paketli CLI 0.180.0-alpha.5.1 ile App Server bağlantısı sınandı.

- **Hook kurulumunu önizle** kullanıcı düzeyinde sekiz olay kaydını gösterir. Onaydan sonra Codex CLI içinde `/hooks` ile kayıtları inceleyin. Güven kararını kendiniz verin. Yeni bir yerel sohbet açın. **Hook bağlantısını denetle** betiği, kayıt sayısını, okunabiliyorsa CLI güven durumunu ve seçilen projedeki son günlük olayını gösterir. Olaylar önce **Atanmamış olayları göster** altında görünebilir. Görev menüsündeki **Oturum ve tur bağla** ile doğru denemeye atayın.
- **Sohbete görev bağla** bağlama anındaki görev kapsamını yalnız seçtiğiniz oturumdaki yeni mesajlara eklemek üzere saklar. **Sohbet bağını kaldır** ile aynı oturum kimliğini girerek silin. **Codex sohbetini aç** otomatik mesaj göndermez.
- **MCP sunucusunu kur** mevcut Codex yapılandırmasına `plan_manager` kaydını ekler. Araçlar, sunucu çalışma dizini eklentide açılmış proje köküyle eşleştiğinde o projeye erişir. Proje kökünden çalıştırın. Aynı isimde farklı bir kayıt varsa eklenti değiştirmez.
- Eklentiyi kaldırmadan veya kurulum yolunu değiştirmeden önce eklediğiniz bağlantılar için **MCP kaydını kaldır** ve **Hook kayıtlarını kaldır** komutlarını kullanın. VSIX kaldırmak Codex ayarlarını kendiliğinden değiştirmez.

## Yerel veri ve sınırlar

- Eklentinin `globalStorageUri` dizinindeki `plan.sqlite` tam proje yollarını, planı, notları, kabul kanıtlarını, test adını, süreleri, oturum kimliklerini, plan adımlarını ve dosya adlarını tutar. Gizli değerleri başlıklara, test adlarına veya kanıtlara yazmayın.
- Hook betiği, ilk mevcut ayarların yedeği, oturum bağları ve JSONL günlükleri `$CODEX_HOME/plan-manager` altında kalır. Varsayılan ana dizin `~/.codex`. Aynı ana dizindeki diğer projelerin olayları da günlüğe girebilir. Plan adımları, dosya adları ve kimlikler hassas veri içerebilir. Günlük yaklaşık 8 MiB’de döner ve bir önceki dosya korunur.
- Eklenti ham komut, ortam, patch ve terminal çıktısını kendi SQLite geçmişine kaydetmez. Son çıktı ve en fazla 2 MB boyutundaki tur farkı oturum belleğinde tutulur. Bildirilen dosyalar ve farklar kullanıcı düzenlemelerinin sahipliğini kanıtlamaz. Yerel Git değişikliklerini otomatik olarak göreve eklemez. Commit, reset ve checkout çalıştırmaz.
- **Proje geçmişini sil** seçilen projenin SQLite geçmişini ve kanıtlarını temizler. Planı, ortak JSONL günlüklerini ve Codex'in kendi geçmişini silmez. `planManager.unassignedLimit` atanmamış olay sayısını sınırlar. Atanmış denemeler elle silinene kadar kalır. Ayrıntılar son 20 denemeyi ve deneme başına son 200 olayı gösterir. **Geçmişte ara** ile proje genelinde en yeni 1000 deneme içinde tarih veya görev arayın.
- Güvenilmeyen çalışma alanında dış süreçler ve günlük takibi devre dışıdır. App Server yanıt vermezse **Tur durumunu yeniden oku** kullanın. Yeniden bağlanma otomatik komut tekrarı yapmaz.

## Görünüm ve erişilebilirlik

Arayüz [VS Code tema ve yazı tipi değişkenlerini](https://code.visualstudio.com/api/extension-guides/webview#theming-webview-content) kullanır. Yazı boyutları ve aralıklar [Carbon yazı ölçeği](https://www.carbondesignsystem.com/building-blocks/foundations/typography/type-sets) ve [boşluk düzeni](https://www.carbondesignsystem.com/building-blocks/foundations/spacing/overview) temel alınarak VS Code paneline uyarlandı. Varsayılan boyutlar ikincil metinde 12 px, açıklamada 14 px ve görev başlığında 22 px. Ana düğmeler en az 32 px yüksekliğindedir. Denetimlerde [WCAG 2.2 hedef boyutu](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [kontrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) ve [metin aralığı](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) ölçütlerini dikkate alın.

## Geliştirme

`npm ci` ve `npm run build` ardından F5 ile geliştirme hostunu açın. `npm test` geçici dizinler ve yerel test verileri kullanır. Kurulu Codex CLI gereklidir. Tur testleri model yanıtlarını yerel HTTP sunucusundan alır. İzin ve görev diyaloglarını test kodu taklit eder. `npm run test:host` macOS üzerinde temiz bir profilde geliştirme sürümünü ve VSIX kurulumunu sınar. Ortam değişkeni `PM_CODEX_EXTENSION` kurulu OpenAI Codex eklentisinin dizinini gösterirse üçüncü açılışta sohbet komutunu da sınar. `npm run package` proje kökünde `codex-plan-manager.vsix` üretir. Canlı model ve gerçek sohbet kabul sonuçları `PLAN.md` içinde ayrı izlenir.

## 0.3.0 · Sohbet ve otomasyon

**Codex sohbetinde çalış** görev metnini onayla panoya alır ve resmi eklentide yeni sohbet açar. Metni yapıştırıp gönderin. Önce Plan Manager MCP bağlantısını kurun. Görev aynı proje kökünde başlatılmalı. MCP araçları `get_task`, `start_task`, `report_progress` ve `submit_review` ile çalışır. İlerleme için görev kimliği, start_task yanıtındaki deneme kimliği ve JSON metni olarak adımlar gerekir. Son iki araç yalnız aktif MCP denemesine yazabilir. Gönderimden önce otomatik model turu açılmaz.

0.4.1 sürümünde güvenilen açık projede son 24 saatin en yeni 20 bağlı olmayan MCP denemesi için en son güncellenen 50 yerel VS Code sohbeti taranır. Yalnızca tek turda doğrulanan start_task yanıtı görev, deneme ve başlangıç zamanı eşleşirse bağlanır. Başka durumda Bağlantılar üzerinden elle atama yapın. **Sohbet geçmişi** kullanıcı ve asistan mesajlarını, komutları ve dosya adlarını isteğe bağlı olarak yerel Codex geçmişinden okur. Bu içerikler hassas olabilir. Yerleşik editör yolu deneysel olup yalnız 26.1218.51550 sürümüyle denenir.

**Sprinti otomatik çalıştır** ayrı App Server kullanır. Resmi sohbetin canlı kontrolünü devralmaz. Görev panosu ve raporlar açık çalışma alanındaki verilerden hesaplanır. Kalan süre son başarılı denemelerin ortalamasına dayanır, izin bekleme süresini de içerir. Token sayısı sadece bildirilen toplamları kapsar. Test kanıtı önerileri VS Code test grubundan çalıştırılan son denemeye aittir. Kabulden önce ölçütlerle karşılaştırın.

## 0.4.0 · Sohbetten proje yönetimi

Panelin altındaki mod düğmesi proje bazında saklanır. **Planlama** modunda Codex ile planla komutu isteği panoya koyar. Resmi sohbete yapıştırıp gönderin. **Geliştirme** varsayılandır. **Otomatik pilot** modunda sohbetin sprint başlatma isteği açık ve güvenilen VS Code penceresine iletilir. Başlatma onayını orada verin. Çalışma test talimatını içerir, inceleme ve kabul yine ayrı adımlardır. Duraklatma mevcut turun ardından geçerlidir.

MCP'de get_context proje kapsamını, ön koşulları ve son sohbetleri verir. preview_plan işlemleri bir JSON dizisi metni olarak alır. add ile yeni kayıt, edit ile açık değişiklik, move ile taşıma veya sıralama, depends ile ön koşul listesi oluşturulur. Aynı üst kayıttaki eş başlıklar korunur. Plan geçmişinden taslağı inceleyip uygulayın. apply_plan ve undo_plan araçları da sürüm kimliğiyle çalışır. Geri alma kapsamı geri yükler ve eklenen kayıtları arşivler. Geçmiş denemeler silinmez. plan_history son 30 kaydı listeler. Eski tekil oluşturma araçları taslak akışının dışındadır. Kabul önerileri VS Code test kayıtlarından gelir. Hook eşleştirmesi yalnız güvenilen olaylarda, aynı projede tek bir uygun oturumla yapılır.

0.4.2 ile görev ağacı ve ana başlatma düğmesi resmi sohbeti açar. Kopyalanan mesajı gönderin. **Resmi Codex sohbetini aç** son bağlı oturumu yeni çalışma başlatmadan açar.

### MCP 0.4.3
Aynı stdio bağlantısında önce get_context veya get_plan, sonra get_task çağrılır. Güncel görev sürümüyle start_task yapılır. report_progress ilk adım in_progress ve diğerleri pending olacak şekilde en az iki adımla başlar. Adım adları ve sırası sabittir. Her bildirimde bir adım tamamlanır. Son bildirimden sonra submit_review çağrılır. Kabul için VS Code’da Kanıtla tamamla üzerinden kanıtları girip onaylayın. complete_task MCP üzerinden kullanılamaz. Bu kurallar MCP işlemlerini kapsar. Dosya ve terminal erişimini sınırlamaz.

## Çalışma alanı

Ayrıntılarda **Ara** ile projedeki görevlere ve komutlara ulaşın. Webview içinde Ctrl/Cmd+K, ağaçta Ctrl/Cmd+K ardından Ctrl/Cmd+P kullanın. Pano filtresi yalnız kartları süzer. Sayaçlar ve inceleme listesi seçilen kapsamın tamamını gösterir. Bağımlılık oklarının iki ucundaki görevler açılabilir.

**AI planı üret** seçilen modelin kotasını kullanır. Codex CLI çalışma dizinini salt okunur inceleyebilir. VS Code modeli yalnız yazdığınız hedef ve proje notunu alır. Önerilen sıra, testler ve kriterleri inceleyip Planı ekle ile kaydedin. Proje hafızasına gizli bilgi yazmayın. Notlar yeni App Server görevlerine de eklenir.

Token sınırı görev veya sprint için bildirilen toplam kullanıma göre yeni App Server çalışmasını önler. Başlamış turlar devam eder. Eşzamanlı turlar sınırı aşabilir. Bu bir faturalama garantisi değildir.

**Paralel çalıştır** için temiz, commit içeren bir Git kökünde geliştirme modunda 2–4 hazır görev seçin. Bir kontrol noktası dalı ve her görev için ayrı bir çalışma ağacı oluşturulur. Oturumlar sırayla başlatılır ve eşzamanlı çalışabilir. Dallar aynı başlangıç commit’ini kullanır. Çalışma ağaçları eklentinin global depolama klasöründe kalır. Görev dalını aç ile değişiklikleri test edip commit edin. Ana klasörde test çalıştırma bu görevlerde kapalıdır. İncelemeden sonra görevi kabul edin. Birleştir komutu temiz dallarda Git çakışma kontrolü yapıp hedef dalı ve fark özetini onaya sunar. Dallar ve dosyalar otomatik silinmez. Kontrol noktasını incelemek için Git üzerinden planner/checkpoint- ile başlayan dalı açın.

## 0.6.0

Proje veya faz ayrıntılarında **Sprint takvimi** bölümünden başlangıç ve bitiş tarihlerini seçip kaydedin. Çubuklar ilk başlangıç ile son bitiş arasındaki günleri gösterir. **Kaldır** yalnız tarihleri temizler.

**Bağımlılık grafiği** üzerinde önce ön koşulu, sonra ona bağlı görevi seçin. Onay verdiğinizde bağlantı kurulur veya mevcut bağlantı kaldırılır. Enter ve boşluk tuşları da kullanılabilir. Kutuları sürükleyebilir, yakınlaştırabilir ve yerleşimi sıfırlayabilirsiniz. Konumlar açık panelin belleğinde, ilişkiler veritabanında saklanır.

Raporu aç komutu verileri ayrı bir iş parçacığında okur. Yerel değişiklikler ve harici SQLite bildirimleri ortak olay servisine girer.

Yeni Codex oturumları ve CLI ile plan üretimi için `planManager.codexModel` ayarı kullanılabilir. Boş bırakıldığında gpt-6.3-astra yapılandırmasında katalogda varsa gpt-6-luna seçilir. CLI varsayılanını doğrudan kullanmak için `default` yazın.

## 0.7.0 · Tasarım destekli planlama

Güvenilir klasörde **Tasarım · Strict** ile proje modunu, rehberleri ve korunacak tasarım kararlarını seçin. Locked görsel değişiklik istemez, Strict mevcut bileşenleri korur, Adaptive sistem içinde yeni bileşenlere izin verir, Creative seçenek önerir, Redesign belirtilen ekranlarla sınırlıdır. Modlar model talimatıdır. Dosya değişikliklerini teknik olarak kilitlemez.

**AI planı üret → Plan ve ekran tasarımı** seçildiğinde eklenti kullanıcı düzeyindeki Codex beceri klasöründen Interface Design ilkelerini ve Impeccable denetim rehberinin seçili bölümlerini okur. Seçilen model bu metinleri, isteği, tasarım kurallarını ve proje notunu alır. Betikler otomatik çalıştırılmaz. Codex CLI proje dosyalarını salt okunur inceleyebilir. VS Code dil modeline proje dosyaları otomatik eklenmez.

Önizlemede metin tabanlı krokiyi, kararları, hedefleri ve kabul koşullarını inceleyin. **Planı ekle** seçildiğinde proje son taslağı, her arayüz görevi de kendi onaylı tasarımını saklar. App Server ve resmi sohbet görevleri bu bağlamı alır. Tasarımı istemiyorsanız **Yalnız geliştirme planı** seçin.

## 0.8.3 · Hook tanısı ve görev kapsamı

**Hook bağlantısını denetle** komutu kurulu, etkin ve güvenilen kayıtları ayrı gösterir. Codex’in **Active** sayısı güvenilen ve etkin kayıtları kapsar. Tanı için yapılandırma yazılmaz. Yeni onayları kontrol etmek için yeni oturum açıp komutu tekrarlayın.

Görev geçmişinde oturum ve alt ajan olayları görünür. Kesinti onay sayılmaz. App Server dosya adı ve çıkış kodunu araç bildirimi üzerinden alır. Hook tek başına bu alanları bildirmediğinde sonuç bilinmiyor olarak kalır. Yeni sohbet bağları oturum ve proje ile sınırlıdır. Eklenti yeniden açıldığında artık geçerli olmayan yeni bağlar kaldırılır.

Geliştiriciler için `npm run test:hooks` mevcut Codex profilini ve güvenilen hookları kullanır. Geçici Git klasöründe gerçek araçları yerel bir yanıt sunucusuyla çalıştırır. Codex oturum günlüğü ve geçici projenin güven kaydını oluşturabilir. Bu test varsayılan test kümesinin dışındadır.
