import { useEffect, useState } from 'react';
import { crmApi, readError, type CrmLead, type SeatGroup } from '../../api/intro';
import { Button } from '../../shared/Button';
import { field } from './crmShared';

const labels: Record<SeatGroup['state'], string> = { OPEN: 'Boş', TAKEN: 'Dolu', HELD: 'Ödemesi süren aday var', FULL: 'Grup dolu' };

export function SeatCheck({ lead, professions, onChanged }: { lead: CrmLead; professions: string[]; onChanged: () => Promise<void> }) {
  const [groups, setGroups] = useState<SeatGroup[] | null | undefined>();
  const [profession, setProfession] = useState(lead.profession ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setProfession(lead.profession ?? '');
    crmApi.seats(lead.id).then(result => { if (current) setGroups(result.groups); }).catch(reason => { if (current) setError(readError(reason)); });
    return () => { current = false; };
  }, [lead.id, lead.profession]);

  return <section className="space-y-2 text-sm">
    <h3 className="font-semibold">Meslek ve koltuk</h3>
    <form className="flex gap-2" onSubmit={async event => {
      event.preventDefault();
      setBusy(true); setError('');
      try { await crmApi.profession(lead.id, profession); await onChanged(); } catch (reason) { setError(readError(reason)); } finally { setBusy(false); }
    }}>
      <input aria-label="Meslek" list="crm-meslekler" className={field + ' min-w-0 flex-1'} value={profession} onChange={event => setProfession(event.target.value)} />
      <datalist id="crm-meslekler">{professions.map(name => <option key={name} value={name} />)}</datalist>
      <Button type="submit" size="sm" variant="outline" className="h-10" disabled={busy || !profession.trim() || profession.trim() === lead.profession}>Kaydet</Button>
    </form>
    {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
    {groups === null && <p className="text-slate-600">Bu meslek listede yok, koltuk bakılamadı. Listeden en yakın mesleği seçip kaydedin.</p>}
    {groups?.length === 0 && <p className="text-slate-600">Aktif grup yok.</p>}
    {groups && groups.length > 0 && <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{groups.map(group => <li key={group.id} className="px-3 py-2">
      <div className="flex justify-between gap-3"><span className="font-medium">{group.name}</span>
        <span className={'font-semibold ' + (group.state === 'OPEN' ? 'text-emerald-700' : 'text-red-700')}>{labels[group.state]}{group.holder && ' · ' + group.holder}</span></div>
      {group.similar.length > 0 && <p className="text-slate-600">Yakın meslek: {group.similar.join(', ')}</p>}
    </li>)}</ul>}
  </section>;
}
