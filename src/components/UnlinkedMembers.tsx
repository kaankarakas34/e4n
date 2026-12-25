import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/api';
import { DirectMemberForm } from './DirectMemberForm';

type Member = Awaited<ReturnType<typeof api.getUnlinkedMembers>>['members'][number];

// Grupta aktif olduğu hâlde üyelik kaydı açılmamış kişiler. Kayıt açılana kadar aday ekranını görürler.
export function UnlinkedMembers() {
  const [items, setItems] = useState<Member[]>([]);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems((await api.getUnlinkedMembers()).members);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (failed) return <p role="alert" className="mb-6 text-sm text-red-800">Üyelik kaydı eksik üyeler yüklenemedi. Sayfayı yenileyin.</p>;
  if (!items.length) return null;

  return <section aria-labelledby="eksik-uyelikler" className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
    <h2 id="eksik-uyelikler" className="text-xl font-bold">Üyelik kaydı eksik grup üyeleri</h2>
    <p className="mt-1 text-sm text-slate-700">Bu kişiler grupta kayıtlı ama siteye girince aday ekranını görüyor. Süreyi seçip üye yaptığınızda üyelikleri ücretsiz olarak bugün başlar.</p>
    <ul className="divide-y divide-slate-200">
      {items.map(item => <li key={item.groupId + item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="break-words font-semibold">{item.name}</p>
          <p className="break-all text-sm text-slate-700">{item.email}</p>
          <p className="text-sm font-medium text-slate-800">{item.groupName}</p>
        </div>
        <div><DirectMemberForm userId={item.id} name={item.name} groupId={item.groupId} onDone={load} /></div>
      </li>)}
    </ul>
  </section>;
}
