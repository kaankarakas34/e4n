import { useMemo, useState } from 'react';
import type { CrmLead } from '../../api/intro';
import { Button } from '../../shared/Button';
import { cityOf, dateTime, seatText, whatsappLabels } from './crmShared';
import { plannedMeetings, todayGroups, todayKind, type TodayKind } from './today';

const meetingTime = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const canHandle: TodayKind[] = ['reply', 'failed', 'noShow', 'silent'];

export function TodayList({ leads, busy, onOpen, onHandled }: { leads: CrmLead[]; busy: boolean; onOpen: (id: string) => void; onHandled: (lead: CrmLead) => void }) {
  const [all, setAll] = useState<string[]>([]);
  const groups = useMemo(() => {
    const kinds = leads.map(lead => ({ lead, kind: todayKind(lead) }));
    return todayGroups.map(group => ({ ...group, items: kinds.filter(item => item.kind === group.id).map(item => item.lead) })).filter(group => group.items.length);
  }, [leads]);

  const reason = (kind: TodayKind, lead: CrmLead) => kind === 'reply' ? '“' + lead.last_reply + '” · ' + dateTime.format(new Date(lead.last_reply_at!))
    : kind === 'result' || kind === 'noShow' ? 'Görüşme saati ' + dateTime.format(new Date(lead.booking_at!))
    : kind === 'failed' ? 'WhatsApp: ' + whatsappLabels[lead.whatsapp_state!]
    : kind === 'silent' ? 'Mesaj ' + dateTime.format(new Date(lead.whatsapp_attempted_at!))
    : 'Yazılan şehir: ' + (cityOf(lead) || 'boş');

  const planned = plannedMeetings(leads);
  return <div className="space-y-5">
    <section className="rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="font-bold">Planlanan görüşmeler <span className="tabular-nums text-slate-600">{planned.length}</span></h2>
        <p className="text-sm text-slate-600">{planned.length ? 'Saati gelince Meet’e buradan geçin.' : 'Planlanmış görüşme yok. Aday saat seçince burada görünür.'}</p>
      </header>
      {planned.length > 0 && <ul className="divide-y divide-slate-100">{planned.map(lead => <li key={lead.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-64">
          <p className="font-semibold tabular-nums">{meetingTime.format(new Date(lead.booking_at!))}</p>
          <button type="button" className="text-left font-semibold underline" onClick={() => onOpen(lead.id)}>{lead.name}</button>
          <p className="text-slate-600">{[lead.phone, lead.profession, cityOf(lead)].filter(Boolean).join(' · ')}</p>
        </div>
        {lead.booking_meet_url ? <a className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 font-medium text-white" href={lead.booking_meet_url} target="_blank" rel="noreferrer">Meet’i aç</a>
          : <span className="text-slate-600">Meet linki hazırlanıyor</span>}
      </li>)}</ul>}
    </section>
    {!groups.length && <p className="rounded-lg border border-slate-200 bg-white p-6">Bugün bekleyen iş yok.</p>}
    {groups.map(group => {
    const shown = all.includes(group.id) ? group.items : group.items.slice(0, 8);
    return <section key={group.id} className="rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="font-bold">{group.title} <span className="tabular-nums text-slate-600">{group.items.length}</span></h2>
        <p className="text-sm text-slate-600">{group.hint}</p>
      </header>
      <ul className="divide-y divide-slate-100">{shown.map(lead => <li key={lead.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-64">
          <button type="button" className="text-left font-semibold underline" onClick={() => onOpen(lead.id)}>{lead.name}</button>
          <p className="line-clamp-2 break-words">{reason(group.id, lead)}</p>
          <p className="text-slate-600">{[lead.profession, cityOf(lead), seatText(lead), lead.owner_name && 'Sorumlu: ' + lead.owner_name].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {lead.phone && ['failed', 'silent', 'noShow'].includes(group.id) && <a className="inline-flex h-9 items-center rounded-md border border-slate-300 px-3 font-medium" href={'tel:' + lead.phone.replace(/[^+\d]/g, '')}>Ara</a>}
          <Button size="sm" onClick={() => onOpen(lead.id)}>{group.id === 'reply' ? 'Cevapla' : group.id === 'result' ? 'Sonucu gir' : 'Aç'}</Button>
          {canHandle.includes(group.id) && <Button size="sm" variant="outline" disabled={busy} onClick={() => onHandled(lead)}>İlgilendim</Button>}
        </div>
      </li>)}</ul>
      {group.items.length > shown.length && <button type="button" className="min-h-11 w-full border-t border-slate-100 text-sm font-medium underline" onClick={() => setAll([...all, group.id])}>{group.items.length - shown.length} aday daha</button>}
    </section>;
  })}</div>;
}
