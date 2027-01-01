# VS Code için AIPlanner

[English](README.md) · [Kurulum ve dil seçimi](INSTALL.tr.md)

AIPlanner ile projeyi fazlara ve sprintlere bölün. Codex veya Claude Code ile bir plan hazırlayın. Görevlerin bağımlılıklarını, testlerini ve kabul kanıtlarını VS Code içinde izleyin.

![Okuma Rafı örneğinde proje ağacı ve tamamlanan sprint](assets/sprint.png)

## İlk sprint

1. [Eklentiyi kurun](INSTALL.tr.md). Güvendiğiniz proje klasörünü açın.
2. Komut paletinde **Plan Yöneticisi: Planı aç** komutunu çalıştırın.
3. Proje ayrıntılarında plan oluşturma aracını açın (`pm.generate`). Hedefi ve değişmemesi gereken dosyaları belirtin.
4. Önizlemede her görevin hedefini, bağımlılıklarını ve kabul kriterlerini kontrol edin. Uygun bulduğunuz planı onaylayın.
5. **Plan Yöneticisi: Orkestratörü aç** komutuyla sprinti seçin. Çalışma modunu ve görev listesini kontrol edin.
6. İncelemede test komutunu, çıkış kodunu ve sonuçları karşılaştırın. Her kabul kriteri için kanıt arayın.

## Arayüz ve kayıt dili

0.27.0 ile panellerde Türkçe veya İngilizce kullanabilirsiniz. [Dil seçimi](INSTALL.tr.md#dil-seçimi) mevcut görevleri ve kanıtları değiştirmez. Yapay zekâ ile Türkçe konuşabilirsiniz. Teknik plan ve kabul kayıtları STE-100 İngilizcesinde kalır.

## Değişiklik öncesi kontrol

**Proje belleği** ile geçmiş görevlerin kararlarını, dosyalarını ve test sonuçlarını inceleyin. **Etki analizi** ile bir değişiklikten etkilenen görevleri bulun. Dosya ilişkilerini kontrol edin ve tekrarlanacak testleri belirleyin.

Ayrıntılı örnekler için [proje belleği](README.md#project-memory), [etki analizi](README.md#impact-analysis) ve [değişiklik talepleri](README.md#change-requests) bölümlerine bakın.
