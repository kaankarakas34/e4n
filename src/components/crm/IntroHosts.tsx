import { useState } from 'react';
import { crmApi, type IntroHost } from '../../api/intro';
import { Button } from '../../shared/Button';
import { field } from './crmShared';

const empty = { name: '', email: '', phone: '', meetUrl: '' };
const providers: Record<string, string> = { google: 'Google Takvim', outlook: 'Outlook', link: 'Takvim linki' };
const status = (host: IntroHost) => host.state === 'CONNECTED' ? { text: 'Onaylı · ' + providers[host.provider ?? ''], tone: 'bg-emerald-100 text-emerald-900' }
  : host.state === 'BROKEN' ? { text: 'Takvim bağlantısı koptu', tone: 'bg-red-100 text-red-900' }
    : { text: 'Takvimini bağlaması bekleniyor', tone: 'bg-amber-100 text-amber-900' };
const whatsapp = (url: string) => 'https://wa.me/?text=' + encodeURIComponent('Merhaba, E4N tanışma görüşmeleri için bilgilerinizi yazıp takviminizi bu bağlantıdan bağlayabilirsiniz. Bağlantı size özeldir ve 14 gün geçerlidir:\n' + url);

/** Görüşmeyi yapacak kişiler: yalnız mail girilir; kişi bilgilerini yazıp takvimini yöneticinin ilettiği bağlantıdan bağlar. */
export function IntroHosts({ hosts, busy, act }: { hosts: IntroHost[]; busy: boolean; act: (run: () => Promise<string | void>) => Promise<void> }) {
  const [form, setForm] = useState<(typeof empty & { id?: string; known?: IntroHost }) | null>(null);

  const [link, setLink] = useState<{ id: string; url: string; copied?: boolean } | null>(null);
  const full = Boolean(form?.known?.name);

  return <section className="rounded-lg border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">Görüşmeyi yapacak kişiler</h2>
      {!form && <Button size="sm" onClick={() => { setForm(empty); setLink(null); }}>Kişi ekle</Button>}
    </div>
    <p className="mt-1 text-sm text-slate-600">Mail adresini yazın, çıkan bağlantıyı kişiye gönderin. Kişi takvimini bağlayıp bilgilerini yazınca onaylı olur. Google ile bağlananlarda her görüşmeye ayrı Meet linki kendiliğinden açılır. Admin hesabı gerekmez. Aday bir saati, o saatte en az bir onaylı kişi boşsa görür.</p>
    {form && <form className="mt-4 grid gap-3 text-sm sm:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      const { id, name, email, phone, meetUrl } = form;
      void act(async () => {
        const result = id ? await crmApi.editHost(id, { name, email, phone, meetUrl }) : await crmApi.addHost({ email });
        setForm(null);
        if (!('url' in result)) return 'Kaydedildi.';
        setLink(result);
      });
    }}>
      {full && <label className="font-medium">Ad soyad<input required maxLength={120} className={field + ' mt-1 w-full'} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>}
      <label className="font-medium">E-posta<input required type="email" className={field + ' mt-1 w-full'} value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>
      {full && <><label className="font-medium">WhatsApp numarası<input type="tel" placeholder="05xx xxx xx xx" className={field + ' mt-1 w-full'} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
      {form.known?.provider && form.known.provider !== 'google' && <><label className="font-medium">Google Meet linki<input required type="url" placeholder="https://meet.google.com/abc-defg-hij" className={field + ' mt-1 w-full'} value={form.meetUrl} onChange={event => setForm({ ...form, meetUrl: event.target.value })} /></label>
      <p className="text-slate-600 sm:col-span-2">Her kişinin Meet linki ayrı olmalı; yoksa aynı saatteki iki görüşme aynı odaya düşer.</p></>}</>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>{form.id ? 'Kaydet' : 'Ekle ve bağlantıyı al'}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setForm(null)}>Vazgeç</Button>
      </div>
    </form>}
    {!hosts.length && !form && <p className="mt-4 text-sm">Henüz kimse eklenmedi.</p>}
    <ul className="mt-3 divide-y divide-slate-100">{hosts.map(host => {
      const { text, tone } = status(host);
      return <li key={host.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div className="min-w-0"><p className="font-semibold">{host.name || host.email}</p>
          <p className="break-words text-slate-600">{host.name ? [host.email, host.phone || 'WhatsApp numarası yok'].join(' · ') : 'Bilgilerini henüz yazmadı'}</p>
          <span className={'mt-1 inline-block rounded px-2 py-0.5 text-xs font-medium ' + tone}>{text}</span></div>
        {link?.id === host.id && <div className="order-last w-full rounded-md border border-slate-200 p-3">
          <label className="block font-medium">Bu kişiye gönderilecek bağlantı
            <input readOnly autoFocus className={field + ' mt-1 w-full'} value={link.url} onFocus={event => event.target.select()} /></label>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={async () => { try { await navigator.clipboard.writeText(link.url); setLink({ ...link, copied: true }); } catch { window.prompt('Bağlantı', link.url); } }}>{link.copied ? 'Kopyalandı' : 'Kopyala'}</Button>
            <Button size="sm" variant="outline" onClick={() => window.open(whatsapp(link.url), '_blank', 'noopener')}>WhatsApp'ta aç</Button>
          </div>
          <p className="mt-2 text-slate-600">14 gün geçerlidir. Yeni bağlantı alırsanız bu bağlantı çalışmaz.</p>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => { setLink({ id: host.id, url: (await crmApi.inviteHost(host.id)).url }); })}>Yeni bağlantı al</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setForm({ id: host.id, name: host.name, email: host.email, phone: host.phone, meetUrl: host.meetUrl, known: host })}>Düzenle</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (confirm((host.name || host.email) + ' kaldırılsın ve açık saatleri kapatılsın mı?')) void act(async () => { await crmApi.removeHost(host.id); setLink(null); return (host.name || host.email) + ' kaldırıldı.'; }); }}>Kaldır</Button>
        </div>
      </li>;
    })}</ul>
  </section>;
}
