import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, type LocalIntroAppointmentStatus, type MembershipIntroQueue } from '../api/api';
import { Button } from '../shared/Button';
import { LocalIntroAppointmentForm } from './LocalIntroAppointmentForm';
import { DirectMemberForm } from './DirectMemberForm';
import { useAuthStore } from '../stores/authStore';

const queuePath = '/admin/membership-journey#tanisma-istekleri';
const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});
const appointmentStatuses: Record<LocalIntroAppointmentStatus, string> = {
  UNPLANNED: 'Planlama bekliyor', HELD: 'Takvim doğrulaması bekliyor', SCHEDULED: 'Randevu planlandı',
};

export function MembershipIntroRequestQueue({ groupId = null, showUnavailable = false }: {
  groupId?: string | null; showUnavailable?: boolean;
}) {
  const { search } = useLocation();
  const ownerId = useAuthStore(state => state.user?.id);
  const requestId = new URLSearchParams(search).get('introRequest');
  return <IntroRequestList key={ownerId + ':' + groupId + ':' + (requestId ?? 'queue')}
    requestId={requestId} ownerId={ownerId} groupId={groupId} showUnavailable={showUnavailable} />;
}

function IntroRequestList({ requestId, ownerId, groupId, showUnavailable }: {
  requestId: string | null; ownerId?: string; groupId: string | null; showUnavailable: boolean;
}) {
  const focused = requestId !== null;
  const location = useLocation();
  const queueUrl = groupId ? '/group-management?tab=membership-intro-requests&group=' + encodeURIComponent(groupId) : queuePath;
  const appointmentFilterId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const addedLink = useRef<HTMLAnchorElement>(null);
  const [firstAddedId, setFirstAddedId] = useState<string | null>(null);
  const [result, setResult] = useState<MembershipIntroQueue | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState<{ after: string | null; appointmentStatus: LocalIntroAppointmentStatus | null }>({
    after: null, appointmentStatus: null,
  });

  useEffect(() => {
    if (!ownerId) return;
    const { after, appointmentStatus } = query;
    let current = true;
    api.getMembershipIntroRequests(after, ownerId, requestId, appointmentStatus, groupId).then(data => {
      if (!current) return;
      setResult(previous => after && previous?.enabled && data.enabled
        ? { ...data, requests: [...previous.requests, ...data.requests] }
        : data);
      if (after && data.enabled) setFirstAddedId(data.requests[0]?.id ?? null);
    }).catch(error => {
      if (!current) return;
      if (requestId !== null || error?.status === 401 || error?.status === 403) setResult(null);
      setFailed(true);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [groupId, ownerId, query, requestId]);

  useEffect(() => { if (firstAddedId) addedLink.current?.focus(); }, [firstAddedId]);

  function load(after: string | null = null, appointmentStatus = query.appointmentStatus) {
    if (loading) return;
    if (appointmentStatus !== query.appointmentStatus) {
      setResult(previous => previous?.enabled ? { ...previous, requests: [], next: null } : previous);
    }
    setLoading(true);
    setFailed(false);
    setFirstAddedId(null);
    setQuery({ after, appointmentStatus });
  }

  const visible = focused || result?.enabled === true || failed;
  useEffect(() => {
    if (visible && location.hash === '#tanisma-istekleri') {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    }
  }, [location.hash, location.key, visible]);

  if (showUnavailable && result?.enabled === false) return <p className="rounded-lg border border-slate-200 bg-white p-5">
    Üyelik Süreci bu ortamda henüz etkin değil.
  </p>;
  if (showUnavailable && !visible && loading) return <p role="status">Tanışma istekleri yükleniyor…</p>;
  if (!visible || result?.enabled === false) return null;
  const requests = result?.enabled ? result.requests : [];
  const appointmentsEnabled = result?.enabled && (result.localAppointmentPilot || result.googleAppointments);
  const showAppointmentFilter = !focused && appointmentsEnabled;

  return <section aria-labelledby="tanisma-istekleri" className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h2 id="tanisma-istekleri" ref={heading} tabIndex={-1} className="scroll-mt-24 text-xl font-bold">
        {focused ? 'Tanışma isteği' : 'Tanışma istekleri'}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        {focused && <Link to={queueUrl} className="text-sm text-indigo-700 underline">Tüm tanışma istekleri</Link>}
        <Button variant="outline" disabled={loading} onClick={() => load()}>{focused ? 'İsteği yenile' : 'İstekleri yenile'}</Button>
      </div>
    </div>
    {showAppointmentFilter && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-medium">
      <label htmlFor={appointmentFilterId}>Randevu durumu</label>
      <select id={appointmentFilterId} className="rounded border bg-white p-2" disabled={loading} value={query.appointmentStatus ?? ''}
        onChange={event => load(null, (event.target.value || null) as LocalIntroAppointmentStatus | null)}>
        <option value="">Tüm durumlar</option>
        {Object.entries(appointmentStatuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
      </select>
    </div>}
    {(focused || showAppointmentFilter) && loading && <p role="status" className="mt-2 text-slate-700">
      {focused ? 'Tanışma isteği yükleniyor.' : 'Tanışma istekleri yükleniyor.'}
    </p>}
    {failed && <p role="alert" className="mt-2 text-red-800">
      {focused ? 'Tanışma isteği yüklenemedi.' : query.after
        ? 'Sonraki istekler yüklenemedi. Tekrar deneyin veya listeyi yenileyin.' : 'Tanışma istekleri yüklenemedi.'}
    </p>}
    {!loading && !failed && result?.enabled && !requests.length && <p className="mt-2 text-slate-700">
      {focused ? 'Bu tanışma isteği artık beklemiyor veya kayıt bulunamadı.'
        : query.appointmentStatus ? 'Bu durumda tanışma isteği yok.' : 'Bekleyen tanışma isteği yok.'}
    </p>}
    {requests.length > 0 && <>
      <p className="mt-2 text-sm text-slate-700">Tanışma tamamlandığında aday için bir grup seçip ilk ziyaret hakkını açın.</p>
      <ul className="divide-y divide-slate-200" aria-busy={loading}>
        {requests.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-x-5 gap-y-1 py-3">
          <div className="min-w-0">
            <p className="break-words font-semibold">{item.name}</p>
            <p className="break-all text-sm text-slate-700">{item.email}</p>
            {item.phone && <a className="text-sm text-indigo-700 underline" href={'tel:' + item.phone.replace(/[^+\d]/g, '')}>
              {item.phone}
            </a>}
            {item.kabumiAppointment ? <p className="text-sm font-medium text-slate-800">
              {item.kabumiAppointment.status === 'cancelled' ? 'Kabumi randevusu iptal edildi' : 'Kabumi randevusu'} ·{' '}
              <time dateTime={item.kabumiAppointment.startsAt}>{dateLabel.format(new Date(item.kabumiAppointment.startsAt))}</time>
            </p> : item.appointmentStatus && <p className="text-sm font-medium text-slate-800">{appointmentStatuses[item.appointmentStatus]}</p>}
          </div>
          <div className="flex flex-col gap-1">
            <time className="text-sm text-slate-700" dateTime={item.requestedAt}>{dateLabel.format(new Date(item.requestedAt))}</time>
            {!groupId && <Link className="font-medium text-indigo-700 underline" to="/admin/groups"
              ref={item.id === firstAddedId ? addedLink : undefined} aria-label={item.name + ' için ziyaret grubu seç'}
              state={{ introVisit: { ownerId, email: item.email } }}>Ziyaret hakkı için grup seç</Link>}
            {item.appointmentStatus && <Link className="font-medium text-indigo-700 underline"
              ref={groupId && item.id === firstAddedId ? addedLink : undefined}
              to={(groupId ? queueUrl + '&' : '?') + 'introRequest=' + encodeURIComponent(item.id) + '#tanisma-istekleri'}>
              {item.appointmentStatus === 'UNPLANNED' ? 'Randevu planla' : 'Randevu kaydını aç'}
            </Link>}
          </div>
          {focused && !groupId && item.userId && <DirectMemberForm userId={item.userId} name={item.name} onDone={() => load()} />}
          {focused && ownerId && !groupId && result?.enabled && result.googleAppointments && !item.localAppointment &&
            <IntroGroupAssignment requestId={item.id} ownerId={ownerId} currentGroupId={item.appointmentGroupId}
              onSaved={() => load()} />}
          {focused && ownerId && result?.enabled && appointmentsEnabled &&
            <LocalIntroAppointmentForm requestId={item.id} ownerId={ownerId} appointment={item.localAppointment}
              google={result.googleAppointments === true}
              groupId={groupId}
              lastCancellation={item.lastCancellation}
              onCancelled={() => load()}
              onSaved={appointment => { setResult(previous => previous?.enabled ? { ...previous,
                requests: previous.requests.map(row => row.id === item.id ? { ...row, localAppointment: appointment } : row),
              } : previous); if (result.googleAppointments) load(); }} />}
        </li>)}
      </ul>
      {result?.enabled && result.next && <Button className="mt-3" variant="outline" disabled={loading}
        onClick={() => load(result.next)}>
        {loading && query.after ? 'İstekler yükleniyor…' : 'Daha fazla istek göster'}
      </Button>}
    </>}
  </section>;
}

function IntroGroupAssignment({ requestId, ownerId, currentGroupId, onSaved }: {
  requestId: string; ownerId: string; currentGroupId?: string | null; onSaved: () => void;
}) {
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function open() {
    setBusy(true);
    setMessage('');
    try {
      const rows: unknown = await api.getGroups();
      if (!Array.isArray(rows)) throw new Error('Grup listesi okunamadı.');
      setGroups(rows.filter(row => row?.status === 'ACTIVE' && typeof row.id === 'string' && typeof row.name === 'string'));
      setGroup(currentGroupId ?? '');
    } catch { setMessage('Gruplar yüklenemedi.'); }
    finally { setBusy(false); }
  }
  async function save() {
    setBusy(true);
    try {
      await api.assignIntroAppointmentGroup(requestId, group, ownerId);
      setMessage('Tanışma isteği grup başkanına yönlendirildi.');
      onSaved();
    } catch { setMessage('Grup ataması kaydedilemedi. İsteği yenileyin.'); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 w-full space-y-2">
    {!groups.length ? <Button variant="outline" disabled={busy} onClick={open}>Tanışmayı grup başkanına yönlendir</Button>
      : <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-sm font-medium">Tanışma grubu
          <select value={group} onChange={event => setGroup(event.target.value)} className="rounded border border-slate-300 bg-white p-2">
            <option value="">Grup seçin</option>
            {groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <Button disabled={!group || group === currentGroupId || busy} onClick={save}>Başkana yönlendir</Button>
      </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
