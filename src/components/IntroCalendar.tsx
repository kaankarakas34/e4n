import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { introApi, readError, type IntroPage } from '../api/intro';
import { Button } from '../shared/Button';

const zone = 'Europe/Istanbul';
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
const dayName = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', timeZone: zone });
const dayNumber = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: zone });
const clock = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: zone });
const full = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeStyle: 'short', timeZone: zone });

/** Adayın kendi bağlantısıyla gün ve saat seçtiği takvim. */
export function IntroCalendar({ token, onChange, onLoad }: { token: string; onChange?: () => void; onLoad?: (page: IntroPage) => void }) {
  const [page, setPage] = useState<IntroPage | null>(null);
  const [day, setDay] = useState('');
  const [slotId, setSlotId] = useState('');
  const [email, setEmail] = useState('');
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loaded = useRef(onLoad);
  loaded.current = onLoad;

  const load = useCallback(async () => {
    try {
      const next = await introApi.page(token);
      setPage(next);
      loaded.current?.(next);
    } catch (reason) { setError(readError(reason)); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const days = useMemo(() => {
    const map = new Map<string, IntroPage['slots']>();
    for (const slot of page?.slots ?? []) {
      const key = dayKey.format(new Date(slot.startsAt));
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return [...map];
  }, [page]);

  async function act(run: () => Promise<IntroPage>) {
    setBusy(true);
    setError('');
    try {
      setPage(await run());
      setChanging(false);
      setSlotId('');
      onChange?.();
    } catch (reason) {
      setError(readError(reason));
      setSlotId('');
      await introApi.page(token).then(setPage).catch(() => undefined);
    } finally { setBusy(false); }
  }

  const alert = error && <p role="alert" className="mt-4 font-semibold text-e4n-red">{error}</p>;
  if (!page) return alert || <p className="text-e4n-muted">Takvim yükleniyor…</p>;
  if (page.booking?.state === 'completed') return <p>Tanışma görüşmeniz yapıldı. Teşekkür ederiz.</p>;
  if (page.closed) return <p>Bu başvuru için görüşme saati seçilemiyor.</p>;

  const booked = page.booking?.state === 'confirmed' && Date.parse(page.booking.endsAt) > Date.now() ? page.booking : null;
  if (booked && !changing) return <div>
    <p className="text-sm font-medium text-e4n-muted">Görüşmeniz planlandı</p>
    <p className="mt-1 text-2xl font-bold tracking-tight">{full.format(new Date(booked.startsAt))}</p>
    <p className="mt-1 text-e4n-muted">{booked.host} ile · İstanbul saati</p>
    {!booked.meetUrl && <p className="mt-4">Google Meet linkiniz hazırlanıyor. Bu sayfayı birazdan yenileyin; link burada görünecek.</p>}
    {booked.meetUrl && <p className="mt-4">Görüşme saatinde buradan katılın:{' '}
      <a className="break-all font-semibold underline decoration-e4n-red decoration-2 underline-offset-4" href={booked.meetUrl} target="_blank" rel="noreferrer">{booked.meetUrl}</a></p>}
    <p className="mt-2 text-sm text-e4n-muted">{booked.emailSent
      ? 'Bilgiler e-posta adresinize gönderildi. Gelmediyse gereksiz klasörüne bakın.'
      : 'E-posta gönderilemedi. Görüşme linkini buradan kaydedin.'}</p>
    <div className="mt-5 flex flex-wrap gap-3">
      <Button variant="quiet" disabled={busy} onClick={() => setChanging(true)}>Saati değiştir</Button>
      <Button variant="quiet" disabled={busy} onClick={() => { if (confirm('Görüşmeyi iptal etmek istiyor musunuz?')) void act(() => introApi.cancel(token)); }}>Görüşmeyi iptal et</Button>
    </div>
    {alert}
  </div>;

  const current = days.find(([key]) => key === day) ?? days[0];
  const chosen = page.slots.find(slot => slot.id === slotId);
  return <div>
    {page.booking?.state === 'cancelled' && !changing && <p className="mb-4 text-e4n-muted">Önceki görüşmeniz iptal edildi. Yeni bir saat seçebilirsiniz.</p>}
    {!current ? <p>Şu anda açık saat yok. Yeni saatler açıldığında bu sayfadan seçebilirsiniz.</p> : <>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="group" aria-label="Gün seçin">
        {days.map(([key, slots]) => {
          const date = new Date(slots[0].startsAt);
          const active = key === current[0];
          return <button key={key} type="button" aria-pressed={active} onClick={() => { setDay(key); setSlotId(''); }}
            className={'min-w-[5rem] shrink-0 rounded-lg border px-3 py-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e4n-white '
              + (active ? 'border-e4n-red bg-e4n-red text-white' : 'border-e4n-border hover:bg-e4n-elevated')}>
            <span className="block text-sm">{dayName.format(date)}</span>
            <span className="block font-bold">{dayNumber.format(date)}</span>
          </button>;
        })}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5" role="group" aria-label="Saat seçin">
        {current[1].map(slot => <button key={slot.id} type="button" aria-pressed={slot.id === slotId} onClick={() => setSlotId(slot.id)}
          className={'min-h-11 rounded-lg border font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e4n-white '
            + (slot.id === slotId ? 'border-e4n-red bg-e4n-red text-white' : 'border-e4n-border hover:bg-e4n-elevated')}>
          {clock.format(new Date(slot.startsAt))}
        </button>)}
      </div>
      {chosen && <form className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void act(() => introApi.book(token, chosen.id, email)); }}>
        {page.needsEmail && <label className="block font-medium">E-posta adresiniz
          <input type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email"
            className="mt-1 block min-h-11 w-full max-w-sm rounded-md border border-e4n-border bg-white px-3 text-slate-900" />
        </label>}
        <Button type="submit" variant="brand" className="h-auto whitespace-normal py-2" disabled={busy}>{busy ? 'Kaydediliyor…' : full.format(new Date(chosen.startsAt)) + ' için onayla'}</Button>
      </form>}
    </>}
    {changing && <Button className="mt-4" variant="quiet" onClick={() => { setChanging(false); setSlotId(''); }}>Vazgeç</Button>}
    {alert}
  </div>;
}
