import { useCallback, useEffect, useMemo, useState } from 'react';
import { crmApi, readError, type AdminCalendar, type AdminSlot } from '../../api/intro';
import { Button } from '../../shared/Button';
import { KabumiBookings } from '../KabumiBookings';
import { field } from './crmShared';

const zone = 'Europe/Istanbul';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
const dayLabel = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone });
const clock = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: zone });
const weekdays: [number, string][] = [[1, 'Pzt'], [2, 'Sal'], [3, 'Çar'], [4, 'Per'], [5, 'Cum'], [6, 'Cmt'], [0, 'Paz']];

function daysBetween(first: string, last: string, picked: number[]) {
  const days: string[] = [];
  for (let at = Date.parse(first); at <= Date.parse(last) && days.length <= 62; at += 86400000) {
    if (picked.includes(new Date(at).getUTCDay())) days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

export function IntroCalendarAdmin({ onOpenLead, onChanged }: { onOpenLead: (id: string) => void; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<AdminCalendar | null>(null);
  const [plan, setPlan] = useState({ hostId: '', first: today(), last: new Date(Date.now() + 13 * 86400000).toISOString().slice(0, 10), days: [1, 2, 3, 4, 5], from: '10:00', to: '17:00', minutes: 30, meetUrl: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await crmApi.calendar();
      setData(next);
      setPlan(old => ({ ...old, hostId: old.hostId || next.hosts[0]?.id || '', meetUrl: old.meetUrl || next.lastMeetUrl }));
    } catch (error) { setMessage(readError(error)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(run: () => Promise<string | void>) {
    setBusy(true);
    setMessage('');
    try { setMessage(await run() || ''); await Promise.all([load(), onChanged()]); }
    catch (error) { setMessage(readError(error)); } finally { setBusy(false); }
  }

  const days = daysBetween(plan.first, plan.last, plan.days);
  const booked = data?.slots.filter(slot => slot.bookingId) ?? [];
  const waiting = booked.filter(slot => slot.state === 'confirmed' && Date.parse(slot.startsAt) <= Date.now());
  const upcoming = booked.filter(slot => slot.state === 'confirmed' && Date.parse(slot.startsAt) > Date.now());
  const free = useMemo(() => {
    const map = new Map<string, AdminSlot[]>();
    for (const slot of data?.slots.filter(item => !item.bookingId) ?? []) {
      const key = dayLabel.format(new Date(slot.startsAt));
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return [...map];
  }, [data]);

  const list = (slots: AdminSlot[]) => <ul className="mt-3 divide-y divide-slate-100">
    {slots.map(slot => <li key={slot.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div>
        <button type="button" className="font-semibold underline" onClick={() => slot.visitorId && onOpenLead(slot.visitorId)}>{slot.visitorName}</button>
        <p className="text-slate-600">{dayLabel.format(new Date(slot.startsAt))} {clock.format(new Date(slot.startsAt))} · {slot.host}</p>
        {slot.emailState === 'FAILED' && <p className="font-medium text-red-700">Onay e-postası gönderilemedi. Adayı arayın.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {Date.parse(slot.startsAt) <= Date.now() ? <>
          <Button size="sm" disabled={busy} onClick={() => act(() => crmApi.result(slot.bookingId!, 'completed'))}>Görüşüldü</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => crmApi.result(slot.bookingId!, 'no_show'))}>Katılmadı</Button>
        </> : <>
          <a className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 font-medium text-white" href={slot.meetUrl} target="_blank" rel="noreferrer">Meet’i aç</a>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (confirm(slot.visitorName + ' ile görüşme iptal edilsin ve adaya e-posta gönderilsin mi?')) void act(() => crmApi.result(slot.bookingId!, 'cancelled')); }}>İptal et</Button>
        </>}
      </div>
    </li>)}
  </ul>;

  const panel = 'rounded-lg border border-slate-200 bg-white p-5';
  return <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
    <div className="space-y-6">
      {waiting.length > 0 && <section className={panel + ' border-amber-300'}><h2 className="font-bold">Sonucu girilecek görüşmeler ({waiting.length})</h2>{list(waiting)}</section>}
      <section className={panel}><h2 className="font-bold">Yaklaşan görüşmeler ({upcoming.length})</h2>
        {upcoming.length ? list(upcoming) : <p className="mt-2 text-sm text-slate-600">Planlanmış görüşme yok.</p>}</section>
      <section className={panel}><h2 className="font-bold">Açık saatler</h2>
        {data && !free.length && <p className="mt-2 text-sm text-slate-600">Açık saat yok. Adaylar şu anda görüşme seçemez.</p>}
        {free.map(([day, slots]) => <div key={day} className="mt-4"><h3 className="text-sm font-semibold">{day}</h3>
          <div className="mt-2 flex flex-wrap gap-2">{slots.map(slot => <button key={slot.id} type="button" disabled={busy} title={slot.host + ' · Kapatmak için tıklayın'}
            aria-label={clock.format(new Date(slot.startsAt)) + ' saatini kapat'} onClick={() => act(() => crmApi.closeSlot(slot.id))}
            className="min-h-9 rounded-md border border-slate-300 px-3 text-sm tabular-nums hover:border-red-600 hover:text-red-700">{clock.format(new Date(slot.startsAt))} ×</button>)}</div></div>)}
      </section>
      <KabumiBookings />
    </div>
    <form className={panel + ' space-y-4 text-sm'} onSubmit={event => {
      event.preventDefault();
      void act(async () => {
        const { hostId, from, to, minutes, meetUrl } = plan;
        const { created, skipped } = await crmApi.openSlots({ hostId, from, to, minutes, meetUrl: meetUrl.trim(), days });
        return created + ' saat açıldı.' + (skipped ? ' ' + skipped + ' saat geçmişte kaldığı veya zaten açık olduğu için atlandı.' : '');
      });
    }}>
      <h2 className="text-base font-bold">Saat aç</h2>
      <label className="block font-medium">Görüşmeyi yapacak kişi
        <select className={field + ' mt-1 w-full'} required value={plan.hostId} onChange={event => setPlan({ ...plan, hostId: event.target.value })}>
          {data?.hosts.map(host => <option key={host.id} value={host.id}>{host.name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="font-medium">İlk gün<input type="date" required min={today()} className={field + ' mt-1 w-full'} value={plan.first} onChange={event => setPlan({ ...plan, first: event.target.value })} /></label>
        <label className="font-medium">Son gün<input type="date" required min={plan.first} className={field + ' mt-1 w-full'} value={plan.last} onChange={event => setPlan({ ...plan, last: event.target.value })} /></label>
        <label className="font-medium">Başlangıç<input type="time" required className={field + ' mt-1 w-full'} value={plan.from} onChange={event => setPlan({ ...plan, from: event.target.value })} /></label>
        <label className="font-medium">Bitiş<input type="time" required className={field + ' mt-1 w-full'} value={plan.to} onChange={event => setPlan({ ...plan, to: event.target.value })} /></label>
      </div>
      <fieldset><legend className="font-medium">Günler</legend><div className="mt-1 flex flex-wrap gap-1.5">
        {weekdays.map(([day, label]) => { const on = plan.days.includes(day); return <button key={day} type="button" aria-pressed={on}
          onClick={() => setPlan({ ...plan, days: on ? plan.days.filter(item => item !== day) : [...plan.days, day] })}
          className={'min-h-9 rounded-md border px-2.5 font-medium ' + (on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300')}>{label}</button>; })}</div></fieldset>
      <label className="block font-medium">Görüşme süresi
        <select className={field + ' mt-1 w-full'} value={plan.minutes} onChange={event => setPlan({ ...plan, minutes: Number(event.target.value) })}>
          {[15, 20, 30, 45, 60].map(value => <option key={value} value={value}>{value} dakika</option>)}</select></label>
      <label className="block font-medium">Google Meet linki
        <input type="url" required placeholder="https://meet.google.com/abc-defg-hij" className={field + ' mt-1 w-full'} value={plan.meetUrl} onChange={event => setPlan({ ...plan, meetUrl: event.target.value })} /></label>
      <Button type="submit" className="w-full" disabled={busy || !days.length || days.length > 62}>{days.length ? days.length + ' gün için saat aç' : 'Gün seçin'}</Button>
      {days.length > 62 && <p>En çok 62 gün seçin.</p>}
      {message && <p role="status" className="font-medium">{message}</p>}
    </form>
  </div>;
}
