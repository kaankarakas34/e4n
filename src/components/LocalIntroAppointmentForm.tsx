import { useState, type FormEvent } from 'react';
import { api, type IntroAppointmentCancellation, type IntroEmailDelivery, type LocalIntroAppointment } from '../api/api';
import { Button } from '../shared/Button';

const format = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

const deliveryLabel: Record<IntroEmailDelivery, string> = {
  PENDING: 'Meet bağlantısı bekleniyor.',
  SENDING: 'E-posta gönderimi işleniyor.',
  RETRY: 'E-posta gönderilemedi. Tekrar deneyebilirsiniz.',
  SENT: 'Katılım bağlantısı adaya e-postayla gönderildi.',
  UNKNOWN: 'E-posta sonucu belirsiz. Gönderim kaydını kontrol edin.',
};

export function LocalIntroAppointmentForm({ requestId, ownerId, appointment, lastCancellation, google, groupId, onSaved, onCancelled }: {
  requestId: string;
  ownerId: string;
  appointment?: LocalIntroAppointment | null;
  lastCancellation?: IntroAppointmentCancellation | null;
  google: boolean;
  groupId: string | null;
  onSaved: (appointment: LocalIntroAppointment) => void;
  onCancelled: () => void;
}) {
  const [start, setStart] = useState('');
  const [duration, setDuration] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canRetry = !appointment?.cancellationPending && (appointment?.state === 'HELD'
    || (google && (appointment?.emailDelivery === 'PENDING' || appointment?.emailDelivery === 'RETRY')));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (appointment && !canRetry)) return;
    setError('');
    const from = appointment ? new Date(appointment.startsAt) : new Date(start + ':00+03:00');
    const to = appointment ? new Date(appointment.endsAt) : new Date(+from + duration * 60_000);
    if (!Number.isFinite(+from) || +from <= Date.now()) {
      setError('İstanbul saatine göre gelecekte bir tarih ve saat seçin.');
      return;
    }
    setBusy(true);
    try {
      onSaved(await api.bookIntroAppointment(requestId, from.toISOString(), to.toISOString(), ownerId, google, groupId));
    } catch (cause) {
      const status = (cause as { status?: number } | null)?.status;
      setError(status === 401 || status === 403 ? 'Bu randevuyu planlama yetkiniz yok.'
        : status === 409 ? 'Saat dolu veya adayın başka bir açık randevusu var.'
        : status === 404 ? 'Tanışma isteği artık planlamaya açık değil.'
        : 'Randevu doğrulanamadı. Aynı saatle tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string, retry: boolean) {
    if (busy || (!retry && !window.confirm('Randevuyu iptal etmek istiyor musunuz? Adaya e-posta gönderilecek.'))) return;
    setBusy(true);
    setError('');
    try {
      await api.cancelIntroAppointment(requestId, id, ownerId, groupId);
      setStart('');
      onCancelled();
    } catch {
      setError('İptal doğrulanamadı. Aynı randevunun iptalini yeniden doğrulayın.');
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="mt-3 w-full rounded-md bg-slate-50 p-3">
    <h3 className="font-semibold">{appointment ? 'Tanışma randevusu' : 'Tanışma randevusu planla'}</h3>
    <p className="text-sm text-slate-700">{google
      ? 'Adayla telefonda kararlaştırdığınız saati girin. Meet bağlantısı hazır olduğunda adaya e-postayla gönderilir.'
      : 'Yerel deneme. Google Takvim’e yazılmaz ve davet gönderilmez.'}</p>
    {appointment ? <div className="mt-2 space-y-2">
      <p role="status" className="text-sm text-slate-800">
        {appointment.state === 'SCHEDULED' ? (google ? 'Planlandı' : 'Yerelde planlandı') : 'Takvim doğrulaması bekleniyor'}{' '}
        <time dateTime={appointment.startsAt}>{format.format(new Date(appointment.startsAt))}</time>
        {' – '}<time dateTime={appointment.endsAt}>{format.format(new Date(appointment.endsAt))}</time>
      </p>
      {google && appointment.cancellationPending && <p role="status" className="text-sm">İptal doğrulaması bekleniyor.</p>}
      {google && !appointment.cancellationPending && appointment.emailDelivery &&
        <p role="status" className="text-sm">{deliveryLabel[appointment.emailDelivery]}</p>}
      {google && appointment.hostName && <p className="text-sm">Görüşmeci {appointment.hostName}</p>}
      {google && appointment.creatorName && <p className="text-sm">Kaydı giren {appointment.creatorName}</p>}
      {google && appointment.meetUrl && !appointment.cancellationPending &&
        <a className="block text-sm font-medium text-indigo-700 underline" href={appointment.meetUrl}
          target="_blank" rel="noreferrer">Meet görüşmesini aç</a>}
      {canRetry && Date.parse(appointment.startsAt) > Date.now() &&
        <Button type="submit" disabled={busy}>{busy ? 'Doğrulanıyor…'
          : appointment.emailDelivery === 'RETRY' ? 'E-postayı tekrar gönder' : 'Aynı saati tekrar doğrula'}</Button>}
      {google && appointment.state === 'SCHEDULED' &&
        <Button type="button" variant="outline" disabled={busy || appointment.emailDelivery === 'SENDING'}
          onClick={() => cancel(appointment.id, !!appointment.cancellationPending)}>
          {appointment.cancellationPending ? 'İptali yeniden doğrula' : 'Randevuyu iptal et'}
        </Button>}
    </div> : <div className="mt-3 flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
        Tarih ve saat (İstanbul)
        <input type="datetime-local" required value={start} disabled={busy}
          onChange={event => { setStart(event.target.value); setError(''); }}
          className="max-w-full rounded-md border border-slate-300 bg-white p-2" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Süre
        <select value={duration} disabled={busy} onChange={event => { setDuration(Number(event.target.value)); setError(''); }}
          className="rounded-md border border-slate-300 bg-white p-2">
          {[15, 30, 45, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} dakika</option>)}
        </select>
      </label>
      <Button type="submit" disabled={busy}>{busy ? 'Planlanıyor…'
        : google ? (lastCancellation ? 'Yeni tarihi planla' : 'Randevuyu planla') : 'Yerelde planla'}</Button>
    </div>}
    {google && lastCancellation && <div className="mt-2 space-y-2 text-sm">
      <p><time dateTime={lastCancellation.startsAt}>{format.format(new Date(lastCancellation.startsAt))}</time> randevusu iptal edildi.</p>
      {lastCancellation.emailDelivery === 'SENT' && <p>İptal bilgisi adaya e-postayla gönderildi.</p>}
      {lastCancellation.emailDelivery === 'UNKNOWN' && <p>İptal e-postasının sonucu doğrulanamadı.</p>}
      {['PENDING', 'RETRY'].includes(lastCancellation.emailDelivery) &&
        <Button type="button" variant="outline" disabled={busy} onClick={() => cancel(lastCancellation.id, true)}>İptal e-postasını gönder</Button>}
    </div>}
    {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
  </form>;
}
