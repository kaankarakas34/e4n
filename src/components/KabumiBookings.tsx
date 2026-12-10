import { useCallback, useEffect, useState } from 'react';
import { api, type KabumiBooking } from '../api/api';
import { Button } from '../shared/Button';

const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

export function KabumiBookings() {
  const [bookings, setBookings] = useState<KabumiBooking[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(false);
    try {
      const result = await api.getKabumiBookings(cursor);
      if (!result.enabled) {
        setBookings(null);
        setNext(null);
        return;
      }
      setBookings(previous => cursor && previous ? [...previous, ...result.bookings] : result.bookings);
      setNext(result.next);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!bookings && !error) return null;
  return <details className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer font-semibold text-slate-900">Kabumi randevuları</summary>
    <div className="mt-4 space-y-3" aria-busy={loading}>
      <Button variant="outline" size="sm" disabled={loading} onClick={() => load()}>Randevuları yenile</Button>
      {error && <p role="alert">Randevular yüklenemedi.</p>}
      {bookings?.length === 0 && <p>Henüz Kabumi randevusu yok.</p>}
      {bookings && bookings.length > 0 && <ul className="divide-y divide-slate-200">
        {bookings.map(booking => <li key={booking.id} className="space-y-1 py-3 text-sm text-slate-700">
          <p className="font-medium">{booking.meetingType} · {booking.status === 'cancelled' ? 'İptal edildi' : 'Onaylandı'}</p>
          <p className="break-words">{booking.guestName} · {booking.guestEmail}{booking.guestPhone && ' · ' + booking.guestPhone}</p>
          <p><time dateTime={booking.startsAt}>{dateLabel.format(new Date(booking.startsAt))}</time>
            {' – '}<time dateTime={booking.endsAt}>{dateLabel.format(new Date(booking.endsAt))}</time></p>
          {booking.hosts.length > 0 && <p>Görüşmeyi yapacak kişiler {booking.hosts.map(host => host.name || host.email).join(', ')}</p>}
          {booking.guestNote && <p className="whitespace-pre-wrap break-words">{booking.guestNote}</p>}
          {booking.meetUrl && <a className="font-medium text-indigo-700 underline" href={booking.meetUrl} target="_blank" rel="noreferrer">
            Google Meet görüşmesini aç
          </a>}
        </li>)}
      </ul>}
      {next && <Button variant="outline" size="sm" disabled={loading} onClick={() => load(next)}>Daha fazla randevu göster</Button>}
    </div>
  </details>;
}
