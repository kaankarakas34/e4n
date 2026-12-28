import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { calendarApi, readError, type CalendarPage } from '../api/intro';
import { Button } from '../shared/Button';
import { Logo } from '../shared/Logo';

const names: Record<string, string> = { google: 'Google Takvim', outlook: 'Outlook', link: 'Takvim linki' };
const outcomes: Record<string, string> = {
  izin: 'Takvim izni işaretlenmemiş. Yeniden deneyin ve izin ekranında takvim kutusunu işaretleyin.',
  olmadi: 'Takvim bağlanamadı. Lütfen yeniden deneyin.',
};

/** Görüşmeyi yapacak kişinin kendisine iletilen bağlantıyla açtığı takvim bağlama sayfası. */
export function CalendarConnectPage() {
  const { token = '' } = useParams();
  const [query] = useSearchParams();
  const [page, setPage] = useState<CalendarPage | null>(null);
  const [own, setOwn] = useState<{ name: string; phone: string; meetUrl: string } | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(outcomes[query.get('sonuc') ?? ''] ?? '');

  useEffect(() => { calendarApi.page(token).then(setPage, reason => setError(readError(reason))); }, [token]);
  async function act(run: () => Promise<CalendarPage>) {
    setBusy(true);
    setError('');
    try { setPage(await run()); setUrl(''); setOwn(null); } catch (reason) { setError(readError(reason)); } finally { setBusy(false); }
  }

  const button = 'flex min-h-12 w-full items-center justify-center rounded-md bg-white px-4 font-semibold text-slate-900 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e4n-red';
  const input = 'mt-2 block min-h-11 w-full rounded-md border border-e4n-border bg-white px-3 font-normal text-slate-900';
  // Önce takvim bağlanır, sonra bilgiler yazılır.
  const done = page?.provider && page.name && (page.provider === 'google' || page.meetUrl);
  const form = !page || done ? null : own ?? (page.provider ? { name: page.name, phone: page.phone, meetUrl: page.meetUrl } : null);
  const oauth = page?.google || page?.outlook;
  return <div className="min-h-screen bg-e4n-black text-e4n-white">
    <main className="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <Logo variant="icon" className="justify-start" />
      <h1 className="mt-8 font-display text-3xl font-black tracking-tight sm:text-4xl">{done ? 'Takviminiz bağlı' : form ? 'Bilgilerinizi yazın' : 'Takviminizi bağlayın'}</h1>
      {error && <p role="alert" className="mt-4 font-semibold text-red-400">{error}</p>}
      {!page ? !error && <p className="mt-4 text-e4n-muted">Yükleniyor…</p> : done && page.provider ? <>
        <p className="mt-4 text-e4n-muted">{page.name}, {names[page.provider]} bağlandı. Dolu olduğunuz saatlere E4N görüşmesi verilmeyecek.{page.provider === 'google' && ' Her görüşme, kendi Google Meet linkiyle “E4N Görüşmeleri” takviminize eklenecek.'} Bu sayfayı kapatabilirsiniz.</p>
        <Button className="mt-6" variant="quiet" disabled={busy} onClick={() => { if (confirm('Takvim bağlantısı kaldırılsın mı? Yeniden bağlayana kadar size görüşme verilmez.')) void act(() => calendarApi.disconnect(token)); }}>Bağlantıyı kaldır</Button>
      </> : form ? <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void act(() => calendarApi.details(token, form)); }}>
        <p className="text-e4n-muted">{page.provider ? names[page.provider] + ' bağlandı. Son adım: adınızı ve WhatsApp numaranızı yazın, görüşme saatleriniz açılsın.' + (page.provider === 'google' ? ' Her görüşmenin Google Meet linki kendiliğinden oluşur.' : '') : 'Bilgilerinizi düzeltip kaydedin.'}</p>
        <label className="block font-semibold">Ad soyad
          <input required maxLength={120} autoComplete="name" className={input} value={form.name} onChange={event => setOwn({ ...form, name: event.target.value })} /></label>
        <label className="block font-semibold">WhatsApp numarası
          <input required type="tel" autoComplete="tel" placeholder="05xx xxx xx xx" className={input} value={form.phone} onChange={event => setOwn({ ...form, phone: event.target.value })} />
          <span className="mt-1 block text-sm font-normal text-e4n-muted">Görüşme bilgisi ve hatırlatma bu numaraya gelir.</span></label>
        {page.provider && page.provider !== 'google' && <label className="block font-semibold">Size ait Google Meet linki
          <input required type="url" placeholder="https://meet.google.com/abc-defg-hij" className={input} value={form.meetUrl} onChange={event => setOwn({ ...form, meetUrl: event.target.value })} />
          <span className="mt-1 block text-sm font-normal text-e4n-muted">meet.google.com → Yeni toplantı → Daha sonrası için toplantı oluştur. Başkasıyla aynı linki kullanmayın.</span></label>}
        <Button type="submit" variant="brand" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Button>
      </form> : <>
        <p className="mt-4 text-e4n-muted">E4N tanışma görüşmelerini yapacak kişiler arasına eklendiniz. Takviminizi bağladığınızda dolu olduğunuz saatlere E4N görüşmesi verilmez. Yalnız dolu ve boş saatleriniz kullanılır; etkinliklerinizin adı ve içeriği saklanmaz.</p>
        {page.name && <button type="button" className="mt-2 min-h-11 text-sm underline" onClick={() => setOwn({ name: page.name, phone: page.phone, meetUrl: page.meetUrl })}>Bilgilerimi düzelt</button>}
        {oauth && <div className="mt-6 space-y-3">
          {page.google && <a className={button} href={calendarApi.startUrl(token, 'google')}>Google Takvim ile bağla</a>}
          {page.outlook && <a className={button} href={calendarApi.startUrl(token, 'outlook')}>Outlook ile bağla</a>}
        </div>}
        <form className="mt-6 rounded-lg border border-e4n-border bg-e4n-surface p-5" onSubmit={event => { event.preventDefault(); void act(() => calendarApi.link(token, url)); }}>
          <label className="block font-semibold">{oauth ? 'iCloud veya başka bir takvim' : 'Takviminizin iCal (.ics) adresi'}
            <input required value={url} onChange={event => setUrl(event.target.value)} placeholder="https://…/basic.ics" autoComplete="off"
              className={input} /></label>
          <Button type="submit" variant="brand" className="mt-4" disabled={busy}>{busy ? 'Takvim okunuyor…' : 'Takvimi bağla'}</Button>
          <h2 className="mt-6 font-semibold">Adresi nereden bulurum?</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-e4n-muted">
            <li><strong className="text-e4n-white">Google:</strong> Bilgisayarda Google Takvim → Ayarlar → takviminizin adı → Takvimi entegre et → iCal biçiminde gizli adres.</li>
            <li><strong className="text-e4n-white">Outlook:</strong> Outlook web → Ayarlar → Takvim → Paylaşılan takvimler → Takvim yayımla → ICS linki.</li>
            <li><strong className="text-e4n-white">iCloud:</strong> Takvim uygulaması → takvimin yanındaki bilgi düğmesi → Herkese Açık Takvim → Bağlantıyı paylaş.</li>
          </ul>
        </form>
      </>}
    </main>
  </div>;
}
