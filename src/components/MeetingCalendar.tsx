import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/api';

export interface Meeting {
  group_name: string;
  kind: 'online' | 'in_person';
  title: string;
  start_at: string;
  location: string | null;
}

const TZ = 'Europe/Istanbul';
const fmt = (value: string, options: Intl.DateTimeFormatOptions) =>
  new Date(value).toLocaleString('tr-TR', { timeZone: TZ, ...options });
// sv-SE biçimi YYYY-MM-DD verir.
const dayKey = (value: string) => new Date(value).toLocaleDateString('sv-SE', { timeZone: TZ });
const place = (m: Meeting) => (m.kind === 'online' ? 'Zoom' : m.location || 'Yer açıklanacak');

export function useMeetings() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let active = true;
    api.getMeetingCalendar()
      .then((rows: Meeting[]) => { if (active) { setMeetings(rows); setState('ready'); } })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, []);
  return { meetings, state };
}

const WEEKDAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

export function MeetingCalendar({ ready }: { ready: boolean }) {
  const { meetings, state } = useMeetings();
  const [group, setGroup] = useState('');
  const [all, setAll] = useState(false);
  // Sayfa içi geçişte takvim yüklenince bağlantının gösterdiği yere iner.
  useEffect(() => {
    if (!ready || state === 'loading' || window.location.hash !== '#toplanti-takvimi') return;
    const frame = requestAnimationFrame(() => document.getElementById('toplanti-takvimi')?.scrollIntoView({ behavior: 'instant' }));
    return () => cancelAnimationFrame(frame);
  }, [ready, state]);
  const groups = useMemo(() => [...new Set(meetings.map(m => m.group_name))], [meetings]);
  const months = useMemo(() => {
    const map = new Map<string, Meeting[]>();
    for (const m of meetings) {
      if (group && m.group_name !== group) continue;
      const key = dayKey(m.start_at).slice(0, 7);
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return [...map];
  }, [meetings, group]);
  const shown = all ? months : months.slice(0, 3);

  return (
    <section id="toplanti-takvimi" className="scroll-mt-24 bg-[#0a0a0a] py-16 text-white sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Toplantı takvimi</h2>
        <p className="mt-3 max-w-2xl text-slate-300">
          Kapalı grupların online toplantıları ve yüz yüze buluşmaları. Katılım, grup üyeleri ve ziyaret hakkı olan adaylar içindir.
        </p>
        <div className="mt-5 flex flex-wrap gap-x-7 gap-y-2 text-sm">
          <span className="flex items-center gap-2"><i aria-hidden="true" className="h-4 w-4 rounded-full bg-red-600" />Online, Zoom</span>
          <span className="flex items-center gap-2"><i aria-hidden="true" className="h-4 w-4 rounded-full bg-[#fafafa]" />Yüz yüze</span>
        </div>
        {groups.length > 1 && (
          <label className="mt-6 flex flex-wrap items-center gap-3 text-sm font-semibold" htmlFor="meeting-group">Grup
            <select id="meeting-group" value={group} onChange={e => setGroup(e.target.value)}
              className="min-h-11 rounded-xl border border-neutral-600 bg-[#0a0a0a] px-3 text-base text-white">
              <option value="">Tüm gruplar</option>
              {groups.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
        )}
        {state === 'loading' ? <p role="status" className="mt-10 text-slate-300">Takvim yükleniyor...</p>
          : state === 'error' ? <p role="alert" className="mt-10 text-slate-300">Takvim şu anda yüklenemedi. Sayfayı yenileyip tekrar deneyin.</p>
          : months.length === 0 ? <p className="mt-10 text-slate-300">Planlanmış toplantı bulunmuyor.</p>
          : <>
            <div className="mt-10 grid gap-x-10 gap-y-12 md:grid-cols-2 lg:grid-cols-3">
              {shown.map(([key, items]) => <Month key={key} month={key} items={items} showGroup={groups.length > 1} />)}
            </div>
            {months.length > 3 && (
              <button type="button" onClick={() => setAll(v => !v)} aria-expanded={all}
                className="mt-10 min-h-11 rounded-full border border-[#52525b] px-6 text-sm font-bold text-[#fafafa] hover:border-[#fafafa]">
                {all ? 'İlk üç ayı göster' : `Tüm takvimi göster (${months.length} ay)`}
              </button>
            )}
          </>}
      </div>
    </section>
  );
}

function Month({ month, items, showGroup }: { month: string; items: Meeting[]; showGroup: boolean }) {
  const [year, m] = month.split('-').map(Number);
  const offset = (new Date(year, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, m, 0).getDate();
  const kinds = new Map(items.map(i => [Number(dayKey(i.start_at).slice(8)), i.kind]));
  return (
    <article>
      <h3 className="text-lg font-bold">{new Date(year, m - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</h3>
      <div aria-hidden="true" className="my-4 grid grid-cols-7 gap-y-1 text-center text-sm tabular-nums text-neutral-400">
        {WEEKDAYS.map(d => <span key={d} className="pb-1 text-xs">{d}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const kind = kinds.get(i + 1);
          return <span key={i} className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full ${
            kind === 'online' ? 'bg-red-600 font-bold text-white' : kind ? 'bg-[#fafafa] font-bold text-[#0a0a0a]' : ''}`}>{i + 1}</span>;
        })}
      </div>
      <ul className="border-t border-neutral-700">
        {items.map(i => (
          <li key={i.group_name + i.start_at} className="grid grid-cols-[88px_1fr] gap-3 border-b border-neutral-700 py-2.5">
            <time dateTime={i.start_at} className="font-semibold">{fmt(i.start_at, { day: 'numeric', month: 'long' })}</time>
            <div>
              <p>{i.title}</p>
              <p className="text-sm text-neutral-400">{showGroup ? `${i.group_name}, ` : ''}{fmt(i.start_at, { weekday: 'long' })} {fmt(i.start_at, { hour: '2-digit', minute: '2-digit' })}, {place(i)}</p>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

/** Ana sayfadaki sıradaki üç buluşma; liste boşsa hiç görünmez. */
export function NextMeetings({ meetings }: { meetings: Meeting[] }) {
  if (!meetings.length) return null;
  return (
    <ul className="mt-10 grid gap-8 md:grid-cols-3">
      {meetings.slice(0, 3).map(m => (
        <li key={m.group_name + m.start_at} className="border-t-2 border-[#D00000] pt-4">
          <time dateTime={m.start_at} className="block text-4xl font-black tracking-[-0.045em]">{fmt(m.start_at, { day: 'numeric', month: 'long' })}</time>
          <p className="mt-2 font-semibold">{m.group_name}, {m.title.toLocaleLowerCase('tr-TR')}</p>
          <p className="text-[#A1A1AA]">{fmt(m.start_at, { weekday: 'long' })} {fmt(m.start_at, { hour: '2-digit', minute: '2-digit' })}, {place(m)}</p>
        </li>
      ))}
    </ul>
  );
}
