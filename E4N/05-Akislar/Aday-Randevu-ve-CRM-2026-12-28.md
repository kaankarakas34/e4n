---
title: Aday randevu ve CRM akışı
date: 2026-12-28
---

# Aday randevu ve CRM akışı / 28 Aralık 2026

Durum: `4e8a49e` 28 Aralık 2026'da üretimde, migration 0056 uygulandı. Meta bildirimi, Kapso mesajları ve takvim saatleri henüz açık değil; canlı CRM ekranı yönetici oturumuyla görülmedi.

## Kararlar

- Tanışma görüşmesi Kabumi yerine E4N içindeki takvimden seçilir. Eski Kabumi randevuları okunmaya devam eder.
- Akış: Meta reklam formu → CRM → şehir kontrolü → Kapso WhatsApp mesajı (video ve takvim linki) → gün ve saat seçimi → Google Meet.
- Hizmet alanı İstanbul, İzmir, Ankara ve ilçeleridir. Dışındaki adaya mesaj gitmez, kayıt "Hizmet alanı dışı" bölümünde ayrı durur. Şehri boş veya anlaşılmayan aday "Şehri kontrol et" bölümünde yönetici kararını bekler.
- Excel ile eklenen adaylara otomatik mesaj gitmez.
- Yalnız "Adsız form 22.01.2026 17:12" (850509851184981) formunun başvuruları alınır (`META_FORM_IDS`). Sayfadaki "eğitim" ve "beyaz yaka form" bağlanmaz.

## CRM

- Yeni CRM'den önceki bütün kayıtlar "Eski lead (Old lead)" bölümündedir, silinmez; Bugün, pano ve rapora girmez. 7 Aralık'tan başlayan 55 Meta başvurusu ve sonrası yenidir. Eski aday yeniden başvurur, yazar, görüşme alır veya elle taşınırsa yeni adaylara geçer.
- Bugün listesi: cevap bekleyen, bugünkü görüşme, sonucu girilmeyen, mesajı ulaşmayan, katılmayan, iki gündür saat seçmeyen ve şehri belirsiz adaylar. "İlgilendim" adayı yeni bir şey olana kadar listeden çıkarır.
- WhatsApp konuşması aday kartındadır. Serbest mesaj yalnız adayın son mesajından sonraki 24 saatte gönderilir (WhatsApp kuralı).
- Hatırlatma günde bir kez 10.00'da çalışır (`crm-reminders`): saat seçmeyene iki gün sonra bir kez, ertesi günün sonuna kadar görüşmesi olana bir kez. Yanıt yazmış adaya saat seçme hatırlatması gitmez.
- Sorumlu yalnız aktif yönetici olabilir. Koltuk kuralı üyelik teklifiyle aynıdır; meslek listede yoksa koltuk hükmü verilmez.
- Rapor: reklam, kampanya, şehir, meslek ve kaynak bazında başvuru, görüşme ve üyelik sayısı. Harcama yoktur.

## Yayın sırası

1. Tamam: `0056_intro_calendar_and_crm.sql` üretime uygulandı.
2. Kod yayında. Kalan: CRM'deki Görüşme takvimi bölümünden saatler açılır.
3. Vercel'e `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_ACCESS_TOKEN`, `META_FORM_IDS`, `KAPSO_API_KEY`, `KAPSO_PHONE_NUMBER_ID`, `KAPSO_WELCOME_TEMPLATE`, `KAPSO_NUDGE_TEMPLATE`, `KAPSO_MEETING_TEMPLATE`, `KAPSO_WEBHOOK_SECRET`, `KAPSO_WELCOME_VIDEO_URL` girilir.
4. Meta sayfası uygulamanın `leadgen` olayına abone edilir (`/api/meta/leads`). Kapso webhook'u `/api/kapso/webhook` adresine bağlanır.
5. WhatsApp şablonu onaylanır: gövdede ad, düğmede `https://www.event4network.com/gorusme/{{1}}`. Video için herkese açık MP4 gerekir; YouTube linki kullanılamaz. Hatırlatma şablonlarında düğme aynıdır; gövdede ad, görüşme hatırlatmasında ayrıca tarih ve saat ({{2}}) bulunur.

## Doğrulama

- Geçti: `intro-calendar-crm`, `kabumi-webhook`, `membership-offer`, `membership-pilot-preflight`, `membership-intro-scheduling`, `admin-access` sözleşmeleri, `npm run check`, build, değişen ekranlarda lint.
- Tarayıcıda örnek kişilerle: takvim sayfası, aday ana sayfası, CRM panosu, aday ayrıntısı, saat açma, CSV aktarımı, Bugün listesi, cevap yazma, görüşme sonucu, sorumlu, rapor; masaüstü ve mobil.
- 7-27 Aralık Meta dosyasındaki 55 başvuru 28 Aralık'ta canlıya eklendi, mesaj gönderilmedi: 47 hizmet alanında, 3 dışında, 5 kontrol bekler. Canlı sayım: 405 eski, 55 yeni kayıt.
- Meta API okuması geçti (Graph API Explorer, E4N Lead Connector, v27.0): form aktif, 89 başvuru okunuyor, dosyadaki 55 başvurunun hepsi API'de var; kalan 34 kayıt 13-28 Ekim tarihli. Başvuru alanları ve reklam adı geliyor. Canlı bildirim (webhook) ve kalıcı sayfa anahtarı açık.
- Çalıştırılmadı: `web-jobs-target-rules-and-scheduler` ve `web-job-operations` sözleşmeleri (Docker kapalı).
- Excel'den ekle: dosyanın tamamı her seferinde yüklenebilir. Ayıklamayı sunucu yapar (`crm-import.js`): kayıtlı telefon/e-posta atlanır, 7 Aralık 2026'dan önceki başvuru Eski lead'e girer, yeniden başvuran eski lead yeni adaylara geçer. Meta xls dosyasıyla yerelde denendi: ilk yükleme 55 yeni, ikinci yükleme 55 atlandı.
- Denenmedi: gerçek Meta başvurusu, gerçek WhatsApp mesajı (video başlığının biçimi dahil), gerçek e-posta.
