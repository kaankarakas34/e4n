# Kabumi randevularını E4N’ye bağlama

`POST /api/kabumi/webhook` Kabumi’den gelen imzalı E4N randevularını alır. Randevu kaydı Kabumi kimliğine, teslim kaydı ise `x-kabumi-delivery` kimliğine bağlıdır. E4N’de iptal edilen randevu geçmişte kalır ve Meet bağlantısı ekranda kapanır.

1. İlk pilot için sunucuda `MEMBERSHIP_OFFER_CHECKOUT=paused` kullanın. Sürümlü veritabanı göçünü uygulayıp ödeme kapalı açılış kontrolünü çalıştırın.
2. Kabumi’de **Şirket → E4N → Şirket sistemine bildirim (webhook)** alanına E4N’nin HTTPS adresini ve `/api/kabumi/webhook` yolunu girin.
3. Kabumi’nin gösterdiği imza anahtarını E4N sunucu ortamında `KABUMI_WEBHOOK_SECRET` olarak tanımlayın. İmza anahtarı tarayıcı ayarlarına ve loglara girmez.
4. İlk tanışma türünün adı **Tanışma görüşmesi** ise aday kartında otomatik tanınır. Başka bir ad kullanıyorsanız `KABUMI_INTRO_TYPE_ID` değerini o etkinlik türünün Kabumi kimliği olarak tanımlayın.
5. **Test gönder** ile 200 yanıtını doğrulayın. Ardından bir test randevusu oluşturun, saatini değiştirin ve iptal edin. **Admin → CRM → Kabumi randevuları** ekranında üç adımda da aynı kaydı kontrol edin. Açık tanışma isteği olan aday, randevunun son durumunu ana sayfasında görür.

E4N e-posta adresi üzerinden mevcut hesap ve CRM kaydını arar. İkisi de yoksa bir CRM kaydı açar. Kabumi’nin rıza alanı yalnız randevuya kaydedilir. Bu entegrasyon CRM kişisini pazarlama listesine eklemez ve Meet davetini yeniden göndermez.

Kabumi her yeniden denemede aynı teslim kimliğini kullanmalı ve gövdeyi güncel zaman damgasıyla imzalamalıdır. Veritabanı hatasında E4N 503 döner. Randevu ve teslim kimliği aynı işlemde yazıldığı için aynı teslim daha sonra yeniden işlenebilir.
