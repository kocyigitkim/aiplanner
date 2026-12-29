# Plan Manager ve VS Code Codex sohbetleri

28 Aralık 2026 · Okuma Rafı · Plan Manager 0.2.4 · openai.chatgpt 26.1218.51550 · macOS Apple Silicon

## Öneri

Etkileşimli geliştirmede kullanıcı işi resmi Codex sohbetinden başlatsın. Plan Manager görev tanımını sağlasın ve aynı çalışmanın durumunu, testlerini ve kabul kanıtlarını izlesin. Sırayla otomatik çalıştırılan sprintlerde mevcut App Server seçeneği korunsun. Bir görevi aynı anda iki yerden başlatmayı engelleyin.

## Canlı inceleme

| Kontrol | Sonuç |
| --- | --- |
| Arama görevinin kabulü | Chrome'da 9/9 proje testi ve beş kitapla 12 bağımsız arama senaryosu geçti. Panelde 1/1 kabul kanıtı görüldü. |
| Okuma durumu filtresi | 14.43.12'de görev iletildi. 14.43.18'de 0/3, 14.43.30'da 1/3 adım görüldü. Tur 14.44.52'de incelemeye geçti. Bu görev için kabul verilmedi. |
| Resmi sohbet listesi | Plan Manager canlı çalışırken aynı VS Code penceresindeki Codex listesi 0 aktif sohbet gösterdi. Son sohbetlerde eski dışa aktarma denemeleri göründü. Son iki görevin kimlikleri o listede görünmedi. |
| Resmi sohbette geçmiş | Dışa aktarma sohbetinde görev metnini, ara yanıtları, komut gruplarını, plan güncellemelerini, test özetini ve iki değişen dosyayı gördüm. |
| Codex sohbeti düğmesi | Kenar çubuğunu açtı ve kopyalama önerdi. Seçili göreve geçmedi. |
| Oturum geçmişi | Proje diziniyle sınırlandırılan `thread/list` sorgusu 7 denemenin 7'sini buldu. İki dışa aktarma denemesi var. Son iki görevde `thread/read` ile tur kimlikleri eşleşti. Mesaj, komut ve dosya değişikliği kayıtları okunabildi. |
| Bağlantılar | Eklentinin paketlediği CLI'da sekiz hook etkin, sekizi de `untrusted`. Projede hook kaynaklı olay sayısı sıfır. Aynı dizinde `plan_manager` MCP kaydı bulunmadı. Bu durum ayrı App Server akışını durdurmuyor. |

## Neden farklı görünüyor?

[Çalıştırıcı seçimi](src/observe.ts#L11) bu Mac'te öncelikle resmi eklentinin paketlediği Codex'i kullanıyor. Denemelerin sürümü 0.180.0-alpha.5.1 ve kaynak alanı `vscode`. Terminaldeki genel CLI 0.163.0. [Sunucu](src/server.ts#L27) bağımsız bir App Server süreci açıyor. [Görev başlatma](src/execute.ts#L164) yeni bir konuşma ve tur oluşturup kimliklerini kaydediyor.

[Codex içinde aç](src/extension.ts#L314) aynı kenar çubuğuna Plan Manager görünümünü yerleştiriyor. [Codex sohbeti](src/manage.ts#L37) ise yalnızca `chatgpt.openSidebar` çağırıyor. Güncel görevle açık sohbetin aynı olacağına dair bir kontrol yok. Ortak geçmiş, ayrı süreçlerin aynı canlı olayları aldığını göstermiyor. Resmi listenin yenileme zamanlaması ayrıca sınanmalı.

Kurulu eklenti ve [resmi IDE komutları](https://learn.chatgpt.com/docs/developer-commands?surface=ide) yeni sohbet açmayı, yan paneli göstermeyi ve dosya veya seçim eklemeyi destekliyor. Belirli bir konuşmayı kimliğiyle seçip çalışan turu devralan veya mesajı otomatik gönderen belgelenmiş bir VS Code komutu bulamadım. Kurulu sürümde yerel konuşma yönlendirme kodu var. Bu yol için kalıcı bir API garantisi veya uçtan uca doğrulama yok.

## Geliştirme sırası

| Öncelik | Değişiklik | Kabul testi |
| --- | --- | --- |
| P0 | İki açık eylem sunun. **Codex sohbetinde çalış** resmi sohbeti açsın. **Sprinti otomatik çalıştır** mevcut kuyruğu kullansın. Mevcut düğme yalnız panel açıyorsa adı **Codex'i aç** olsun. | Sohbet açmak model turu başlatmaz. Kullanıcı hangi uygulamanın komut ve izinleri yönettiğini görür. |
| P0 | Görev başlığını kısa tutun. Örneğin **Okuma Rafı · S3 · Başlık ve yazar araması**. UUID'yi ayrıntılara taşıyın. Otomatik çalışmalarda `thread/name/set` desteğini sınayın. | Son sohbetlerde aynı görevin iki denemesi okunabilir başlık ve tarihle ayrılır. |
| P0 | Seçili görevin denemelerini proje, görev, konuşma ve tur kimlikleriyle eşleyin. **Sohbeti aç** için kurulu sürümle bir uyumluluk testi yapın. Destek yoksa **Geçmişi göster** ve **Sohbet kimliğini kopyala** seçeneklerini sunun. | Doğru sohbet açılır veya kullanıcıya açık bir alternatif gösterilir. Yanlış sohbet seçilmez, ek tur başlamaz. |
| P0 | [MCP araçlarını](src/mcp.ts#L7) resmi sohbette kullanılabilir hale getirin. Seçilen görevi almak, ilerleme bildirmek ve incelemeye sunmak için ayrı araçlar ekleyin. Mevcut plan düzenleme aracı adım ilerlemesini temsil etmiyor. | Kullanıcı resmi sohbetten görevi başlatır. Plan Manager aynı denemeyi izler. Son mesaj tek başına kabul sayılmaz. |
| P0 | [Hook takibi](src/observe.ts#L65) için güven, proje, son olay ve eşleşme durumunu gösterin. Oturum kapsamı ekleme ile olayları göreve atamayı ayrı adımlar olarak açıklayın. | Yeni bir IDE sohbetinde benzersiz bir görev eşleşir. Başka bir sohbetin olayları karışmaz. Bağ kaldırılınca ek bağlam kesilir. |
| P1 | Sohbet, komutlar, değişiklikler, izinler ve testleri ayrı bölümlerde gösterin. [Canlı çıktı](src/server.ts#L237) şu an yanıt ve komutları son 8.192 karakterde birleştiriyor. Geçmişi talep üzerine Codex'ten okuyun. | Uzun bir test çıktısı model yanıtını gizlemez. Yeniden açınca ilgili denemenin geçmişi geri gelir. Ham konuşmanın ikinci kalıcı kopyası oluşmaz. |
| P1 | Test sonuçlarını çalışmaya bağlayın. Komut, süre, başarı sayısı, kaynak sürümü ve kabul ölçütünü birlikte gösterin. | Başarısız ara komut ile başarısız kabul testi ayırt edilir. Kod değişirse eski kanıt yeniden doğrulanır. |
| P1 | Kopma ve yeniden yükleme durumlarını sınayın. İzleme için önce salt okunur geçmiş sorgusu kullanın. | VS Code yenilendiğinde çift çalışma oluşmaz. Kuyruk güvenli şekilde bekler, gerçek durum tekrar okunur. |
| P2 | Dar panelde tek satırda görev adı, çalışan adım, kabul sayısı ve bekleyen izinleri gösterin. Ayrıntıları açılır tutun. | 320 ve 480 piksel genişliklerinde ana eylem görünür kalır. Görev yüzdesiyle sprint yüzdesi karışmaz. |

## İlk canlı deneme

1. Deneme projesinde Plan Manager'ın MCP bağlantısını ve hook güven durumunu kontrol edin. Kullanıcı onayı gerektiren bağlantıları ayrı gösterin.
2. Resmi sohbetten tek bir görevi seçin. Kullanıcı mesajı gönderdiğinde Plan Manager ikinci bir App Server turu açmasın.
3. Bir dosya değişikliği, bir test ve bir plan güncellemesinin doğru görevde göründüğünü kontrol edin. Aynı anda ikinci sohbeti açık tutarak karışma olmadığını doğrulayın.
4. VS Code'u yeniden açıp aynı görevin geçmişini bulun. İnceleme ve kanıt adımlarından sonra sıradaki göreve geçin.

## Teknik dayanak

[Codex IDE](https://learn.chatgpt.com/docs/codex/ide) sohbet ve bağlam akışını açıklıyor. [App Server](https://learn.chatgpt.com/docs/app-server) konuşma geçmişi, adlandırma, yüklü oturumlar ve canlı tur olaylarını ayrı işlemler olarak tanımlıyor. [MCP](https://developers.openai.com/codex/mcp/) görev araçlarını paylaşmak için, [hook'lar](https://learn.chatgpt.com/docs/hooks) ise güven onayından sonra yaşam döngüsü olaylarını izlemek için kullanılabilir.
