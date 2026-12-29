# Codex Plan Manager — VS Code geliştirme planı

VS Code içinde faz → sprint → geliştirme maddesi ağacı üzerinden Codex’in planını düzenlemek, seçili maddeye ait işlemleri canlı izlemek ve gerektiğinde panelden çalışma başlatmak. Kullanıcı her proje için ayrı ayrı Markdown dosyaları yönetmek zorunda kalmayacak. Bu belge eklentinin kendi geliştirme planıdır. Eklentide yönetilen projelerin kayıtları SQLite’ta tutulur.

## Başlangıç durumu

**48/53 madde doğrulandı.** 0.2.4 sürümünde Codex kenar çubuğuna isteğe bağlı görev görünümü, adım ilerlemesi ve ayarlanabilir izin süresi eklendi. Plan Manager 0.2.3 iki gerçek Codex modelinde update_plan, dosya oluşturma, Node ve geçmişi okuma denemelerini geçti. Temiz VSIX profilinde ayrı App Server istemcisinden gelen canlı görev ve gerçek diff doğrulandı. PM-002–004, PM-022 ve PM-028 için Codex hâlâ sekiz hook kaydını güvenilmemiş gösteriyor. Ana VS Code profilinde Okuma Rafı görevinde canlı plan güncellemesi görüldü.

| Teslim | Kullanıcının yapabileceği işlem | Kabul koşulu |
|---|---|---|
| Yerel panel · Sprint 2–3 | Codex olmadan plan oluşturur, görev taşır ve ilerlemeyi görür. | Yeniden açılışta sıra ve geçmiş korunur. Aynı adlı klasörler ve worktree’ler ayrıdır. |
| İlk kullanılabilir VSIX · Sprint 1–5 | Mevcut sohbetten gelen işlemleri seçili görevde izler. | PM-001–022 doğrulanır. VSIX temiz profilde kurulur, geçmiş yeniden açılır ve kaldırma ayarları korur. Sentetik olaylarla yalnızca önizleme kabul edilir. |
| Codex ile plan yönetimi · Sprint 6–7 | Sohbetten planı düzenler ve görevi belirli bir oturuma bağlar. | Proje sınırları, eşzamanlı yazma ve içe aktarma onayı test edilir. |
| Panelden yürütme · Sprint 8–9 | Ayrı oturum başlatır, yönlendirir, durdurur ve izinleri yönetir. | Bağlantı kaybı aynı komutu tekrar çalıştırmaz. Yerel takip kullanılabilir kalır. |
| Sprint kuyruğu · Sprint 10–11 | Onayladığı kapsamı sırayla çalıştırır ve kanıtları inceler. | Başarısız deneme kuyruğu durdurur. Eksik kabul kanıtıyla görev kapanmaz. |
| Son sürüm · Sprint 12–13 | Değişiklikleri, diff’i ve geçmişi inceler. | PM-050–053 ve belgenin sonundaki uçtan uca senaryo geçer. |

## Uygulama talimatı

> Bu dosyayı oku, repodaki mevcut kodu ve testleri incele. Bağımlılıkları karşılanan ilk açık maddeden başla. Her seferinde tek madde üzerinde çalış, kabul kriterini doğrula ve bu dosyada aynı satırı güncelle. İnsan doğrulaması gerektiren işleri beklemede bırakıp bağımsız maddelere devam et. Yeni plan, sprint veya durum dosyası üretme.

## Çalışma kuralları

- `[x]` işaretini yalnız doğrulanan maddeye koy. İlgili satıra kısa test kanıtı ekle. Açık işlerde gerekirse Devam ediyor veya Engelli ve sebebini yaz. Alt görevler için yeni dosya açma.
- Sıra numaraları kalıcıdır. Bir maddeyi başka sprinte taşısan da ID’sini değiştirme. Aynı anda tek aktif maddeyle başla. İlgisiz refaktör yapma.
- Kod değişikliğinden önce mevcut depo talimatlarını ve kullanılan Node/VS Code sürümünü kontrol et. Kurulu Codex sürümünün şemasıyla uyuşmayan alanları varsayma.
- Otomatik testlerde geçici CODEX_HOME ve geçici çalışma alanı kullan. Kullanıcının gerçek ayarlarını değiştirme, güven onaylarını atlama. Canlı kurulum yalnız kullanıcının başlattığı açık bir işlem olsun.
- Her sprint sonunda ilgili testleri çalıştır. Sonucu, açık riskleri ve sıradaki ID’yi kısa biçimde bildir. Kullanıcı belirli bir kapsam verdiyse orada dur.

## Başlangıç noktası

Kaynak, `~/Downloads/codex-hook-probe-0.1.zip` arşivinde ve `~/Downloads/codex-hook-probe/` klasöründe bulundu. `probe.cjs`, `test.cjs` ve `README.txt` dosyaları arşivdekilerle bayt düzeyinde aynı. Kaynakları proje köküne kopyalamadık. Klasör taşınmışsa önce proje kökünde ara. Bulamazsan arşivi iste veya bağımsız panel işlerine geç.

Prototip Node.js 20+ ile bağımlılıksız çalışır. install, status, watch, capture ve uninstall komutları vardır. Kullanıcı düzeyinde hooks.json kaydı ve codex-hook-probe/events.jsonl üretir. Tam komut, patch ve terminal çıktısı kaydedilmez. Önceki Linux denemesinde altı sentetik olay işlendi ve App Server iki kaydı listeledi. MacBook’ta yalıtılmış test geçti. Gerçek VS Code sohbetinde olay aktarımı henüz doğrulanmadı.

### Önce çözülmesi gereken iki konu

- **PM-008 ve PM-018** için eklenti ve olay toplayıcı aynı proje ve worktree kimliğini üretmeli. Mevcut `capture()` yalnızca `path.basename(e.cwd)` kaydediyor. Alt klasörden gelen olayları da test et. Kimliği kesinleşmeyen eski satırları Atanmamış bırak.
- **PM-014 ve PM-022** için prototip yalnızca `PreToolUse` ve `PostToolUse` kaydediyor. Kayıt sayısını, kullanıcının güven onayını ve son gerçek olayı ayrı göster. Diğer olayları ancak kurulu sürümle doğruladıktan sonra etkinleştir.

## Mimari ve sınırlar

| Bileşen | Sorumluluk |
|---|---|
| TypeScript VS Code eklentisi | TreeView, komutlar, seçili madde detayları ve editör bağlantıları |
| Yerel Node.js katmanı | Olay normalizasyonu, görev eşleme ve SQLite erişimi. İlk sürümde extension host içinde çalışabilir. |
| Hooks | Mevcut Codex istemcisinin desteklediği araç çağrılarını gözlemler. İlk sürümde JSONL üzerinden aktarır. |
| MCP sunucusu | Codex’in planı okuyup düzenlemesi ve aktif maddeyi açıkça belirtmesi için stdio araçları sunar. |
| App Server istemcisi | Panelden başlatılan ayrı oturumları JSON-RPC/stdio üzerinden yönetir. |
| Depolama | VS Code globalStorageUri altında yerel SQLite. Proje ve worktree ayrı kimliklerle ayrılır. |

MCP süreci ile eklenti arasında ortak veri erişimi gerekirse önce aynı SQLite dosyası ve işlem sınırlarını kullan. Canlı bildirim gerekirse macOS üzerinde kullanıcıya özel Unix socket tercih et. Varsayılan ağ dinleyicisi açma.

İki çalışma modu birbirinden bağımsız olmalı. Mevcut Codex sohbetinde kullanıcı mesajı gönderir, hook’lar gözlemler ve MCP görevleri yönetir. Panelden tek tıkla çalıştırma için ayrı App Server oturumu kullanılır. Mevcut eklentinin özel bağlantısına erişim varsayma. chatgpt.openSidebar yalnız paneli açar. App Server çalışmasa da yerel takip çalışmalı.

Plan ayrımı — update_plan ve turn/plan/updated düz adımlar taşır. Plan modundaki item/plan/delta metin önizlemesidir. Nihai metin item/completed içindeki plan öğesinden alınır. Faz ve sprintleri ürün yönetir. Metinden türetilen önerileri kullanıcı onaylamadan ana planın üzerine yazma.

## Veri sözleşmesi

- Project → Phase → Sprint → Task. Her kayıtta kalıcı ID, üst kayıt, sıra ve zaman bilgisi. Task ayrıca başlık, açıklama, kabul kriterleri, durum, sürüm ve bağımlılıklar taşır.
- Run bir görev denemesidir. taskId, source, sessionId veya threadId, turnId, başlangıç, bitiş ve sonuç içerir. Bir görev birden fazla deneme alabilir.
- Activity, runId boş olabilen bir olaydır. Kaynak, proje, zaman, agentId, toolUseId veya itemId, olay türü, özet ve doğrulanmış sonuç saklanır. Eşleşmeyen olaylar görünür kalır.
- Durumlar Bekliyor → Çalışıyor → İncelemede → Tamamlandı. Engellendi, Başarısız ve İptal ayrı sonuçlardır. Yeniden deneme eski geçmişi silmez. Codex turunun bitmesi tek başına görev başarısı sayılmaz.
- İlerleme = tamamlanan aktif kapsam maddeleri / toplam aktif kapsam maddeleri. Arşivlenenleri dışarıda bırak. Boş kapsamda 0/0 göster. Üst seviye oranlarını alt görev sayılarından hesapla.

## Geliştirme listesi — 13 sprint, 53 madde

### İş sırası ve bağımlılıklar

| Sıra | Ön koşul ve ilerleme yolu |
|---|---|
| PM-002 → PM-003 → PM-004 | Kullanıcı canlı kurulumu başlatıp iki kaydı onaylayınca üç aracı yeni sohbette dene. Her araç için Pre ve Post gözlemlerini PM-003 satırına yaz. |
| PM-005 → PM-013 | Canlı onayı beklemeden eklentiyi kur. SQLite sürücüsünü hedef extension host içinde doğruladıktan sonra şema, proje ayrımı ve ağaç işlemlerine geç. |
| PM-014 → PM-022 | Kurulum ve okuyucuyu geçici ayarlarla geliştir. PM-016–021 için sentetik olaylarla ilerle. Gerçek alanlar için PM-004 sonuçlarını kullan. PM-018, PM-008 ile aynı kimlik kurallarına bağlıdır. |
| PM-023 → PM-030 | Kalıcı plan ve görev geçmişi üzerinden MCP araçlarını geliştir. PM-028 için ayrıca UserPromptSubmit desteğini doğrula. |
| PM-031 → PM-038 | App Server bağlantısını MCP’den bağımsız doğrula. Gerçek komut çalıştırmadan önce izin akışını denetle. |
| PM-039 → PM-045 | Kuyruğu hem görev yönetimi hem panelden yürütme doğrulandıktan sonra aç. |
| PM-046 → PM-053 | Dosya ve diff geçmişini uzlaştır. Gizlilik ve Workspace Trust kontrollerini her aşamada uygula, son pakette tekrar doğrula. |

Her satırda yapılacak iş ve kabul koşulu birlikte yer alır. Doğrulama kanıtını aynı satıra ekle.

### Faz 0 — Prototipi doğrula

#### Sprint 1 — MacBook ve gerçek olaylar

- [x] PM-001 Prototipi yeniden test et. node test.cjs geçer, altı örnek olay işlenir ve eski hook ayarları kaldırma sonrasında aynıdır. **Kanıt** — macOS arm64 üzerinde geçici çalışma alanı ve CODEX_HOME ile `node test.cjs` çıkış kodu 0 verdi. Altı sentetik olay, gizlilik, tekrar kurulum ve kaldırma sonrası ayar eşitliği doğrulandı.
- [ ] PM-002 MacBook’ta kullanıcı testi yap. Node, macOS, VS Code, Codex CLI ve eklenti sürümleri kaydedilir. /hooks ekranında iki kayıt onaylanır ve yeni yerel sohbet açılır. **Devam ediyor** — macOS 26.5.1 arm64, Node 22.23.2, VS Code 1.151.1, openai.chatgpt 26.1218.51550, Plan Manager 0.2.3. Codex CLI 0.163.0 ve paketli 0.180.0-alpha.5.1 için hooks/list iki klasörde 8 etkin ve 0 güvenilen kayıt döndürdü. Kullanıcı onay verdiğini bildirdi. Yeniden açılan CLI içindeki /hooks ekranında 8 kayıt inceleme bekliyor. PreToolUse ve PostToolUse için Active 0. Eski kayıtlar yedekle eşleşti.
- [ ] PM-003 Üç aracı canlı doğrula. Boş projede update_plan ile iki adım oluşturulur, apply_patch ile probe-demo.cjs yazılır ve node probe-demo.cjs çalıştırılır. Her araç için gözlenen Pre/Post olayları ayrı bildirilir. Eksik olay başarılı sayılmaz. **Devam ediyor** — 0.2.3 ile gpt-6.1-terra ve gpt-6.3-astra ayrı boş dizinlerde üçer başarılı update_plan çağrısı yaptı. İki adım da tamamlandı. apply_patch ile yalnız probe-demo.cjs oluştu. Node HOOK_OK yazdı ve 0 döndü. Plan Manager aracı App Server dynamicTools ile sağladı. Gözlenen hook Pre/Post sayıları update_plan 0/0, apply_patch 0/0, Bash 0/0. Güven onayı olmadan hook desteği doğrulanamadı.
- [ ] PM-004 Gerçek olay biçimlerini karşılaştır. Gizli değerleri çıkarılmış örneklerde araç adları, inputKeys, responseKeys, turn_id ve tool_use_id kontrol edilir. Desteklenmeyen alanlar bilinmiyor olarak kalır. **Devam ediyor** — Gerçek App Server turlarında dynamicToolCall için tool, arguments.plan, success ve status, fileChange için id, changes, status ve komut için exitCode, durationMs okundu. 0.180.0-alpha.5.1 ayrıca startedAtMs ve completedAtMs verdi. Bunlar hook alanları yerine kullanılmadı. Hook günlüğü oluşmadığı için inputKeys, responseKeys, turn_id ve tool_use_id doğrulanamadı.

### Faz 1 — VS Code paneli ve kalıcı plan

#### Sprint 2 — Eklenti ve SQLite

- [x] PM-005 Eklenti iskeletini kur. Extension Development Host içinde Plan Manager açılır. Codex kurulu değilken plan görüntülenebilir. **Kanıt** — Codex eklentisi olmayan Extension Development Host’ta pm.open ile ağaç görünür oldu.
- [x] PM-006 SQLite sürücüsünü doğrula. Seçilen sürücü hedef VS Code extension host ve macOS arm64 üzerinde açılır. Paketlenmiş VSIX için yükleme testi bulunur. **Kanıt** — VS Code 1.151.1 darwin arm64, Node 24.22.3 ve SQLite 3.54.1. npm run test:host, VSIX kurulumunu ve kaldırmayı doğruladı.
- [x] PM-007 Şemayı ve sürüm geçişini uygula. Boş veritabanı kurulur. Tekrar açılışta veriler korunur. Hatalı geçiş geri alınır. **Kanıt** — store.test.cjs, geçiş hatasında rollback ve sürüm korumasını doğruladı. VSIX önceki oturumdaki fazı okudu.
- [x] PM-008 Projeleri ayır. Aynı isimli iki klasör, multi-root workspace ve iki Git worktree birbirinin kayıtlarını göstermez. **Kanıt** — Aynı adlı iki kök gerçek hostta, iki Git worktree geçici depoda ayrı kayıtlarla doğrulandı.

#### Sprint 3 — Plan ağacı ve detay ekranı

- [x] PM-009 Faz, sprint ve görev işlemlerini ekle. Oluşturma, yeniden adlandırma, düzenleme, arşivleme ve geri alma yeniden açılışta korunur. **Kanıt** — Extension Host ve VSIX arasında arşiv ve ad korundu. tree.test.cjs düzenleme ve geri almayı kontrol etti.
- [x] PM-010 Sıralama ve taşıma ekle. Görev sürüklenerek başka sprinte alınır. Kimliği ve geçmişi değişmez. **Kanıt** — tree.test.cjs aynı ID ve run ile sprint değiştirme ve kardeş sıralamayı doğruladı. Fareyle sürükleme elle denenmedi.
- [x] PM-011 Durum ve ilerleme göstergelerini ekle. Tamamlanan yeşil, aktif mavi, bekleyen boş simgeyle gösterilir. Kısmi sprint tamamlanmış görünmez. 12/20 yüzde 60 gösterir. **Kanıt** — tree.test.cjs içinde 0/0, 12/20 %60 ve arşiv hariç toplam geçti. 0.2.4 panelinde etkin görevde 1/3 adım %33 görünürken sprint 0/2 kaldı. Tekrar denemede eski plan yeni tura taşınmadı.
- [x] PM-012 Arama ve filtreleme ekle. ID, başlık, durum ve sprint filtreleri üst düğümleri korur. Filtre toplam ilerlemeyi değiştirmez. **Kanıt** — tree.test.cjs başlık, ID, durum ve sprint filtrelerinde üst kayıtları ve toplamı doğruladı.
- [x] PM-013 Detay panelini oluştur. Solda ağaç, ortada editör, sağda seçili madde, kabul kriterleri, geçmiş ve dosyalar görünür. Klavye ve açık/koyu tema çalışır. **Kanıt** — VS Code’da açık ve koyu temada iki webview yüklendi. Ağaç seçimi ve Alt+Enter’a bağlı komut ikinci editör grubunda doğru görevi gösterdi. Fiziksel tuş yerine bağlı komut sınandı. 0.2.1 paneli dört temada 108 yerleşim kontrolünden ve 16 otomatik axe taramasından geçti. Akış ve azaltılmış hareket örnek veriyle sınandı.

### Faz 2 — Canlı hook takibi

#### Sprint 4 — Kurulum ve olay toplama

- [x] PM-014 Kurulum ve kaldırmayı VS Code komutlarına bağla. Önizleme, açık kullanıcı onayı, yedek ve tekrar kurulum desteklenir. Bozuk JSON veya çakışma varsa ayarlar ezilmez. **Kanıt** — hooks.test.cjs geçici CODEX_HOME ile çift kurulum, önizleme çakışması, bozuk JSON, yedek ve kaldırma eşitliğini doğruladı.
- [x] PM-015 Bağlantı tanılaması ekle. Betik, yapılandırma ve son gerçek olay ayrı gösterilir. Yalnız kayıt bulunduğunda canlı bağlantı iddiası verilmez. **Kanıt** — Betik ve 8 kayıt ayrı denetlendi. Tanılama son günlük zamanını verir, canlı bağlantı iddiasında bulunmaz.
- [x] PM-016 JSONL okuyucu geliştir. Yeni satırlar canlı gelir. Yarım satır, yeniden başlatma, günlük dönüşü ve tekrarlı okuma veri çoğaltmaz. **Kanıt** — Yarım satır, bozuk JSONL, tekrar, açılış ve döndürülmüş günlük testleri geçti.
- [x] PM-017 Olayları normalleştir. update_plan, apply_patch, Bash ve doğrulanan takma adlar ortak modele çevrilir. Hatalı satır diğer olayları durdurmaz. **Kanıt** — Sentetik update_plan, apply_patch ve exec_command normalize edildi. Canlı takma ad doğrulaması PM-004 kapsamında.

#### Sprint 5 — Görev eşleme ve geçmiş

- [x] PM-018 Olayları proje ve çalışmayla eşleştir. Yalnız klasör adına güvenilmez. Tam kökten üretilen proje kimliği, oturum ve tur kullanılır. Belirsiz olaylar Atanmamış görünür. **Kanıt** — Alt dizin kimliği ve iki sentetik oturum ayrıldı. Eksik kök Atanmamış kaldı.
- [x] PM-019 Pre ve Post çağrılarını birleştir. Aynı araç çağrısının başlangıç ve sonucu tek kayıtta görünür. Eksik Post başarı sayılmaz. Eşzamanlı oturumlar karışmaz. **Kanıt** — Aynı çağrı iki oturumda ayrıldı. Post eksik olduğunda sonuç boş kaldı.
- [x] PM-020 Plan güncellemelerini içe aktar. pending, in_progress, inProgress ve completed doğru gösterilir. Tekrarlanan güncelleme yeni görev üretmez. Belirsiz eşleşme kullanıcıya sorulur. **Kanıt** — hooks.test.cjs dört durum, tekrar ve aynı başlıklı iki görevde seçilen ID eşleşmesini sınadı. Tamamlandı önerisi kabul kanıtına dek incelemede kalır.
- [x] PM-021 Canlı zaman çizelgesi ekle. Araç, zaman, süre, biliniyorsa çıkış kodu ve dosyalar görünür. Kullanıcı geçmiş denemeler arasında geçebilir. **Kanıt** — hooks.test.cjs iki sentetik denemede aynı çağrı kimliğini, 275 ms süreyi, dosya ve 0/2 çıkış kodunu ayırdı. Dosya bildirimi yedek taramadan önce işlendi. App Server metni tur sırasında ulaştı. Gerçek sohbet kabulü PM-003 kapsamında.
- [ ] PM-022 Ek yaşam döngüsü olaylarını işle. SessionStart, UserPromptSubmit, SubagentStart, SubagentStop, Stop ve Interrupt desteği sürüm bazında doğrulanır. Alt ajan bitişi ana görevi kapatmaz. **Devam ediyor** — Her iki CLI sürümünde altı ek kayıt listelendi. Gerçek App Server turu turn/started sonrasında kesildi ve interrupted döndü. SessionStart, UserPromptSubmit, SubagentStart, SubagentStop, Stop ve Interrupt için canlı hook kanıtı yok. Sentetik SubagentStop testi geçti.

### Faz 3 — MCP ile plan yönetimi

#### Sprint 6 — Araçlar ve yetkiler

- [x] PM-023 Yerel MCP sunucusunu kur. Stdio üzerinden araç listesi alınır. Kurulum mevcut MCP kayıtlarını korur. Kaldırma yalnız kendi kaydını siler. **Kanıt** — Gerçek codex mcp add/list/remove geçici ayarlarda diğer kaydı korudu. Stdio üzerinden 11 araç listelendi.
- [x] PM-024 Plan okuma araçlarını ekle. get_plan, get_next_task ve get_task_history proje kapsamlı ve kararlı sıralı sonuç verir. **Kanıt** — mcp.test.cjs proje sınırı, sıradaki görev ve deneme geçmişini doğruladı.
- [x] PM-025 Plan yazma araçlarını ekle. create_phase, create_sprint, create_task ve plan_manager.update_plan işlevleri benzersiz araç adlarıyla sunulur. Geçersiz üst ID reddedilir. **Kanıt** — Araç adları benzersiz. Başka projeye ait üst ID reddedildi.
- [x] PM-026 Görev yaşam döngüsünü bağla. start_task, complete_task, block_task ve add_task_note doğrulanır. Eksik kabul kanıtı olan iş incelemede kalır. **Kanıt** — Eksik kanıt incelemede kaldı, tam kanıtla kapandı. Not ve engel kaydı sınandı.
- [x] PM-027 Çakışmaları önle. Aynı maddeye iki eşzamanlı başlatma tek çalışma oluşturur. Eski sürümle kayıt güncelleme çakışma bildirir. **Kanıt** — review.test.cjs iki ayrı MCP sürecinin aynı görevde tek deneme oluşturduğunu doğruladı. Eski sürüm yazımı reddedildi.

#### Sprint 7 — Mevcut Codex sohbeti

- [ ] PM-028 Seçili görevi sohbete bağla. Kullanıcı belirli oturum için açıkça bağladığında UserPromptSubmit yalnız o görevin ID ve kapsamını additionalContext ile ekler. Bağ kaldırılabilir. **Devam ediyor** — Bağlama, yalnız seçilen oturuma kapsam ekleme ve bağı kaldırma yalıtılmış testte geçti. UserPromptSubmit kaydı untrusted olduğu için gerçek oturumda additionalContext ve kaldırma kontrolü bekliyor.
- [x] PM-029 Codex sohbetini aç komutunu ekle. chatgpt.openSidebar varsa çağrılır. Yoksa görev talimatı kopyalanabilir. Mesaj otomatik gönderilmiş gibi gösterilmez. **Kanıt** — Kurulu openai.chatgpt ile chatgpt.openSidebar çalıştı. Codex bulunmayan profilde alternatif yol seçildi. Testte yalnız Kopyala seçimi görev metnini panoya aktardı.
- [x] PM-030 Plandan toplu içe aktarım ekle. Faz, sprint ve görev taslağı önizlenir. Onay tek işlemde kaydeder. İptal ve tekrar deneme kopya oluşturmaz. **Kanıt** — PLAN.md içindeki 7 faz ve 53 görev tek işlemde aktarıldı. Tekrarı atlandı. Önizleme onayından önce DB yazımı yok.

### Faz 4 — App Server ile panelden yürütme

#### Sprint 8 — Bağlantı ve plan akışı

- [x] PM-031 App Server istemcisini başlat. codex app-server stdio bağlantısında initialize ve initialized tamamlanır. Desteklenmeyen sürümde açık hata verilir. **Kanıt** — Codex 0.163.0 stdio bağlantısı ve initialize/initialized gerçek süreçle geçti.
- [x] PM-032 Oturum yönetimini ekle. thread/start, thread/read ve thread/resume test edilir. Okuma kendiliğinden yeni çalışma başlatmaz. **Kanıt** — Geçici oturum açıldı ve okundu. thread/inject_items ile yerel test mesajı eklendikten sonra resume aynı kimliği verdi. Model turu gönderilmedi.
- [x] PM-033 İki plan akışını ayır. turn/plan/updated adımları ile item/plan/delta ve nihai plan metni ayrı işlenir. Son plan öğesi geçici metnin yerini alır. **Kanıt** — server.test.cjs sentetik düz plan, geçici metin ve son plan ayrımını doğruladı.
- [x] PM-034 Çalışma olaylarını göster. turn/started, item/started, item/completed, item/agentMessage/delta ve item/commandExecution/outputDelta doğru çalışmada görünür. Uzun çıktı sınırlandırılır. **Kanıt** — Sentetik item ve delta bildirimlerinde diğer tur dışlandı, çıktı 8192 karakterle sınırlandı.

#### Sprint 9 — Kontroller ve izinler

- [x] PM-035 Maddeyi geliştir komutunu ekle. turn/start seçili projenin dizini, görev ID’si, kapsam ve kabul kriterleriyle başlar. Çift tıklama mükerrer tur açmaz. **Kanıt** — commands.test.cjs gerçek CLI ve yerel yanıtlarla dizini, görev ID’sini, açıklama ve kriterleri kontrol etti. İki eşzamanlı çağrı tek tur açtı. CLI geçici dosya yazıp Node çalıştırdı.
- [x] PM-036 Yönlendirme ve kesmeyi ekle. turn/steer ve turn/interrupt doğru turu hedefler. Kesilen çalışma tamamlandı görünmez. Yeniden başlatma yeni deneme olarak kaydedilir. **Kanıt** — transport.test.cjs kurulu CLI ile aynı turu yönlendirdi ve kesti. Yeniden deneme ayrı ID aldı. İki farklı sonuç sunucu yeniden açıldığında okundu. Model yanıtları yereldi.
- [x] PM-037 Onay isteklerini yönet. Dosya ve komut izinleri kullanıcıya gösterilir. Ret ve zaman aşımı otomatik onaya dönüşmez. **Kanıt** — CLI komut izninde modal isteği ve reddi, dosya izninde test sunucusundan gelen dosya yolu ve iptal doğrulandı. Süre aşımı sonrası geç yanıt kabul edilmedi. Diyalog yanıtları test kodundan geldi. 0.2.4 varsayılan olarak açık karar bekler. Kullanıcı süre sınırı seçerse geç yanıtlar reddedilir.
- [x] PM-038 Kopma ve tekrar bağlanmayı yönet. Sunucu kapanırsa belirsiz işler uzlaştırılır. Aynı komut otomatik tekrar yürütülmez. Hook ve App Server olayları çift sayılmaz. **Kanıt** — Gerçek CLI oturumu eksik tur ID’si ile tekrar okundu. İkinci araç çağrısı veya mükerrer olay oluşmadı. Kopma ve Hook ile App Server çakışması için ayrı testler geçti.

### Faz 5 — Sprint otomasyonu ve kalite

#### Sprint 10 — Görev kuyruğu

- [x] PM-039 Bağımlılıkları uygula. Döngüler reddedilir. Tamamlanmamış ön koşulu olan görev başlatılmaz. **Kanıt** — mcp.test.cjs bağımlılık döngüsünü ve eksik ön koşulla başlatmayı reddetti.
- [x] PM-040 Sprint çalıştırma ekle. Kullanıcı kapsamı onayladığında sıradaki uygun görev tek tek işlenir. Varsayılan eşzamanlılık birdir. **Kanıt** — Yerel yanıtlarla kurulu CLI iki işi onaydan sonra tek tek çalıştırdı. İlk işin kanıtı ve sürdürme komutu gelene dek ikinci iş başlamadı. Testte onay diyaloğu taklit edildi.
- [x] PM-041 Kuyruğu duraklat ve sürdür. Duraklatma yeni görev başlatmaz. Aktif işi kesme ayrı komuttur. Yeniden açılışta kullanıcı onayı olmadan işler başlamaz. **Kanıt** — Duraklatma aktif denemeyi korudu. Komut katmanı ve SQLite yeniden açıldığında iş başlamadı. Sürdür ile sıra devam etti.
- [x] PM-042 Hata politikasını ekle. Başarısız test, eksik izin veya engel kuyruğu bekletir. Yeniden deneme, atlama ve iptal ayrı kaydedilir. **Kanıt** — Test hatası ve gerçek CLI izin reddi kuyruğu duraklattı. Atla komutu sıradaki işe geçti. Yeniden dene, Atla ve Kuyruğu iptal et kayıtları ayrı doğrulandı.

#### Sprint 11 — Kabul ve test kanıtları

- [x] PM-043 Kabul kriterlerini takip et. Her kriter için durum ve kanıt görülebilir. Eksik kriter varsa tamamlanma engellenir. **Kanıt** — İki kabul kriteriyle denendi. Eksik kanıtlı görev incelemede kaldı. Tam kanıt tamamlandı durumuna geçti.
- [x] PM-044 Test sonuçlarını bağla. Doğrulanmış test komutu, sonuç ve süre ilgili denemede görünür. Sıradan bir komutun sıfır çıkış kodu tüm testlerin geçtiği anlamına gelmez. **Kanıt** — Gerçek node --test sonucu, test adı ve süre seçilen denemenin ayrıntısında doğrulandı. Diğer işlemler ve olağan komutun 0 çıkışı test sayılmadı. VS Code görev olaylarını test kodu iletti. Canlı görev PM-053 kapsamında.
- [x] PM-045 Sprint özetini oluştur. Tamamlanan, engelli, kalan işler ve test sonuçları panelde gösterilir. Projeye rapor dosyası yazılmaz. **Kanıt** — review.test.cjs iki testten birinin geçtiği sprintte tamamlanan, engelli ve kalan sayısını doğruladı. Özet yalnız panelde oluşturuluyor.

### Faz 6 — Git, geçmiş ve dağıtım

#### Sprint 12 — Değişiklik inceleme

- [x] PM-046 Göreve ait dosyaları listele. Hook dosya adları ile App Server fileChange öğeleri ayrılır. Sadece okunan dosyalar değişmiş sayılmaz. **Kanıt** — Hook dosya adları ile App Server fileChange ayrıldı. Sentetik okuma komutundaki private.ts dosyası değişiklik listesine girmedi.
- [x] PM-047 Diff görünümünü bağla. turn/diff/updated kümülatif farkı günceller. Artı ve eksi satırlar tekrar sayılmaz. Dosya VS Code diff editöründe açılır. **Kanıt** — Kümülatif diff iki kez alındı, +1 ve −1 korundu. Extension Host ve VSIX gerçek VS Code diff sekmesinde sanal belgeleri açtı.
- [x] PM-048 Kullanıcı değişikliklerini koru. Önceden kirli çalışma ağacı ve eşzamanlı düzenlemeler görev kodu gibi sunulmaz. Otomatik commit, reset veya checkout yapılmaz. **Kanıt** — Yalıtılmış hostta kullanıcı düzenlemesi içeren aynı dosya, sunucunun bildirdiği sanal fark görüntülendikten sonra değişmedi. Eklenti çalışma ağacını fark kaynağı olarak okumuyor.
- [x] PM-049 Geçmişi ve saklama ayarlarını ekle. Denemeler tarih ve görevle bulunur. Kullanıcı proje bazında geçmişi silebilir. Büyük günlüklerde bellek ve disk sınırları uygulanır. **Kanıt** — 8 MiB üzerindeki günlük döndürüldü. Okuyucu her turda en fazla 1 MiB okudu ve son olay bir kez işlendi. Proje bazlı silme ve atanmamış olay sınırı geçti. Atanmış denemeler elle silinene kadar kalır.

#### Sprint 13 — Son doğrulama

- [x] PM-050 Gizlilik kontrollerini tamamla. Ham komut, ortam değişkeni, tam çıktı ve patch varsayılan kalıcı kayıtlarda bulunmaz. Plan metni ve dosya adı saklama kapsamı açıklanır. **Kanıt** — README veri kapsamını açıklıyor. Hook ve App Server testlerinde örnek gizli komut, terminal çıktısı ve patch içeriği kalıcı olaylara yazılmadı.
- [x] PM-051 Güvenilmeyen çalışma alanını sınırla. Workspace Trust kapalıyken otomatik süreç başlatılmaz. Webview içerikleri kaçışlanır. Görev metni shell komutuna eklenmez. **Kanıt** — Güvenilmeyen gerçek hostta pm.develop çağrısı sıfır çalışma oluşturdu. Webview HTML kaçışı ve yapılandırılmış JSON-RPC girdisi sınandı.
- [x] PM-052 Entegrasyon testlerini çalıştır. Boş proje, iki oturum, aynı adlı projeler, bağlantı kaybı, eksik hook ve tekrarlı bildirim senaryoları geçer. **Kanıt** — npm test ve npm run test:host geçti. Boş kök, aynı adlı klasörler, iki oturum, eksik Post, kopma ve tekrar bildirim senaryoları yerel veya sentetik verilerle sınandı.
- [x] PM-053 VSIX paketini doğrula. Temiz macOS Apple Silicon profilinde kurulum, canlı görev, yeniden açılış ve kaldırma denenir. Eski kullanıcı ayarları korunur. **Kanıt** — 0.2.3 temiz arm64 profilinde kuruldu. İki görev içe aktarıldı ve biri taşındı. VS Code kısıtlı moddayken ayrı Node test istemcisi kurulu VSIX modülleriyle gerçek Codex turunu başlattı. Açık eklenti veritabanında üç plan güncellemesi, inceleme durumu ve ikinci Node testinin sonucu izlendi. Gerçek turn/diff/updated farkı VS Code sekmesinde HOOK_OK içerdi. Yeniden açılışta sıra, dosya, test ve geçmiş korundu. Yalnız test profilinden kaldırıldı. Kullanıcı ayarları korundu. Ayrıca ana VS Code profilindeki Okuma Rafı projesinde panelden başlatılmış bir görevin canlı çıktısı ve update_plan kaydı ekranda ve SQLite’ta görüldü. VS Code test seçicisi bu canlı denemede kullanılmadı. 0.2.4 geçici profilde gerçek Codex eklentisinin kenar çubuğunda açıldı. Görev seçimi ayrı editör açmadı ve panel kapatılabildi.

## Uygulama sırası ve teslim ölçütü

- Faz 0 ile başla. Mac testi beklerken Faz 1 ve sentetik olaylarla Faz 2 geliştirilebilir. Gerçek entegrasyonu doğrulanmış gösterme.
- İlk kullanılabilir sürüm Faz 1–2 sonunda teslim edilir. Mevcut Codex sohbetiyle çalışan, kalıcı planı ve canlı geçmişi olan bir VSIX hedefle. Son paketleme adımını bu aşamada da uygula.
- Faz 3 görev yönetimini, Faz 4 panelden çalıştırmayı ekler. Faz 5 için ikisi de gereklidir. Faz 6’daki güvenlik ve gizlilik kontrollerini ilk koddan itibaren uygula.
- Son kabul senaryosunda kullanıcı iki maddelik bir planı içe aktarır, bir maddeyi taşır, çalıştırır, test ve diff’i inceler, VS Code’u kapatıp açar. Geçmiş ve sıralama korunur. Projede ek takip dosyası oluşmaz.

## Resmî teknik referanslar

- Codex Hooks
- Codex MCP
- Codex App Server
- Codex IDE komutları
- VS Code Extension API
