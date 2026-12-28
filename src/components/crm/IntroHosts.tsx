import { useState } from 'react';
import { crmApi, type IntroHost } from '../../api/intro';
import { Button } from '../../shared/Button';
import { field } from './crmShared';

const empty = { name: '', email: '', phone: '', meetUrl: '' };
const providers: Record<string, string> = { google: 'Google Takvim', outlook: 'Outlook', link: 'Takvim linki' };
const status = (host: IntroHost) => host.state === 'CONNECTED' ? { text: 'Onaylı · ' + providers[host.provider ?? ''], tone: 'bg-emerald-100 text-emerald-900' }
  : host.state === 'BROKEN' ? { text: 'Takvim bağlantısı koptu', tone: 'bg-red-100 text-red-900' }
    : host.inviteState === 'FAILED' ? { text: 'Mail gönderilemedi', tone: 'bg-red-100 text-red-900' }
      : { text: 'Takvimini bağlaması bekleniyor', tone: 'bg-amber-100 text-amber-900' };
const sentText = (state: string) => state === 'SENT' ? 'Takvim bağlama maili gönderildi.' : 'Mail gönderilemedi. Adresi kontrol edip yeniden gönderin.';

/** Görüşmeyi yapacak kişiler: yalnız mail girilir; kişi bilgilerini yazıp takvimini maildeki bağlantıdan bağlar. */
export function IntroHosts({ hosts, busy, act }: { hosts: IntroHost[]; busy: boolean; act: (run: () => Promise<string | void>) => Promise<void> }) {
  const [form, setForm] = useState<(typeof empty & { id?: string; meetUrl0?: string }) | null>(null);

  const full = Boolean(form?.meetUrl0);

  return <section className="rounded-lg border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">Görüşmeyi yapacak kişiler</h2>
      {!form && <Button size="sm" onClick={() => setForm(empty)}>Kişi ekle</Button>}
    </div>
    <p className="mt-1 text-sm text-slate-600">Mail adresini yazın; kişi maildeki bağlantıdan bilgilerini yazıp takvimini bağlayınca onaylı olur. Admin hesabı gerekmez. Aday bir saati, o saatte en az bir onaylı kişi boşsa görür.</p>
    {form && <form className="mt-4 grid gap-3 text-sm sm:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      const { id, name, email, phone, meetUrl } = form;
      void act(async () => {
        const result = id ? await crmApi.editHost(id, { name, email, phone, meetUrl }) : await crmApi.addHost({ email });
        setForm(null);
        return 'inviteState' in result ? sentText(result.inviteState) : 'Kaydedildi.';
      });
    }}>
      {full && <label className="font-medium">Ad soyad<input required maxLength={120} className={field + ' mt-1 w-full'} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>}
      <label className="font-medium">E-posta<input required type="email" className={field + ' mt-1 w-full'} value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>
      {full && <><label className="font-medium">WhatsApp numarası<input type="tel" placeholder="05xx xxx xx xx" className={field + ' mt-1 w-full'} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
      <label className="font-medium">Google Meet linki<input required type="url" placeholder="https://meet.google.com/abc-defg-hij" className={field + ' mt-1 w-full'} value={form.meetUrl} onChange={event => setForm({ ...form, meetUrl: event.target.value })} /></label>
      <p className="text-slate-600 sm:col-span-2">Her kişinin Meet linki ayrı olmalı; yoksa aynı saatteki iki görüşme aynı odaya düşer.</p></>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>{form.id ? 'Kaydet' : 'Ekle ve mail gönder'}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setForm(null)}>Vazgeç</Button>
      </div>
    </form>}
    {!hosts.length && !form && <p className="mt-4 text-sm">Henüz kimse eklenmedi.</p>}
    <ul className="mt-3 divide-y divide-slate-100">{hosts.map(host => {
      const { text, tone } = status(host);
      return <li key={host.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div className="min-w-0"><p className="font-semibold">{host.name || host.email}</p>
          <p className="break-words text-slate-600">{host.meetUrl ? [host.email, host.phone || 'WhatsApp numarası yok'].join(' · ') : 'Bilgilerini henüz yazmadı'}</p>
          <span className={'mt-1 inline-block rounded px-2 py-0.5 text-xs font-medium ' + tone}>{text}</span></div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => sentText((await crmApi.inviteHost(host.id)).inviteState))}>
            {host.state === 'CONNECTED' ? 'Bağlantı maili gönder' : 'Maili yeniden gönder'}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setForm({ id: host.id, name: host.name, email: host.email, phone: host.phone, meetUrl: host.meetUrl, meetUrl0: host.meetUrl })}>Düzenle</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (confirm((host.name || host.email) + ' kaldırılsın ve açık saatleri kapatılsın mı?')) void act(async () => { await crmApi.removeHost(host.id); return (host.name || host.email) + ' kaldırıldı.'; }); }}>Kaldır</Button>
        </div>
      </li>;
    })}</ul>
  </section>;
}
