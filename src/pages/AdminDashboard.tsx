import { PageHeader, StatGrid, StatTile } from '../shared/Panel';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useEventStore } from '../stores/eventStore';
import { api } from '../api/api';
import { Card, CardContent, CardHeader, CardTitle } from '../shared/Card';
import { Button } from '../shared/Button';
import { Badge } from '../shared/Badge';
import { BarChart3 } from 'lucide-react';
import { useAdminPipeline } from '../data/adminPipeline';
import { MembershipPathway } from '../components/MembershipPathway';


type CounterKey = 'members' | 'groups';
type CounterRead = { context: string; loading: boolean; count: number | null; error: string | null };

export function AdminDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthStore();
  const { events, fetchEvents, readLoading: eventsLoading, readError: eventsError, loadedFor: eventsLoadedFor } = useEventStore();
  const context = `${user?.id}:${user?.role}`;
  const currentContext = useRef(context);
  currentContext.current = context;
  const [counters, setCounters] = useState<Partial<Record<CounterKey, CounterRead>>>({});
  const [counterRetry, setCounterRetry] = useState(0);

  const pipeline = useAdminPipeline(user?.role === 'ADMIN' ? user.id : undefined);

  useEffect(() => {
    if (user?.role === 'ADMIN') fetchEvents();
  }, [fetchEvents, user?.id, user?.role]);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    let active = true;
    const sources: [CounterKey, () => Promise<unknown>][] = [
      ['members', () => api.getMembers()],
      ['groups', () => api.getGroups()],
    ];
    setCounters(Object.fromEntries(sources.map(([key]) => [key, { context, loading: true, count: null, error: null }])));
    for (const [key, read] of sources) {
      void (async () => {
        try {
          const rows = await read();
          if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row) || typeof row.id !== 'string' || !row.id.trim())) {
            throw new Error('Geçersiz liste yanıtı');
          }
          if (active && currentContext.current === context) {
            setCounters(previous => ({ ...previous, [key]: { context, loading: false, count: rows.length, error: null } }));
          }
        } catch {
          if (active && currentContext.current === context) {
            setCounters(previous => ({ ...previous, [key]: { context, loading: false, count: null, error: 'Sayaç verisi alınamadı.' } }));
          }
        }
      })();
    }
    return () => { active = false; };
  }, [context, user?.role, counterRetry]);

  const counterValue = (key: CounterKey) => {
    const read = counters[key];
    if (!read || read.context !== context || read.loading) return 'Yükleniyor...';
    return read.error ? 'Veri yok' : read.count;
  };
  const counterError = (key: CounterKey) => {
    const read = counters[key];
    if (!read || read.context !== context || !read.error) return null;
    return <div role="alert"><p>{read.error}</p><Button onClick={() => {
      if (currentContext.current === context && user?.role === 'ADMIN') setCounterRetry(previous => previous + 1);
    }}>Tekrar dene</Button></div>;
  };

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card>
            <CardHeader>
              <CardTitle>Erişim Kısıtlı</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-gray-600">Bu alan yalnızca Admin rolü için.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (new URLSearchParams(location.search).has('introRequest') || location.hash === '#tanisma-istekleri') {
    return <Navigate to={'/admin/membership-journey' + location.search + location.hash} replace />;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <PageHeader eyebrow="Yönetim / Genel bakış" title="Admin paneli" actions={
          <Button variant="brand" onClick={() => navigate('/reports')}>
            <BarChart3 className="h-4 w-4 mr-2" />
            Raporlar
          </Button>
        } />

        <div className="e4n-ink rounded-[20px] p-5 sm:p-7">
          <MembershipPathway {...pipeline} />
        </div>

        <StatGrid className="mt-4">
          <StatTile hero to="/admin/inbox" label="Senden cevap bekliyor" hint="Bekleyen İşler"
            value={pipeline.loading ? 'Yükleniyor...' : `${pipeline.jobs.filter(job => job.mine).length}${pipeline.more ? '+' : ''}`} />
          <StatTile to="/admin/members" label="Toplam üye" value={counterValue('members')}>{counterError('members')}</StatTile>
          <StatTile to="/admin/groups" label="Grup" value={counterValue('groups')} hint="Her grup 35 koltuk">{counterError('groups')}</StatTile>
          <StatTile symbol="08-opportunity" label="Etkinlik" value={eventsError ? 'Veri yok' : eventsLoading || eventsLoadedFor !== `${user?.id}:${user?.role}` ? 'Yükleniyor...' : events.length}>
            {eventsError && <div role="alert"><p>{eventsError}</p><Button variant="quiet" onClick={() => fetchEvents()}>Tekrar dene</Button></div>}
          </StatTile>
        </StatGrid>
      </div>
    </div>
  );
}
