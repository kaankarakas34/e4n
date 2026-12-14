import { useState } from 'react';
import { api } from '../api/api';
import { Button } from '../shared/Button';

const plans = [['4_MONTHS', '4 ay'], ['8_MONTHS', '8 ay'], ['12_MONTHS', '12 ay']] as const;

// Admin, adayı tanışma, ziyaret ve ödeme adımlarını atlayarak seçtiği gruba doğrudan üye yapar.
export function DirectMemberForm({ userId, name, onDone, groupId }: { userId: string; name: string; onDone: () => void; groupId?: string }) {
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [group, setGroup] = useState(groupId ?? '');
  const [plan, setPlan] = useState<string>('12_MONTHS');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function open() {
    if (groupId) { setGroups([{ id: groupId, name: '' }]); return; }
    setBusy(true);
    setMessage('');
    try {
      const rows: unknown = await api.getGroups();
      if (!Array.isArray(rows)) throw new Error();
      setGroups(rows.filter(row => row?.status === 'ACTIVE' && typeof row.id === 'string' && typeof row.name === 'string'));
    } catch { setMessage('Gruplar yüklenemedi.'); } finally { setBusy(false); }
  }
  async function save() {
    if (!confirm(name + ' doğrudan üye yapılsın mı? Tanışma, ziyaret ve ödeme adımları atlanır.')) return;
    setBusy(true);
    setMessage('');
    try {
      await api.placeCandidateAsMember(userId, group, plan);
      setMessage('Üye yapıldı.');
      onDone();
    } catch (error: any) {
      setMessage(error?.message || 'Üye yapılamadı. Grupta yer veya meslek çakışması olabilir.');
    } finally { setBusy(false); }
  }
  return <div className="w-full space-y-2">
    {!groups.length ? <Button variant="outline" disabled={busy} onClick={open}>Doğrudan üye yap</Button>
      : <div className="flex flex-wrap items-end gap-2">
        {!groupId && <label className="flex flex-col text-sm font-medium">Grup
          <select value={group} onChange={event => setGroup(event.target.value)} className="rounded border border-slate-300 bg-white p-2">
            <option value="">Grup seçin</option>
            {groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <label className="flex flex-col text-sm font-medium">Üyelik süresi
          <select value={plan} onChange={event => setPlan(event.target.value)} className="rounded border border-slate-300 bg-white p-2">
            {plans.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <Button disabled={!group || busy} onClick={save}>Üye yap</Button>
      </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
