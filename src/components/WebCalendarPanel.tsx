import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { webCalendarApi, WebCalendarItem } from '../api/webCalendar';
import { calendarDay, calendarRange } from '../utils/calendarDates';
import { Calendar } from '../shared/Calendar';
import { Button } from '../shared/Button';

export function WebCalendarPanel({ refreshVersion = 0, meetingTarget }: {
  refreshVersion?: number; meetingTarget?: { id: string; date: Date } | null;
}) {
  const { user, token } = useAuthStore();
  const [month, setMonth] = useState(() => {
    const day = meetingTarget?.date ?? new Date();
    return new Date(day.getFullYear(), day.getMonth(), 1);
  });
  const [selected, setSelected] = useState(() => calendarDay(meetingTarget?.date ?? new Date()));
  const [targetId, setTargetId] = useState(meetingTarget?.id);
  const targetRow = useRef<HTMLLIElement>(null);
  const focused = useRef(false);
  const [items, setItems] = useState<WebCalendarItem[]>([]);
  const [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null), [retry, setRetry] = useState(0);
  const { from, to } = calendarRange(month);
  const ownerId = user?.id;
  const context = `${ownerId}:${user?.role}:${token}:${from}:${to}:${refreshVersion}:${retry}`;
  const current = useRef(context); current.current = context;
  useEffect(() => {
    let active = true;
    const valid = () => active && current.current === context;
    setLoading(true); setError(null); setLoadedFor(null); setItems([]);
    if (!ownerId) { setLoading(false); return; }
    webCalendarApi.read(ownerId, from, to).then(rows => {
      if (valid()) { setItems(rows); setLoadedFor(context); }
    }).catch(() => { if (valid()) setError('Aktivite takvimi yüklenemedi.'); })
      .finally(() => { if (valid()) setLoading(false); });
    return () => { active = false; };
  }, [context, ownerId, from, to]);
  const ready = loadedFor === context && !error && !loading;
  const visible = ready ? items : [];
  const dayItems = visible.filter(item => calendarDay(new Date(item.start_at)) === selected);
  const hasTargetItem = dayItems.some(item => item.type === 'one_to_one' && item.id === targetId);
  useEffect(() => {
    if (!hasTargetItem || focused.current) return;
    targetRow.current?.focus({ preventScroll: true });
    targetRow.current?.scrollIntoView({ block: 'center' });
    focused.current = true;
  }, [hasTargetItem]);

  const dayChanged = (value: string) => {
    setSelected(value);
    setTargetId(undefined);
  };
  const monthChanged = (value: Date) => { setMonth(value); dayChanged(calendarDay(value)); };
  if (!user?.id) return <p>Takviminizi görmek için giriş yapın.</p>;
  return <section aria-label="Aktivite takvimi">
    <Calendar month={month} selectedDate={selected} onMonthChange={monthChanged} onSelectDate={dayChanged}
      events={visible.map(item => ({ date: calendarDay(new Date(item.start_at)), type: item.type, title: item.title }))} />
    <div className="mt-4 flex items-center justify-between"><h3 className="font-semibold">{selected.split('-').reverse().join('.')} — Günün programı</h3>
      <Button variant="outline" disabled={loading} onClick={() => setRetry(value => value + 1)}>Takvimi yenile</Button></div>
    {ready && targetId && !hasTargetItem && <p role="status" className="mt-3 text-gray-600">Bağlantıdaki birebir bu günün programında bulunamadı.</p>}
    {loading || (!error && !ready) ? <p role="status" className="mt-3">Takvim yükleniyor...</p> : error ? <div role="alert" className="mt-3"><p>{error}</p><Button onClick={() => setRetry(value => value + 1)}>Takvimi tekrar yükle</Button></div>
      : dayItems.length === 0 ? <p className="mt-3 text-gray-600">Bu gün için kayıt bulunmuyor.</p>
      : <ul className="mt-3 space-y-2">{dayItems.map(item => {
        const targeted = item.type === 'one_to_one' && item.id === targetId;
        return <li key={`${item.type}:${item.id}`} ref={targeted ? targetRow : undefined} tabIndex={targeted ? -1 : undefined}
          className={'rounded border p-3' + (targeted ? ' border-indigo-500 bg-indigo-50' : '')}>
          <time className="text-sm text-gray-600 mr-2" dateTime={item.start_at}>
            {new Date(item.start_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </time>
          {item.type === 'meeting' ? <Link className="text-indigo-700 underline" to={`/event/${item.id}`}>{item.title}</Link> : <span>{item.title}</span>}
          {item.location && <p className="text-sm text-gray-600">{item.location}</p>}
        </li>;
      })}</ul>}
  </section>;
}
