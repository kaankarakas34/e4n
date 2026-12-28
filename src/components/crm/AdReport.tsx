import { useMemo, useState } from 'react';
import type { CrmLead } from '../../api/intro';
import { cityOf, field, sourceLabel } from './crmShared';

type Row = { name: string; leads: number; inArea: number; booked: number; met: number; joined: number };
const text = (lead: CrmLead, key: string) => String(lead.form_data?.[key] ?? '').trim();
const views: Record<string, { label: string; of: (lead: CrmLead) => string }> = {
  ad: { label: 'Reklam', of: lead => text(lead, 'meta_ad_name') || (text(lead, 'meta_ad_id') ? 'Reklam ' + text(lead, 'meta_ad_id') : 'Reklam bilgisi yok') },
  campaign: { label: 'Kampanya', of: lead => text(lead, 'meta_campaign_name') || 'Kampanya bilgisi yok' },
  city: { label: 'Şehir', of: lead => lead.province ?? (cityOf(lead) || 'Şehir yazılmamış') },
  profession: { label: 'Meslek', of: lead => lead.profession?.trim() || 'Meslek yazılmamış' },
  source: { label: 'Kaynak', of: lead => sourceLabel(lead.source) },
};
const periods: [number, string][] = [[7, 'Son 7 gün'], [30, 'Son 30 gün'], [90, 'Son 90 gün'], [0, 'Tüm zamanlar']];

// Dosyadan eklenen adayda kayıt tarihi değil, Meta'daki başvuru tarihi geçerlidir.
const appliedAt = (lead: CrmLead) => (text(lead, 'meta_ad_id') && Date.parse(text(lead, 'created_time'))) || Date.parse(lead.created_at);

function add(row: Row, lead: CrmLead) {
  const joined = lead.status === 'CONVERTED';
  const met = joined || lead.status === 'MET' || lead.booking_state === 'completed';
  row.leads++;
  if (lead.area === 'IN') row.inArea++;
  if (met || lead.booking_state || lead.status === 'BOOKED') row.booked++;
  if (met) row.met++;
  if (joined) row.joined++;
}
const empty = (name: string): Row => ({ name, leads: 0, inArea: 0, booked: 0, met: 0, joined: 0 });

export function AdReport({ leads }: { leads: CrmLead[] }) {
  const [view, setView] = useState('ad');
  const [days, setDays] = useState(30);
  const { rows, total } = useMemo(() => {
    const from = days ? Date.now() - days * 86400000 : 0;
    const map = new Map<string, Row>(), sum = empty('Toplam');
    for (const lead of leads) {
      if (appliedAt(lead) < from || (['ad', 'campaign'].includes(view) && !['meta_ads', 'meta_import'].includes(lead.source ?? '') && !text(lead, 'meta_ad_id'))) continue;
      const name = views[view].of(lead);
      if (!map.has(name)) map.set(name, empty(name));
      add(map.get(name)!, lead);
      add(sum, lead);
    }
    return { rows: [...map.values()].sort((a, b) => b.joined - a.joined || b.met - a.met || b.leads - a.leads), total: sum };
  }, [leads, view, days]);

  const cell = (value: number, of: number) => <td className="px-4 py-3 text-right tabular-nums">{value}{of > 0 && <span className="ml-1.5 text-slate-600">%{Math.round(value / of * 100)}</span>}</td>;
  const line = (row: Row) => <><th scope="row" className="break-words px-4 py-3 text-left font-semibold">{row.name}</th><td className="px-4 py-3 text-right tabular-nums">{row.leads}</td>
    {cell(row.inArea, row.leads)}{cell(row.booked, row.leads)}{cell(row.met, row.leads)}{cell(row.joined, row.leads)}</>;
  return <section className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <select aria-label="Neye göre" className={field} value={view} onChange={event => setView(event.target.value)}>{Object.entries(views).map(([id, item]) => <option key={id} value={id}>{item.label} bazında</option>)}</select>
      <select aria-label="Dönem" className={field} value={days} onChange={event => setDays(Number(event.target.value))}>{periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    </div>
    {!rows.length ? <p className="rounded-lg border border-slate-200 bg-white p-6">Bu dönemde {['ad', 'campaign'].includes(view) ? 'Meta reklamından gelen başvuru' : 'aday'} yok.</p>
    : <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white"><table className="w-full min-w-[46rem] text-sm">
      <thead className="border-b border-slate-200 text-slate-600"><tr><th className="px-4 py-3 text-left font-semibold">{views[view].label}</th>
        {['Başvuru', 'Hizmet alanında', 'Görüşme alan', 'Görüşülen', 'Üye olan'].map(title => <th key={title} className="px-4 py-3 text-right font-semibold">{title}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map(row => <tr key={row.name}>{line(row)}</tr>)}</tbody>
      <tfoot className="border-t-2 border-slate-300"><tr>{line(total)}</tr></tfoot></table></div>}
    <p className="text-sm text-slate-600">Yüzdeler başvuru sayısına göredir. Üye sayısı, adayı “Üye oldu” aşamasına aldığınızda artar. Reklam harcaması bu tabloda yoktur.</p>
  </section>;
}
