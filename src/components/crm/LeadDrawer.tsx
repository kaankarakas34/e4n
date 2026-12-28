import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../api/api';
import { crmApi, readError, type CrmEvent, type CrmLead } from '../../api/intro';
import { Button } from '../../shared/Button';
import { Conversation } from './Conversation';
import { SeatCheck } from './SeatCheck';
import { todayKind } from './today';
import { cityOf, closedStages, dateTime, field, sourceLabel, whatsappLabels, whatsappTone, type Stage } from './crmShared';

const eventLabels: Record<string, string> = {
  META_APPLIED: 'Meta reklamından başvurdu', META_REAPPLIED: 'Meta reklamından yeniden başvurdu', REAPPLIED: 'Yeniden başvurdu (dosyadan eklendi)', ACCOUNT_OPENED: 'E4N hesabından görüşme istedi',
  STAFF_REQUESTED: 'Yetkiliyle görüşmek istedi', WHATSAPP_SENT: 'WhatsApp mesajı gönderildi', WHATSAPP_FAILED: 'WhatsApp mesajı gönderilemedi', WHATSAPP_UNKNOWN: 'WhatsApp gönderiminin sonucu alınamadı',
  PROFESSION: 'Meslek değişti', OWNER: 'Sorumlu değişti', HANDLED: 'İlgilenildi', BOOKED: 'Görüşme saati seçti', BOOKING_CHANGED: 'Görüşme saatini değiştirdi', BOOKING_CANCELLED: 'Görüşme iptal edildi',
  MET: 'Görüşme yapıldı', NO_SHOW: 'Görüşmeye katılmadı', NOTE: 'Not', STATUS: 'Aşama değişti', ACTIVATED: 'Yeni adaylara alındı', AREA_IN: 'Hizmet alanına alındı', AREA_OUT: 'Hizmet alanı dışına alındı',
};
const details: [keyof CrmLead, string][] = [
  ['company', 'Şirket'], ['title', 'Ünvan'], ['web_linkedin', 'Web / LinkedIn'], ['activity_area', 'Faaliyet alanı'], ['duration', 'Faaliyet süresi'],
  ['target_customer', 'Hedef müşteri'], ['why_join', 'Katılma nedeni'], ['value_add', 'Katacağı değer'], ['previous_groups', 'Önceki gruplar'], ['inviter_name', 'Davet eden'],
];
const formLabels: Record<string, string> = { own_business: 'Kendi işinin sahibi', work_status: 'Çalışma durumu', rejection_reason: 'Ret nedeni', meta_ad_name: 'Reklam', meta_campaign_name: 'Kampanya' };
const hidden = new Set(['city', 'created_time', 'meta_form_id', 'meta_ad_id', 'platform', 'payment_status', 'payment_amount', 'rejection_type', 'rejected_at']);

export function LeadDrawer({ lead, stages, owners, professions, onClose, onChanged }: { lead: CrmLead; stages: Stage[]; owners: { id: string; name: string }[]; professions: string[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [events, setEvents] = useState<CrmEvent[] | null>(null);
  const [note, setNote] = useState('');
  const [reject, setReject] = useState(false);
  const [rejectionType, setRejectionType] = useState('not_qualified');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);

  const loadEvents = useCallback(() => crmApi.events(lead.id).then(setEvents).catch(() => setEvents([])), [lead.id]);
  useEffect(() => { void loadEvents(); }, [loadEvents]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  async function act(run: () => Promise<unknown>, done = '') {
    setBusy(true);
    setMessage('');
    try {
      await run();
      setMessage(done);
      setVersion(value => value + 1);
      await Promise.all([onChanged(), loadEvents()]);
    } catch (error) { setMessage(readError(error)); } finally { setBusy(false); }
  }
  const resultPending = todayKind(lead) === 'result' && lead.booking_id;
  const stageTitle = (id: string) => stages.find(stage => stage.id === id)?.title ?? closedStages[id] ?? id;
  const detailText = (event: CrmEvent) => event.kind === 'STATUS' ? event.detail.replace(/^[\w-]+/, stageTitle) : event.detail;
  const extra = Object.entries(lead.form_data ?? {}).filter(([key, value]) => !hidden.has(key) && value !== '' && value != null && typeof value !== 'object');

  return <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
    <aside role="dialog" aria-modal="true" aria-label={lead.name} onClick={event => event.stopPropagation()}
      className="h-full w-full max-w-xl space-y-6 overflow-y-auto bg-white p-5 text-slate-900 shadow-xl sm:p-6">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words text-2xl font-bold">{lead.name}</h2>
          <p className="text-sm text-slate-600">{[lead.profession, cityOf(lead), sourceLabel(lead.source)].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" autoFocus onClick={onClose} aria-label="Kapat" className="rounded p-2 hover:bg-slate-100"><X className="h-5 w-5" /></button>
      </header>

      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {lead.phone && <a className="font-medium underline" href={'tel:' + lead.phone.replace(/[^+\d]/g, '')}>{lead.phone}</a>}
        {lead.email && <a className="break-all font-medium underline" href={'mailto:' + lead.email}>{lead.email}</a>}
      </div>

      {message && <p role="status" className="rounded-md bg-slate-100 p-3 text-sm font-medium">{message}</p>}

      {lead.area !== 'IN' && <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
        <p className="font-semibold">{lead.area === 'OUT' ? 'Hizmet alanı dışında' : 'Şehri kontrol edin'}: {cityOf(lead) || 'şehir yazılmamış'}</p>
        <p className="mt-1">Bu adaya otomatik mesaj gönderilmedi.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => act(() => crmApi.area(lead.id, 'IN'), 'Aday hizmet alanına alındı. Mesajı aşağıdan gönderebilirsiniz.')}>Hizmet alanına al</Button>
          {lead.area === 'CHECK' && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => crmApi.area(lead.id, 'OUT'))}>Hizmet alanı dışı</Button>}
        </div>
      </section>}

      {lead.legacy && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"><p>Bu kayıt Eski lead (Old lead) bölümünde.</p>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => crmApi.activate(lead.id), 'Yeni adaylara alındı.')}>Yeni adaylara al</Button></div>}
      <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold">Aşama
        <select className={field + ' mt-1 w-full'} value={lead.status} disabled={busy} onChange={event => act(() => crmApi.status(lead.id, event.target.value))}>
          {!stages.some(stage => stage.id === lead.status) && <option value={lead.status}>{stageTitle(lead.status)}</option>}
          {stages.map(stage => <option key={stage.id} value={stage.id}>{stage.title}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">Sorumlu
        <select className={field + ' mt-1 w-full'} value={lead.owner_id ?? ''} disabled={busy} onChange={event => act(() => crmApi.owner(lead.id, event.target.value || null))}>
          <option value="">Kimse</option>
          {lead.owner_id && !owners.some(owner => owner.id === lead.owner_id) && <option value={lead.owner_id}>{lead.owner_name}</option>}
          {owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
        </select>
      </label></div>

      <Conversation leadId={lead.id} phone={lead.phone} version={version} onSent={onChanged} />

      <section className="space-y-2 text-sm">
        <h3 className="font-semibold">Görüşme</h3>
        <p className={whatsappTone(lead.whatsapp_state)}>Tanıtım mesajı: {lead.whatsapp_state ? whatsappLabels[lead.whatsapp_state] : 'Gönderilmedi'}</p>
        {lead.booking_at && <p>Görüşme: {dateTime.format(new Date(lead.booking_at))}
          {lead.booking_state === 'confirmed' && lead.booking_meet_url && <> · <a className="font-medium underline" href={lead.booking_meet_url} target="_blank" rel="noreferrer">Meet’i aç</a></>}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant={['SENT', 'DELIVERED', 'READ'].includes(lead.whatsapp_state ?? '') ? 'outline' : undefined} disabled={busy || lead.area !== 'IN'} onClick={() => {
            if (lead.whatsapp_state && !confirm('Bu adaya tanıtım mesajı yeniden gönderilsin mi?')) return;
            void act(async () => {
              const result = await crmApi.whatsapp(lead.id);
              if (result.code !== 'SENT') throw { responseBody: JSON.stringify({ error: result.reason ? 'Mesaj gönderilemedi: ' + result.reason : 'Mesajın gidip gitmediği doğrulanamadı.' }) };
            }, 'Mesaj gönderildi.');
          }}>{lead.whatsapp_state ? 'Mesajı yeniden gönder' : 'Tanıtım mesajını gönder'}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(async () => {
            const { url } = await crmApi.link(lead.id);
            await navigator.clipboard.writeText(url).catch(() => window.prompt('Takvim linki', url));
          }, 'Takvim linki kopyalandı.')}>Takvim linkini kopyala</Button>
          {['reply', 'failed', 'noShow', 'silent'].includes(todayKind(lead) ?? '') && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => crmApi.handled(lead.id), 'Aday Bugün listesinden çıktı.')}>İlgilendim</Button>}
          {resultPending && <><Button size="sm" disabled={busy} onClick={() => act(() => crmApi.result(lead.booking_id!, 'completed'), 'Görüşme yapıldı olarak kaydedildi.')}>Görüşüldü</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => crmApi.result(lead.booking_id!, 'no_show'), 'Katılmadı olarak kaydedildi.')}>Katılmadı</Button></>}
        </div>
      </section>

      <SeatCheck lead={lead} professions={professions} onChanged={async () => { await Promise.all([onChanged(), loadEvents()]); }} />

      {(extra.length > 0 || details.some(([key]) => lead[key])) && <section>
        <h3 className="text-sm font-semibold">Başvuru bilgileri</h3>
        <dl className="mt-2 divide-y divide-slate-100 text-sm">
          {[...details.filter(([key]) => lead[key]).map(([key, label]) => [label, lead[key]] as const), ...extra.map(([key, value]) => [formLabels[key] ?? key.replace(/_/g, ' '), value] as const)]
            .map(([label, value]) => <div key={label} className="grid grid-cols-[9rem_1fr] gap-3 py-2"><dt className="break-words text-slate-600">{label}</dt><dd className="whitespace-pre-wrap break-words">{String(value)}</dd></div>)}
        </dl>
      </section>}

      <section>
        <h3 className="text-sm font-semibold">Geçmiş ve notlar</h3>
        <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); void act(async () => { await crmApi.note(lead.id, note); setNote(''); }); }}>
          <input aria-label="Not" className={field + ' min-w-0 flex-1'} placeholder="Not ekleyin" value={note} onChange={event => setNote(event.target.value)} />
          <Button type="submit" size="sm" className="h-10" disabled={busy || !note.trim()}>Ekle</Button>
        </form>
        <ol className="mt-3 space-y-3 text-sm">
          {events?.map(event => <li key={event.id} className="border-l-2 border-slate-200 pl-3">
            <p className="font-medium">{eventLabels[event.kind] ?? event.kind}</p>
            {event.detail && <p className="whitespace-pre-wrap break-words">{detailText(event)}</p>}
            <p className="text-xs text-slate-500">{dateTime.format(new Date(event.createdAt))}{event.actor && ' · ' + event.actor}</p>
          </li>)}
          <li className="border-l-2 border-slate-200 pl-3"><p className="font-medium">Kayıt açıldı</p><p className="text-xs text-slate-500">{dateTime.format(new Date(lead.created_at))}</p></li>
        </ol>
      </section>

      <footer className="border-t border-slate-200 pt-4">
        {reject ? <form className="space-y-3" onSubmit={event => {
          event.preventDefault();
          const status = rejectionType === 'full_seat' ? 'FULL_SEAT' : 'REJECTED';
          void act(async () => { await crmApi.status(lead.id, status, { reason, ...(status === 'REJECTED' ? { rejectionType } : {}) }); setReject(false); });
        }}>
          <label className="block text-sm font-semibold">Ret türü
            <select className={field + ' mt-1 w-full'} value={rejectionType} onChange={event => setRejectionType(event.target.value)}>
              <option value="not_qualified">Şu an uygun değil</option>
              <option value="full_seat">Meslek koltuğu dolu</option>
              <option value="permanent">Kalıcı ret (yeniden başvuramaz)</option>
            </select>
          </label>
          <textarea aria-label="Ret nedeni" className={field + ' w-full py-2'} rows={3} placeholder="Neden (isteğe bağlı)" value={reason} onChange={event => setReason(event.target.value)} />
          <div className="flex gap-2"><Button type="submit" size="sm" variant="destructive" disabled={busy}>Kaydet</Button>
            <Button size="sm" variant="ghost" onClick={() => setReject(false)}>Vazgeç</Button></div>
        </form> : <div className="flex justify-between gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setReject(true)}>Reddet</Button>
          <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={async () => {
            if (!confirm(lead.name + ' kaydı, görüşmesi ve geçmişiyle birlikte kalıcı olarak silinsin mi?')) return;
            setBusy(true);
            try { await api.deletePublicVisitor(lead.id); onClose(); await onChanged(); }
            catch (error) { setMessage(readError(error)); setBusy(false); }
          }}>Kalıcı sil</Button>
        </div>}
      </footer>
    </aside>
  </div>;
}
