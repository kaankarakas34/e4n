import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/api';
import { Button } from '../shared/Button';
import { DirectMemberForm } from './DirectMemberForm';

type Candidate = Awaited<ReturnType<typeof api.getWaitingIntroCandidates>>['candidates'][number];
const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' });

// Üye olmuş ama henüz tanışma saati seçmemiş adaylar. Admin isterse onların isteğini kendisi açar.
export function WaitingIntroCandidates({ onOpened }: { onOpened?: () => void }) {
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setItems((await api.getWaitingIntroCandidates()).candidates);
    } catch {
      setItems(null);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!items?.length) return null;

  const open = async (id: string) => {
    setBusy(id);
    setError('');
    try {
      await api.openIntroRequestFor(id);
      await load();
      onOpened?.();
    } catch {
      setError('İstek açılamadı. Tekrar deneyin.');
    } finally {
      setBusy('');
    }
  };

  return <section aria-labelledby="bekleyen-adaylar" className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
    <h2 id="bekleyen-adaylar" className="text-xl font-bold">Tanışma saati seçmeyen adaylar</h2>
    <p className="mt-1 text-sm text-slate-700">Üye oldular ama henüz tanışma saati seçmediler. İstersen isteği senin yerine açabilirsin.</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    <ul className="divide-y divide-slate-200">
      {items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="break-words font-semibold">{item.name}</p>
          <p className="break-all text-sm text-slate-700">{item.email}</p>
          <p className="text-sm font-medium text-slate-800">Tanışma saati seçilmedi · üye olma:{' '}
            <time dateTime={item.createdAt}>{dateLabel.format(new Date(item.createdAt))}</time></p>
        </div>
        <Button variant="outline" disabled={busy === item.id} onClick={() => open(item.id)}>Tanışma isteğini aç</Button>
        <DirectMemberForm userId={item.id} name={item.name} onDone={() => { load(); onOpened?.(); }} />
      </li>)}
    </ul>
  </section>;
}
