import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type MembershipIntroDetail, type MembershipIntroMeeting, type MembershipIntroSchedule, type MembershipIntroTask,
  type MembershipIntroTaskStatus } from '../api/api';
import { BUSINESS_DNA_QUESTIONS, BUSINESS_MODELS, CUSTOMER_TYPES, GOALS_TAXONOMY, INTERESTS_TAXONOMY,
  SECTORS_TAXONOMY, SERVICES_TAXONOMY, SERVICE_DELIVERY_METHODS } from '../data/businessDnaData';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';
import { membershipIntroRoleLabels } from '../config/membershipIntroRoles';

const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
const taskStatusLabels: Record<MembershipIntroTaskStatus, string> = {
  TO_PLAN: 'Planlama bekliyor',
  SCHEDULED: 'Planlandı',
  TO_RECORD: 'Gerçekleşme kaydı bekliyor',
  COMPLETED: 'Tamamlandı',
};
const answerLabels = new Map([...BUSINESS_MODELS, ...CUSTOMER_TYPES, ...GOALS_TAXONOMY, ...INTERESTS_TAXONOMY,
  ...SECTORS_TAXONOMY, ...SERVICES_TAXONOMY, ...SERVICE_DELIVERY_METHODS].map(term => [term.id, term.label]));
const taskLink = (task: MembershipIntroTask) => '/group-management?' + new URLSearchParams({
  tab: 'intro-tasks', group: task.group_id, task: task.id,
});
const panelLink = (groupId?: string) => '/group-management?' + new URLSearchParams({
  tab: 'intro-tasks', ...(groupId && { group: groupId }),
});
const taskAssignee = (task: MembershipIntroTask) => {
  if (task.assignee_role && task.assignee_name) {
    return task.assignee_name + ' (' + membershipIntroRoleLabels[task.assignee_role] + ')';
  }
  if (task.assignee_role === undefined) return null;
  return task.assignee_id ? 'Atanan sorumluya erişilemiyor' : 'Atama bekleniyor';
};
const taskAssigneeLine = (task: MembershipIntroTask) => {
  const label = taskAssignee(task);
  return label && <p className="mt-1 break-words text-sm text-gray-700">{label}</p>;
};
const errorText = (error: unknown, fallback: string) => {
  if (!(error instanceof Error)) return fallback;
  try {
    const body = JSON.parse(error.message);
    return typeof body?.error === 'string' ? body.error : fallback;
  } catch {
    return fallback;
  }
};

function readAnswer(value: unknown): string {
  if (typeof value === 'string') return answerLabels.get(value) ?? value;
  if (typeof value === 'number') return String(value);
  if (value === true) return 'Evet';
  if (Array.isArray(value)) return value.map(readAnswer).filter(Boolean).join(' · ');
  if (typeof value === 'object' && value !== null) return Object.values(value).map(readAnswer).filter(Boolean).join(' · ');
  return '';
}

type IntroTaskListProps = {
  groupId?: string; selectedId?: string; full?: boolean; showEmpty?: boolean; revision?: number;
  status?: MembershipIntroTaskStatus;
  onStatusChange?: (status: MembershipIntroTaskStatus | undefined) => void;
  onRefresh?: () => void;
};

export function MembershipIntroTasks(props: IntroTaskListProps) {
  const userId = useAuthStore(state => state.user?.id);
  if (!userId) return null;
  const key = [userId, props.groupId, props.full, props.revision].join(':');
  return <IntroTaskList key={key} {...props} />;
}

function IntroTaskList({ groupId, selectedId, full = false, showEmpty = false, status, onStatusChange, onRefresh }: IntroTaskListProps) {
  const statusId = useId();
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.getMembershipIntroTasks>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState<{ after: string | null; status?: MembershipIntroTaskStatus }>({ after: null, status });
  const [firstAddedId, setFirstAddedId] = useState<string | null>(null);
  const addedTask = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const { after } = query;
    let current = true;
    api.getMembershipIntroTasks(groupId, full, after, query.status).then(data => {
      if (!current) return;
      setResult(previous => {
        if (!after || !previous?.enabled || !data.enabled) return data;
        const loaded = new Set(previous.tasks.map(task => task.id));
        return { ...data, tasks: [...previous.tasks, ...data.tasks.filter(task => !loaded.has(task.id))] };
      });
      if (after) setFirstAddedId(data.tasks[0]?.id ?? null);
    }).catch((failure: unknown) => {
      if (!current) return;
      const httpStatus = failure instanceof Error && 'status' in failure ? failure.status : null;
      if (httpStatus === 401 || httpStatus === 403) setResult(null);
      setError(errorText(failure, 'Birebir görevleri yüklenemedi.'));
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [groupId, full, query]);

  useEffect(() => { if (firstAddedId) addedTask.current?.focus(); }, [firstAddedId]);

  function load(after: string | null, nextStatus: MembershipIntroTaskStatus | undefined) {
    if (loading && nextStatus === status) return;
    setLoading(true);
    setError(null);
    setFirstAddedId(null);
    if (!after) setResult(previous => previous && { ...previous, tasks: [], next: null });
    setQuery({ after, status: nextStatus });
  }

  const showPanel = result?.hasMemberCards || result?.canCoordinate;
  if (!full && !showEmpty && !showPanel && !result?.tasks.length) return null;
  return <section className="space-y-3 rounded border bg-white p-5" aria-label="Birebir görevleri">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Birebir görevleri</h2>
      {!full && showPanel && <Link className="font-medium underline" to={panelLink(groupId)}>Birebir Koordinasyonunu aç</Link>}
      {full && !error && <Button variant="outline" disabled={loading} onClick={() => {
        load(null, status);
        onRefresh?.();
      }}>Görevleri yenile</Button>}
    </div>
    {full && result?.enabled && onStatusChange && <div className="max-w-sm space-y-1">
      <label htmlFor={statusId} className="block text-sm font-medium">Görev durumu</label>
      <select id={statusId} className="w-full rounded border p-2 text-sm" value={status ?? ''}
        onChange={event => {
          const value = event.currentTarget.value as MembershipIntroTaskStatus | '';
          onStatusChange(value || undefined);
          load(null, value || undefined);
        }}>
        <option value="">Tüm durumlar</option>
        {Object.entries(taskStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>}
    {error && <div role="alert">
      <p>{error}</p>
      <Button variant="outline" disabled={loading} onClick={() => load(null, status)}>
        {query.after ? 'Listeyi baştan yükle' : 'Tekrar dene'}
      </Button>
    </div>}
    {loading && !result?.tasks.length && <p role="status">Görevler yükleniyor…</p>}
    {(full || showEmpty || result?.canCoordinate) && result && !result.tasks.length && !error && !loading &&
      <p>{status ? 'Bu durumda birebir görevi yok.' : full ? 'Birebir görevi yok.' : 'Bekleyen birebir görevi yok.'}</p>}
    {result && result.tasks.length > 0 && <ul className="divide-y" aria-busy={loading}>
      {result.tasks.map(task => <li key={task.id} className="flex flex-wrap justify-between gap-3 py-3">
        <div className="min-w-0">
          <Link className="font-medium underline" to={taskLink(task)} aria-current={selectedId === task.id ? 'page' : undefined}
            ref={task.id === firstAddedId ? addedTask : undefined}>
            {task.member_name} · {task.group_name}
          </Link>
          {taskAssigneeLine(task)}
        </div>
        <span className="text-sm text-gray-600">{task.task_status === 'TO_RECORD' || task.task_status === 'COMPLETED'
          ? taskStatusLabels[task.task_status] : task.pending_followups > 0 ? task.pending_followups + ' takip birebiri planlandı'
          : task.remaining_required_birebirs > 0 ? task.remaining_required_birebirs + ' zorunlu birebir planlanacak'
            : task.completed_at ? 'İlk birebir gerçekleşti'
              : task.scheduled_for ? 'Planlandı · ' + dateLabel.format(new Date(task.scheduled_for)) : 'Planlama bekliyor'}</span>
      </li>)}
    </ul>}
    {result?.next && <Button variant="outline" disabled={loading} onClick={() => load(result.next ?? null, status)}>
      {loading && query.after ? 'Görevler yükleniyor…' : 'Daha fazla görev göster'}
    </Button>}
  </section>;
}

function MeetingScheduleForm({ hosts, fixedHostId, title, busy, onSchedule }: {
  hosts: MembershipIntroDetail['hosts'];
  fixedHostId?: string | null;
  title: string;
  busy: boolean;
  onSchedule: (input: MembershipIntroSchedule) => Promise<boolean>;
}) {
  const [date, setDate] = useState('');
  const [host, setHost] = useState('');
  const [phoneConfirmed, setPhoneConfirmed] = useState(false);
  const hostId = fixedHostId ?? host;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const start = new Date(date + '+03:00');
    if (!hostId || !phoneConfirmed || busy || !Number.isFinite(+start)) return;
    if (await onSchedule({ hostId, startAt: start.toISOString(), phoneConfirmed: true })) {
      setDate('');
      setHost('');
      setPhoneConfirmed(false);
    }
  }
  return <form onSubmit={submit} className="space-y-3" aria-label={title}>
    <h3 className="font-semibold">{title}</h3>
    {fixedHostId ? <p>Görüşmeyi yapacak koordinatör {hosts.find(person => person.id === fixedHostId)?.name}</p> : (
      <label className="block">Görüşmeyi yapacak üye
        <select required value={host} onChange={event => setHost(event.target.value)} className="mt-1 block w-full rounded border p-2">
          <option value="">Üye seçin</option>
          {hosts.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
    )}
    <label className="block">Tarih ve saat (İstanbul)
      <input type="datetime-local" required value={date} onChange={event => setDate(event.target.value)}
        className="mt-1 block w-full rounded border p-2" />
    </label>
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={phoneConfirmed} onChange={event => setPhoneConfirmed(event.target.checked)} />
      Tarihi telefonla teyit ettim.
    </label>
    <Button type="submit" disabled={busy || !date || !hostId || !phoneConfirmed}>Toplantıyı kaydet</Button>
  </form>;
}

function MeetingParticipants({ meeting }: { meeting: MembershipIntroMeeting }) {
  return <dl className="space-y-1 break-words text-sm text-gray-700">
    {meeting.host_name && <div><dt className="inline font-medium">
      {meeting.completed_at ? 'Görüşmeyi yapan üye' : 'Görüşecek üye'}
    </dt>{' · '}<dd className="inline">{meeting.host_name}</dd></div>}
    {meeting.scheduled_by_name && <div><dt className="inline font-medium">Planı kaydeden</dt>{' · '}
      <dd className="inline">{meeting.scheduled_by_name}</dd></div>}
    {meeting.completed_by_name && <div><dt className="inline font-medium">Gerçekleşmeyi kaydeden</dt>{' · '}
      <dd className="inline">{meeting.completed_by_name}</dd></div>}
    {meeting.training_contributor_name && <div><dt className="inline font-medium">Giriş eğitimini veren</dt>{' · '}
      <dd className="inline">{meeting.training_contributor_name}</dd></div>}
  </dl>;
}

function IntroTaskDetails({ taskId, onScheduled }: { taskId: string; onScheduled: () => void }) {
  const [detail, setDetail] = useState<MembershipIntroDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trainingDelivered, setTrainingDelivered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadRequest, setLoadRequest] = useState({ afterSave: false });
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api.getMembershipIntroTask(taskId).then(data => {
      if (current) setDetail(data);
    }).catch(() => {
      if (current) setLoadFailed(true);
    });
    return () => { current = false; };
  }, [taskId, loadRequest]);

  const loadCard = (afterSave: boolean) => {
    setDetail(null);
    setLoadFailed(false);
    setLoadRequest({ afterSave });
  };

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      loadCard(true);
      onScheduled();
      return true;
    } catch (failure) {
      setError(errorText(failure, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!detail) return loadFailed ? (
    <div role="alert" className="space-y-2">
      <p>{loadRequest.afterSave ? 'İşlem kaydedildi. Üye kartı güncellenemedi.' : 'Üye kartı yüklenemedi.'}</p>
      <Button variant="outline" onClick={() => loadCard(loadRequest.afterSave)}>Üye kartını yeniden yükle</Button>
    </div>
  ) : <p role="status">{loadRequest.afterSave ? 'İşlem kaydedildi. Üye kartı güncelleniyor…' : 'Üye kartı yükleniyor…'}</p>;
  const { task, hosts, firstMeeting, followUps } = detail;
  const answers = BUSINESS_DNA_QUESTIONS
    .map(question => ({ ...question, answer: readAnswer(task.business_profile?.answers?.[question.id]) }))
    .filter(question => question.answer);
  return <section className="space-y-4 rounded border bg-white p-5" aria-label="Yeni üye kartı">
    <div>
      <h2 className="text-xl font-semibold">{task.member_name}</h2>
      <p>{[task.profession, task.company, task.city].filter(Boolean).join(' · ')}</p>
      {task.phone && <p>Telefon <a className="underline" href={'tel:' + task.phone.replace(/[^+0-9]/g, '')}>{task.phone}</a></p>}
      {task.email && <p>E-posta {task.email}</p>}
      <dl className="mt-3 text-sm">
        <dt className="font-semibold">Görev sahibi</dt>
        <dd className="break-words text-gray-700">{taskAssignee(task) ?? 'Atama bilgisi bulunamadı'}</dd>
      </dl>
    </div>
    <details className="rounded border p-3">
      <summary className="cursor-pointer font-medium">İş Profili</summary>
      {answers.length ? <dl className="mt-3 space-y-3">
        {answers.map(question => <div key={question.id}><dt className="font-medium">{question.title}</dt>
          <dd className="whitespace-pre-wrap break-words text-gray-700">{question.answer}</dd></div>)}
      </dl> : <p className="mt-3">İş Profilinde henüz yanıt yok.</p>}
    </details>
    {task.completed_at ? (
      <div role="status">
        <p>İlk birebir gerçekleşti. Birebir puanı yeni üyeye işlendi.</p>
        {firstMeeting && <MeetingParticipants meeting={firstMeeting} />}
      </div>
    ) : task.scheduled_for ? (
      <div className="space-y-3">
        <p role="status">İlk birebir planlandı · {dateLabel.format(new Date(task.scheduled_for))}</p>
        {firstMeeting && <MeetingParticipants meeting={firstMeeting} />}
        {new Date(task.scheduled_for).getTime() <= Date.now() && (
          <>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={trainingDelivered} onChange={event => setTrainingDelivered(event.target.checked)} />
              Görüşmeyi yapan üye giriş eğitimini verdi.
            </label>
            <Button disabled={busy} onClick={() => run(() => api.completeMembershipIntro(taskId, trainingDelivered),
              'Görüşmenin gerçekleşme kaydı tamamlanamadı.')}>Görüşme gerçekleşti</Button>
          </>
        )}
      </div>
    ) : (
      <MeetingScheduleForm hosts={hosts} fixedHostId={detail.coordinatorId} title="İlk birebiri planla" busy={busy}
        onSchedule={input => run(() => api.scheduleMembershipIntro(taskId, input), 'Görüşme kaydedilemedi.')} />
    )}
    {followUps && task.scheduled_for && (!task.orientation_closed || followUps.length > 0) && (
      <section className="space-y-4 border-t pt-4" aria-label="Takip birebirleri">
        {followUps.length > 0 && <ul className="divide-y" aria-label="Kayıtlı takip görüşmeleri">
          {followUps.map(meeting => <li key={meeting.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium">
                <time dateTime={meeting.scheduled_for}>{dateLabel.format(new Date(meeting.scheduled_for))}</time>
                {' · '}{meeting.completed_at ? 'Gerçekleşti' : 'Planlandı'}
              </p>
              <MeetingParticipants meeting={meeting} />
            </div>
            {!meeting.completed_at && +new Date(meeting.scheduled_for) <= Date.now() && (
              <Button disabled={busy} variant="outline" onClick={() => run(() => api.completeMembershipIntroFollowUp(taskId, meeting.id),
                'Takip görüşmesinin gerçekleşme kaydı tamamlanamadı.')}>Görüşme gerçekleşti</Button>
            )}
          </li>)}
        </ul>}
        {!task.orientation_closed && (
          <MeetingScheduleForm hosts={hosts} title="Takip birebiri planla" busy={busy}
            onSchedule={input => run(() => api.scheduleMembershipIntroFollowUp(taskId, input), 'Takip görüşmesi kaydedilemedi.')} />
        )}
      </section>
    )}
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function MembershipIntroPanel() {
  const [params] = useSearchParams();
  const userId = useAuthStore(state => state.user?.id);
  const groupId = params.get('group') ?? undefined;
  const taskId = params.get('task') ?? undefined;
  const returnToReview = params.get('from') === 'orientation-review' && groupId && taskId
    ? '/group-management?' + new URLSearchParams({ tab: 'orientation-review', group: groupId, review: taskId }) : null;
  const [revision, setRevision] = useState(0);
  const [cardRevision, setCardRevision] = useState(0);
  const [status, setStatus] = useState<MembershipIntroTaskStatus>();
  const scope = userId + ':' + (groupId ?? '');
  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <h1 className="text-2xl font-bold">Birebir Koordinasyonu</h1>
    {taskId && <div className="flex flex-wrap gap-x-4 gap-y-2 font-medium">
      {returnToReview && <Link className="underline" to={returnToReview}>Üye değerlendirmesine dön</Link>}
      <Link className="underline" to={panelLink(groupId)}>Birebir görev listesine dön</Link>
    </div>}
    <MembershipIntroTasks key={scope} groupId={groupId} selectedId={taskId} full revision={revision}
      status={status} onStatusChange={setStatus} onRefresh={() => setCardRevision(value => value + 1)} />
    {taskId && userId && <IntroTaskDetails key={scope + ':' + taskId + ':' + cardRevision} taskId={taskId}
      onScheduled={() => setRevision(value => value + 1)} />}
  </main>;
}
