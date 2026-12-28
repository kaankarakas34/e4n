import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/api';
import { crmApi, readError, type CrmData, type CrmLead } from '../api/intro';
import { AdReport } from '../components/crm/AdReport';
import { CrmImport } from '../components/crm/CrmImport';
import { IntroCalendarAdmin } from '../components/crm/IntroCalendarAdmin';
import { LeadDrawer } from '../components/crm/LeadDrawer';
import { TodayList } from '../components/crm/TodayList';
import { WelcomeSend } from '../components/crm/WelcomeSend';
import { todayKind } from '../components/crm/today';
import { baseStages, cityOf, closedStages, dateTime, field, seatText, search, sourceLabel, whatsappLabels, whatsappTone, type Stage } from '../components/crm/crmShared';
import { Button } from '../shared/Button';

type View = 'today' | 'report' | 'leads' | 'calendar' | 'import';
type Scope = 'open' | 'check' | 'out' | 'closed' | 'old';
const pageSize = 50;
const refreshFailed = 'Adaylar güncellenemedi. Bağlantınızı kontrol edip yenileyin.';
const isClosed = (lead: CrmLead) => lead.status in closedStages;
const inScope: Record<Scope, (lead: CrmLead) => boolean> = {
  open: lead => !lead.legacy && !isClosed(lead) && lead.area === 'IN',
  check: lead => !lead.legacy && !isClosed(lead) && lead.area === 'CHECK',
  out: lead => !lead.legacy && !isClosed(lead) && lead.area === 'OUT',
  closed: lead => !lead.legacy && isClosed(lead),
  old: lead => lead.legacy,
};
const scopeLabels: Record<Scope, string> = { open: 'Adaylar', check: 'Şehri kontrol et', out: 'Hizmet alanı dışı', closed: 'Reddedilenler', old: 'Eski lead (Old lead)' };

export function AdminCRM() {
  const navigate = useNavigate();
  const [data, setData] = useState<CrmData | null>(null);
  const [custom, setCustom] = useState<Stage[]>([]);
  const [view, setView] = useState<View>('today');
  const [layout, setLayout] = useState<'board' | 'list'>('board');
  const [scope, setScope] = useState<Scope>('open');
  const [source, setSource] = useState('');
  const [owner, setOwner] = useState('');
  const [term, setTerm] = useState('');
  const [openId, setOpenId] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await crmApi.leads()); setMessage(old => old === refreshFailed ? '' : old); } catch { setMessage(refreshFailed); } finally { setLoading(false); }
  }, []);
  // Yeni başvuru ve cevaplar sayfa yenilenmeden görünür.
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => {
    void load();
    // Daha önce eklenen özel kolonlar korunur; adayları kaybolmaz.
    api.getSystemSettings().then(settings => {
      const saved: unknown = JSON.parse(settings?.crm_columns || '[]');
      if (Array.isArray(saved)) setCustom(saved.filter(item => item?.id && !baseStages.some(stage => stage.id === item.id)).map(({ id, title }) => ({ id, title })));
    }).catch(() => undefined);
  }, [load]);

  const leads = useMemo(() => data?.leads ?? [], [data]);
  const stages = useMemo(() => {
    const all = [...baseStages.slice(0, -1), ...custom, baseStages[baseStages.length - 1]];
    const unknown = [...new Set(leads.map(lead => lead.status))].filter(id => id && !(id in closedStages) && !all.some(stage => stage.id === id));
    return [...all, ...unknown.map(id => ({ id, title: 'Diğer (' + id + ')' }))];
  }, [custom, leads]);
  const sources = useMemo(() => [...new Set(leads.map(lead => sourceLabel(lead.source)))].sort((a, b) => a.localeCompare(b, 'tr')), [leads]);
  const owned = useMemo(() => leads.filter(lead => !owner || (owner === 'none' ? !lead.owner_id : lead.owner_id === owner)), [leads, owner]);
  const current = useMemo(() => owned.filter(lead => !lead.legacy), [owned]);
  const waiting = useMemo(() => current.filter(lead => todayKind(lead)).length, [current]);
  const shown = useMemo(() => {
    const wanted = search(term).trim();
    const digits = wanted.replace(/\D/g, '');
    return owned.filter(lead => inScope[scope](lead) && (!source || sourceLabel(lead.source) === source) && (!wanted
      || [lead.name, lead.email, lead.profession, lead.company, cityOf(lead)].some(value => search(value).includes(wanted))
      || (digits.length > 3 && String(lead.phone ?? '').replace(/\D/g, '').includes(digits))));
  }, [owned, scope, source, term]);
  const open = leads.find(lead => lead.id === openId);
  const closeDrawer = useCallback(() => setOpenId(''), []);
  const stageTitle = (id: string) => stages.find(stage => stage.id === id)?.title ?? closedStages[id] ?? id;

  async function move(event: DragEvent, status: string) {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (!leads.some(lead => lead.id === id && lead.status !== status)) return;
    setData(old => old && { ...old, leads: old.leads.map(lead => lead.id === id ? { ...lead, status } : lead) });
    try { await crmApi.status(id, status); } catch (error) { setMessage(readError(error)); await load(); }
  }

  const summary = (lead: CrmLead) => <>
    {lead.needs_reply && <p className="line-clamp-2 break-words font-semibold text-amber-800">Yazdı: {lead.last_reply}</p>}
    {lead.booking_at && lead.booking_state === 'confirmed' && <p className="font-medium text-slate-900">Görüşme {dateTime.format(new Date(lead.booking_at))}</p>}
    {lead.whatsapp_state && <p className={whatsappTone(lead.whatsapp_state)}>WhatsApp: {whatsappLabels[lead.whatsapp_state]}</p>}
    {seatText(lead) && <p className={lead.seats?.open ? '' : 'text-red-700'}>{seatText(lead)}</p>}
    {lead.owner_name && <p>Sorumlu: {lead.owner_name}</p>}
  </>;
  const tab = (active: boolean) => 'min-h-10 rounded-md px-4 text-sm font-semibold ' + (active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-200');
  const board = layout === 'board' && scope === 'open';

  return <div className="min-h-screen bg-slate-50 pb-12 pt-24 text-slate-900">
    <div className="mx-auto max-w-[96rem] px-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">CRM</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate('/admin/membership-journey')}>Üyelik Süreci</Button>
          <Button variant="outline" size="icon" aria-label="Yenile" disabled={loading} onClick={load}><RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} /></Button>
        </div>
      </header>

      <nav className="mt-5 flex flex-wrap gap-1" aria-label="CRM bölümleri">
        {([['today', 'Bugün' + (waiting ? ' (' + waiting + ')' : '')], ['leads', 'Adaylar'], ['calendar', 'Görüşme takvimi'], ['report', 'Rapor'], ['import', 'Excel’den ekle']] as [View, string][]).map(([id, label]) =>
          <button key={id} type="button" aria-current={view === id ? 'page' : undefined} className={tab(view === id)} onClick={() => setView(id)}>{label}</button>)}
      </nav>

      {data && (!data.meta || !data.kapso) && <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
        {[!data.meta && 'Meta', !data.kapso && 'Kapso'].filter(Boolean).join(' ve ')} bağlantısı henüz tanımlı değil. {!data.meta ? 'Reklam başvuruları kendiliğinden gelmez.' : 'Otomatik mesaj gönderilmez.'}</p>}
      {data?.kapso && !data.reminders && <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">Hatırlatma mesajlarının şablonları henüz tanımlı değil. Hatırlatmalar gönderilmez.</p>}
      {data && data.missingMeta.count > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-300 bg-red-50 p-3 text-sm">
        <p><strong>{data.missingMeta.count} Meta başvurusu alınamadı.</strong> {data.missingMeta.error}</p>
        <Button size="sm" disabled={loading} onClick={async () => {
          setLoading(true);
          try { const { saved, failed } = await crmApi.retryMeta(); setMessage(saved + ' başvuru alındı.' + (failed ? ' ' + failed + ' başvuru yine alınamadı.' : '')); }
          catch (error) { setMessage(readError(error)); }
          await load();
        }}>Yeniden dene</Button></div>}
      {message && <p role="status" className="mt-4 rounded-md bg-slate-200 p-3 text-sm font-medium">{message}</p>}

      {data && <WelcomeSend data={data} onDone={load} />}

      <div className="mt-6">
        {data && ['today', 'leads'].includes(view) && <label className="mb-4 flex w-fit items-center gap-2 text-sm font-medium">Sorumlu
          <select className={field} value={owner} onChange={event => { setOwner(event.target.value); setLimit(pageSize); }}>
            <option value="">Herkes</option><option value={data.me}>Benim adaylarım</option><option value="none">Sorumlusu olmayanlar</option>
            {data.owners.filter(item => item.id !== data.me).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {view === 'today' && (data ? <TodayList leads={current} busy={loading} onOpen={setOpenId} onHandled={async lead => {
          setLoading(true);
          try { await crmApi.handled(lead.id); setMessage(''); } catch (error) { setMessage(readError(error)); }
          await load();
        }} /> : <p className="text-sm">{loading ? 'Adaylar yükleniyor…' : 'Adaylar yüklenemedi.'}</p>)}
        {view === 'report' && <AdReport leads={leads.filter(lead => !lead.legacy)} />}
        {view === 'calendar' && <IntroCalendarAdmin onOpenLead={setOpenId} onChanged={load} />}
        {view === 'import' && <CrmImport leads={data?.leads ?? null} onDone={load} />}
        {view === 'leads' && <>
          <div className="flex flex-wrap items-center gap-2">
            {(Object.keys(scopeLabels) as Scope[]).map(id => <button key={id} type="button" aria-pressed={scope === id} onClick={() => { setScope(id); setLimit(pageSize); }}
              className={'min-h-9 rounded-full border px-3 text-sm font-medium ' + (scope === id ? 'border-slate-900 bg-white' : 'border-transparent text-slate-600 hover:bg-slate-200')}>
              {scopeLabels[id]} <span className="tabular-nums">{owned.filter(inScope[id]).length}</span></button>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <input type="search" aria-label="Aday ara" placeholder="Ad, telefon, meslek veya şehir" className={field + ' min-w-0 flex-1 basis-60'} value={term} onChange={event => { setTerm(event.target.value); setLimit(pageSize); }} />
            <select aria-label="Kaynak" className={field} value={source} onChange={event => { setSource(event.target.value); setLimit(pageSize); }}>
              <option value="">Tüm kaynaklar</option>{sources.map(item => <option key={item}>{item}</option>)}</select>
            {scope === 'open' && <Button variant="outline" onClick={() => setLayout(layout === 'board' ? 'list' : 'board')}>{layout === 'board' ? 'Liste görünümü' : 'Pano görünümü'}</Button>}
          </div>

          {!data ? <p className="mt-6 text-sm">{loading ? 'Adaylar yükleniyor…' : 'Adaylar yüklenemedi.'}</p>
          : board ? <div className="mt-5 flex items-start gap-3 overflow-x-auto pb-4">
            {stages.map(stage => {
              const items = shown.filter(lead => lead.status === stage.id);
              return <section key={stage.id} aria-label={stage.title} onDragOver={event => event.preventDefault()} onDrop={event => move(event, stage.id)} className="w-72 shrink-0 rounded-lg border border-slate-200 bg-slate-100 p-2 xl:min-w-0 xl:flex-1 xl:basis-60">
                <h2 className="flex justify-between px-2 py-1.5 text-sm font-bold"><span>{stage.title}</span><span className="tabular-nums text-slate-600">{items.length}</span></h2>
                <ul className="space-y-2">{items.slice(0, limit).map(lead => <li key={lead.id}>
                  <button type="button" draggable onDragStart={event => event.dataTransfer.setData('text/plain', lead.id)} onClick={() => setOpenId(lead.id)}
                    className="w-full space-y-1 rounded-md border border-slate-200 bg-white p-3 text-left text-xs text-slate-600 hover:border-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900">
                    <p className="break-words text-sm font-semibold text-slate-900">{lead.name}</p>
                    <p className="break-words">{[lead.profession, cityOf(lead)].filter(Boolean).join(' · ')}</p>
                    {summary(lead)}
                    <p>{sourceLabel(lead.source)} · {dateTime.format(new Date(lead.created_at))}</p>
                  </button></li>)}</ul>
                {items.length > limit && <button type="button" className="mt-2 min-h-9 w-full text-sm font-medium underline" onClick={() => setLimit(limit + pageSize)}>{items.length - limit} aday daha</button>}
              </section>;
            })}
          </div> : <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[50rem] text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-600"><tr>{['Aday', 'Telefon', 'Şehir', 'Aşama', 'Mesaj ve görüşme', 'Kaynak', 'Başvuru'].map(title => <th key={title} className="px-4 py-3 font-semibold">{title}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{shown.slice(0, limit).map(lead => <tr key={lead.id} className="align-top hover:bg-slate-50">
                <td className="px-4 py-3"><button type="button" className="text-left font-semibold underline" onClick={() => setOpenId(lead.id)}>{lead.name}</button><p className="text-slate-600">{lead.profession}</p></td>
                <td className="whitespace-nowrap px-4 py-3">{lead.phone}</td><td className="px-4 py-3">{cityOf(lead) || '–'}</td><td className="px-4 py-3">{stageTitle(lead.status)}</td>
                <td className="px-4 py-3">{summary(lead)}</td><td className="px-4 py-3">{sourceLabel(lead.source)}</td><td className="whitespace-nowrap px-4 py-3">{dateTime.format(new Date(lead.created_at))}</td></tr>)}</tbody>
            </table>
            {!shown.length && <p className="p-4 text-sm text-slate-600">Bu görünümde aday yok.</p>}
            {shown.length > limit && <button type="button" className="min-h-11 w-full text-sm font-medium underline" onClick={() => setLimit(limit + pageSize)}>{shown.length - limit} aday daha göster</button>}
          </div>}
        </>}
      </div>
    </div>
    {open && <LeadDrawer key={open.id} lead={open} stages={stages} owners={data?.owners ?? []} professions={data?.professions ?? []} onClose={closeDrawer} onChanged={load} />}
  </div>;
}
