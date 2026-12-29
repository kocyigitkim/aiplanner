# AI Planner geliştirme sırası

1. Git, SQLite kapsamlı sorgular, indeksler ve değişiklik bildirimi.
2. Uyarlanabilir çalışma alanı, pano filtreleri ve arama.
3. İnceleme, kanıt, yeniden deneme ve Git kontrol noktaları.
4. Onaylı plan üretimi, proje hafızası ve bağımlılık görünümü.
5. Ayrı Git çalışma ağaçlarında paralel Codex oturumları, çakışma ve birleştirme.
6. Token sınırları, deneme ve süre analizi, zaman çizelgesi.
7. Kodlama bitince derleme, regresyon, büyük proje, Git ve VS Code host testleri. Bulunan hataları düzeltip yeniden doğrula.

Kabul için mevcut insan onayı, çalışma alanı güveni ve proje izolasyonu korunur. Gerçek model kullanımı ile yerel testler ayrı raporlanır.

## 0.5.0 doğrulaması

42 otomatik test geçti. VS Code geliştirme hostu ve geçici profile kurulan VSIX testi geçti. Yük ölçümü yalnız SQLite ve modelden pano verisi hazırlamayı kapsar. Git testi temiz dal, kontrol noktası ve çakışma denetimini içerir. Paralel Codex testinde yerel model yanıtları kullanıldı.

Gerçek hesapla plan üretimi, ücretli eşzamanlı oturumlar ve görsel kabul doğrulanmadı. Model seçimi plan üretimiyle sınırlı. Grafik son 20 denemenin gerçekleşen sürelerini gösterir. İleri tarihli sprint planlama, tam sürüklenebilir bağımlılık grafiği, rapor worker’ı ve tam olay servisi ayrı geliştirme konularıdır.

## 0.6.0 doğrulaması

- Tarih aralığı ve Gantt, sürüklenebilir görev grafiği, bağlantı düzenleme, olay servisi ve rapor işçisi eklendi.
- 44 test geçti. VS Code geliştirme hostunda ve paket profilinde rapor işçisi doğrulandı.
- Gerçek Codex CLI ile iki görevli örnek plan üretildi. İki geçici Git çalışma ağacındaki eşzamanlı App Server turları incelemeye ulaştı. Bunlar yalnız kısa metin yanıtları üreten canlı bağlantı testleriydi.
- Webview şablonu örnek verilerle Chromium üzerinde incelendi. Gerçek veritabanının kopyasında 4 → 5 geçişi ve bütünlük kontrolü başarılı.
- VS Code üzerinde local.codex-plan-manager@0.6.0 kuruldu ve ana dosyalar derlemeyle karşılaştırıldı.

## 0.6.2 — gerçek proje doğrulaması

AI Planner kaynakları, derlenmiş modüller ve testler geçici çalışma alanına kopyalandı. Ayrı VS Code test profilinde 0.6.0 varsayılan model ile başarısız oldu. Aynı sürüm açık model seçimiyle, ardından 0.6.1 ve 0.6.2 özel model ayarı olmadan tamamlandı. Kullanıcının ana çalışma alanı güven ayarı değiştirilmedi.

- Gerçek Codex App Server oturumu test/calendar-live.test.cjs dosyasını oluşturdu. 2028 ve 2027 için 29 Şubat kontrol edildi. İlk başarılı koşunun testleri kaynak ağacına eklendi.
- 0.6.2 için VS Code test görevi, test/studio.test.cjs ve yeni tarih testini 2.537 saniyede çıkış kodu 0 ile tamamladı.
- Test sürücüsü, eklentinin check ve finish fonksiyonlarıyla sonucu ve kanıtı kaydetti. Bağımlı görevin hazır olduğu, rapor işçisinin 1/2 ve kanıt döndürdüğü doğrulandı. Test seçme ve kanıt girme diyalogları elle denenmedi.
- 48 otomatik test geçti. Geliştirme hostu ve VSIX kurulumu doğrulandı. Normal profile kurulan JS ve CSS dosyaları derlenen dosyalarla karşılaştırıldı.
- Filtre sonuç sayısı, boş durum, bölüm okları ve kısıtlı mod eylemleri düzeltildi. Uygun model seçimi ve başarısız turlar için hassas sunucu yanıtını kaydetmeyen hata açıklamaları eklendi.

## 0.6.4 — VS Code görsel kontrolleri

Kenar çubuğunun başlangıç oranı, boş proje yönlendirmesi, boş sprint takvimi ve kısıtlı mod menüleri düzeltildi. Kayıtların geçici kopyasıyla dar ve geniş düzen, tarih seçiciler, bağımlılık grafiğinin açılması, boş sonuç, tek kart filtresi ve görev geçişi kontrol edildi. Kontrol kayıtları temizlendi. 50 test, geliştirme hostu ve VSIX testi geçti. Kurulu dosyalar karşılaştırıldı, ana pencere yeniden yüklendi.

## 0.8.1 · 29 Aralık 2026

**Kurulum doğrulandı. Planın kabulü kısmen açık.** VS Code 1.151.1, darwin arm64, Node 22.23.2, Codex CLI 0.163.0. Normal profilde local.codex-plan-manager@0.8.1 kuruldu. VSIX içindeki 36 çalışma dosyası hem derleme hem kurulum ile bayt düzeyinde eşleşti. VSIX SHA-256 değeri `2265a3cd6821c790d470f2d213fc9cb68c371347de52428276d0ff2193d04dcc`.

### Kanıtlar

- `npm test` ile 69/69 geçti. Yerel kayıt `.pm-release/081.log`. SQLite v4 ve v5 kopyalarında yükseltme, yedek, bağımlılık, kanıt, bütünlük ve yabancı anahtar kontrolleri geçti. Ana veritabanında quick_check sonucu ok.
- `npm run test:host` ve `PM_PREVIOUS=.pm-release/previous.vsix node test/host.cjs` izole gerçek VS Code profilinde temiz kurulum ile 0.7.0 üzerinden yükseltmeyi doğruladı. Kayıtlar `.pm-release/081clean.log` ve `.pm-release/081upgrade.log`. Normal pencere zorla yeniden yüklenmedi.
- `test/commands.test.cjs` içinde VS Code diyalogları ve görev API’si taklit edildi. Gerçek Git çalışma ağaçları ve Node testleri kullanıldı. CLI araç testlerinde yerel model yanıtları kullanıldı. Üretim hesabında yeni sohbet üzerinden tam kabul açık.
- `PM_REFERENCE=.pm-release/prior npm run test:visual` için Chrome 159 kullanıldı. Önceki paketin sabit verili panosu referans alındı. Açık, koyu ve yüksek kontrastta 320, 480 ve 1024 px görüntülerinde fark yok. `.pm-release/audit.json` dosyasında sonuçlar bulunur. Bu ölçüm pano örneğini, temel metin kontrastını, sekme sırasını, ilk odağı, taşmayı ve azaltılmış hareketi kapsar. Tüm VS Code ekranlarının erişilebilirlik sertifikası değildir. Kullanıcıya ait görsel referanslar değiştirilmedi.
- `.pm-release/performance.json` içinde beşer örnek var. 1.000 görev için veri okuma, DOM yerleşimi ve filtre medyanları 3,14, 7,70 ve 2,50 ms. 10.000 görev için 39,83, 86,20 ve 26,90 ms. İki boyutta da bu değerler ve JS bellek medyanı önceki paket ölçümüne göre %20 sınırını aşmadı.
- İlk turda Interrupt izlenen denemeyi kapatıyordu. Artık kesinti olay olarak kaydediliyor. Takvim yalnız bağımlı sprintleri karşılaştırıyor. Grafik yenilenince klavye odağı korunuyor. 0.8.1 eksik PNG başlığını reddediyor ve blok bütünlüğü ile sıkıştırılmış görüntü verisini denetliyor.

### Kullanım ve kalan kabul

**AI planı üret** içindeki **Düzenle** seçeneği görevleri geçici ref kimlikleriyle açar. Düzenledikten sonra **Önizle** seçilir. Tasarım içeren planlarda **Görsel karşılaştır** yerel bileşenleri 320 px veya geniş görünümde gösterir. Görev kabulü için Strict modunda değişiklik incelemesi ve tasarımlı görevlerde dokuz görüntülük rapor gerekir. Sabit örnek panonun raporunu farklı bir ekran için kullanmayın. Raporun ve PNG dosyalarının yolları görev köküne göre verilir. Git farkı ve varsa App Server farkı incelemede değerlendirilir. Bu kontrol dosya yazmayı önceden engellemez.

Plan Manager içinde 24 görev kabul edildi. PM-002 için sekiz hook etkin ve güvenilen kayıt sayısı sıfır. Ayar dosyası değiştirilmedi. Kullanıcı /hooks üzerinden inceleyip onay verdikten sonra yeni oturumda tanıyı tekrarlayın. PM-003, PM-004, PM-022 ve PM-028 için gerçek oturum kanıtı alın. Ardından uçtan uca kabul, regresyon, VSIX ve rapor görevlerini bağımlılık sırasıyla inceleyin. Paket kurulmuş olsa da bu dört kabul kaydı açık kaldı.

Geri dönüş gerektiğinde mevcut veritabanını SQLite yedekleme işlemiyle ayrı bir konuma alın. `code --install-extension "$PWD/.pm-release/previous.vsix" --force` ile 0.7.0 paketini kurun ve VS Code penceresini yeniden yükleyin. Şema sürümü 5 olarak kaldı. Güncel görev durumlarını korumak için eski veritabanını otomatik olarak geri yüklemeyin.

## 0.8.3 · 29 Aralık 2026 · Sürüm kabulü

VS Code 1.151.1, macOS 26.5.1 arm64, Node 22.23.2. Normal profil 0.8.1 sürümünden 0.8.3 sürümüne yükseltildi. Paket, derleme ve kurulu eklenti arasında 36 çalışma dosyası birebir eşleşti. Kurulu manifest 0.8.3. Açık ana pencere yeniden yüklenmedi.

**codex-plan-manager.vsix SHA-256** `e37aff17ba57f697cbb948fb06f7e9972030b27f627aea377794e2d69ec8f356`

### Kalan dokuz görevin kanıtları

| Görev | Kontrol ve sonuç | Yerel kanıt |
|---|---|---|
| PM-002 | Terminal ve VS Code CLI yeniden sorgulandı. Her ikisinde 8 kurulu, 8 etkin, 8 güvenilen, 0 değişmiş kayıt var. | .pm-release/083-trust.log |
| PM-003 | Gerçek Codex App Server ve onaylı hooklar geçici Git projesinde çalıştı. Yerel sunucu sabit model yanıtları verdi. İki adım, yalnız probe-demo.cjs, Node çıkış kodu 0 ve yinelenen bildirimler doğrulandı. | npm run test:hooks, .pm-release/083-live.log |
| PM-004 | Anonim araç örneklerinde tur ve çağrı eşleşti. Bozuk satır ve bilinmeyen araç sonraki kaydı etkilemedi. | test/hooks.test.cjs |
| PM-022 | SessionStart, UserPromptSubmit ve Stop canlı geldi. App Server araç tekrarlarını elerken yaşam döngüsü kayıtlarını kaybediyordu. Ayrı işleniyor. Alt ajan kapanışı ve kesinti kontrollü örneklerde ana denemeyi kapatmadı. | test/live-hooks.cjs, test/hooks.test.cjs |
| PM-028 | Bağlı ve bağlı olmayan sohbet, farklı proje ve bağ kaldırma sınandı. Kapsam değişince eski bağ yeniden açılışta kaldırıldı. | test/commands.test.cjs |
| Uçtan uca kabul | generate → develop → test → complete → report zincirinde iptal, eksik kanıt, gerçek Node testi, 1/2 raporu ve bağımlının hazır olması geçti. VS Code diyalogları ve görev API’si test ortamında taklit edildi. | test/commands.test.cjs |
| Regresyon | npm test ile 72/72 geçti. Üç tema ve üç genişlikte dokuz örnek pano görüntüsü referansla eşleşti. Grafik odağı, Escape ve tasarım önizlemesi geçti. | .pm-release/083-tests.log, .pm-release/083/audit.json |
| VSIX | İzole VS Code geliştirme hostu, temiz kurulum ve 0.8.2 üzerinden yükseltme geçti. Kısıtlı mod, rapor işçisi, plan ve tasarım kuralı doğrulandı. | .pm-release/083-clean.log, .pm-release/083-upgrade.log |
| Sürüm raporu | Kurulu manifest, çalışma dosyaları ve paket özeti doğrulandı. | Bu bölüm ve Plan Manager kabul kayıtları |

### Yeniden çalıştırma ve sınırlar

`npm run test:host` paketi yeniden üretir. Yükseltme için `PM_PREVIOUS=.pm-release/082.vsix node test/host.cjs` kullanıldı. Görsel koşu `PM_REFERENCE=.pm-release/prior PM_OUTPUT=.pm-release/083 node test/visual.cjs` ile Chrome üzerinde sabit örnek pano kullanır. Üretim model yanıtları ve tüm kullanıcı pencereleri bu denetimin dışında kalır. Canlı CLI testi sırasında Codex’in eklediği üç geçici proje kaydı temizlendi. config.toml ve hooks.json özetleri test öncesi değerleriyle eşleşti. Test tekrarlanırsa Codex yeni geçici proje kayıtları oluşturabilir.

Geri dönüş gerekirse güncel plan.sqlite dosyasını SQLite yedekleme aracıyla yedekleyin. `code --install-extension "$PWD/.pm-release/082.vsix" --force` ile önceki tanı paketini yükleyip pencereyi yeniden açın. Şema sürümü 5 olarak korunuyor. Güncel planı eski bir veri kopyasıyla değiştirmeyin.
