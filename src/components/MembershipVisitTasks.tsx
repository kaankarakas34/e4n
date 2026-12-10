import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/api';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';

type VisitTasks = Awaited<ReturnType<typeof api.getMembershipVisitTasks>>;
const visitDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

export function MembershipVisitTasks() {
  const ownerId = useAuthStore(state => state.user?.id);
  const token = useAuthStore(state => state.token);
  const scope = ownerId && token ? ownerId + ':' + token : '';
  const [snapshot, setSnapshot] = useState<{ scope: string; data?: VisitTasks; failed?: boolean }>();
  const [query, setQuery] = useState<{ scope?: string; after?: string }>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!scope || !ownerId) return;
    let current = true;
    setLoading(true);
    const after = query.scope === scope ? query.after : undefined;
    api.getMembershipVisitTasks(ownerId, after).then(async firstResult => {
      if (!current) return;
      // An empty later page can mean the chair no longer has access. Revalidate before keeping cached rows.
      const restart = Boolean(after && firstResult.enabled && !firstResult.tasks.length);
      if (restart) setSnapshot(undefined);
      const data = restart ? await api.getMembershipVisitTasks(ownerId) : firstResult;
      if (!current) return;
      setSnapshot(previous => {
        const prior = previous?.scope === scope ? previous.data : undefined;
        if (restart || !after || !prior?.enabled || !data.enabled) return { scope, data };
        const seen = new Set(prior.tasks.map(task => task.id));
        return { scope, data: { ...data, tasks: [...prior.tasks, ...data.tasks.filter(task => !seen.has(task.id))] } };
      });
    }).catch((error: unknown) => {
      if (!current) return;
      const status = error instanceof Error && 'status' in error ? error.status : null;
      if (status === 401 || status === 403) {
        setSnapshot(undefined);
        return;
      }
      setSnapshot(previous => ({ scope, data: previous?.scope === scope ? previous.data : undefined, failed: true }));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [ownerId, scope, query]);

  const result = snapshot?.scope === scope ? snapshot : undefined;
  const data = result?.data;
  if (data?.enabled === false || (!data?.tasks.length && !result?.failed)) return null;

  const load = (after?: string) => { setLoading(true); setQuery({ scope, after }); };
  const retry = () => load(result?.failed && query.scope === scope ? query.after : undefined);

  return <section className="space-y-3 rounded-lg border bg-white p-5" aria-label="Ziyaret ve teklif görevlerim">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Ziyaret ve teklif görevlerim</h2>
      <Button size="sm" variant="outline" disabled={loading} onClick={retry}>{result?.failed ? 'Tekrar dene' : 'Görevleri yenile'}</Button>
    </div>
    {loading && <p role="status" className="text-sm text-slate-700">Görevler yükleniyor.</p>}
    {result?.failed && <p role="alert" className="text-sm text-red-800">{data?.tasks.length
      ? 'Görevler güncellenemedi. Son yüklenen liste gösteriliyor.'
      : 'Ziyaret ve teklif görevleri yüklenemedi.'}</p>}
    {!!data?.tasks.length && <ul className="divide-y">
      {data.tasks.map(task => {
        const action = task.offerExpired ? 'Teklif yenilemeyi aç' : task.attendanceVerified ? 'Üyelik kararını aç' : 'Ziyareti doğrula';
        const path = '/group-management?' + new URLSearchParams({
          tab: 'applications', group: task.groupId, section: 'applications', visit: task.id, from: 'visit-tasks',
        });
        return <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="break-words font-medium">{task.name}</p>
            <p className="break-words text-sm text-slate-700">
              {task.groupName} · <time dateTime={task.visitedAt}>{visitDate.format(new Date(task.visitedAt))}</time>
            </p>
          </div>
          <Link className="font-medium text-indigo-700 underline" to={path} aria-label={task.name + ' · ' + action}>{action}</Link>
        </li>;
      })}
    </ul>}
    {data?.hasMore && data.nextCursor && !result?.failed && <Button size="sm" variant="outline" disabled={loading}
      onClick={() => load(data.nextCursor ?? undefined)}>Daha fazla görev göster</Button>}
  </section>;
}
