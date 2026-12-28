-- Her randevunun kendi Google Meet linki olur; link, görüşmeyi yapan kişinin hesabındaki "E4N Görüşmeleri" takviminde açılır.
ALTER TABLE intro_hosts ADD COLUMN meet_calendar text;
ALTER TABLE intro_bookings ADD COLUMN meet_url text;
-- Önceki izin yalnız dolu saatleri okuyordu; Google ile bağlananlar yeni izin için bir kez daha bağlanır.
UPDATE intro_hosts SET broken_at=now() WHERE provider='google' AND broken_at IS NULL;
