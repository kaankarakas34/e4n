import { useEffect, useState, type FormEvent } from 'react';
import {
  api, type HeadlessLmsAssignment, type HeadlessLmsAssignmentScope, type HeadlessLmsAssignmentTarget,
  type HeadlessLmsCourseOption,
} from '../api/api';
import { Button } from '../shared/Button';

export function HeadlessLmsAssignmentAdmin({ userId, course }: { userId: string; course?: HeadlessLmsCourseOption }) {
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<{ rows: HeadlessLmsAssignmentTarget[]; hasNext: boolean } | null>(null);
  const [targetFailed, setTargetFailed] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [search, setSearch] = useState('');
  const [targetQuery, setTargetQuery] = useState<{ scope: HeadlessLmsAssignmentScope; search: string; page: number }>({
    scope: 'group', search: '', page: 1,
  });
  const [list, setList] = useState<{ rows: HeadlessLmsAssignment[]; hasNext: boolean } | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [listQuery, setListQuery] = useState({ page: 1 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const courseId = course?.id;

  useEffect(() => {
    if (!open || !courseId) return;
    let active = true;
    api.getHeadlessAssignmentTargets(userId, targetQuery.scope, targetQuery.search, targetQuery.page).then(result => {
      if (active && result.enabled) setTargets({ rows: result.targets, hasNext: result.hasNext });
    }).catch(() => { if (active) setTargetFailed(true); });
    return () => { active = false; };
  }, [open, courseId, userId, targetQuery]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    api.getHeadlessLmsAssignments(userId, listQuery.page).then(result => {
      if (active && result.enabled) setList({ rows: result.assignments, hasNext: result.hasNext });
    }).catch(() => { if (active) setListFailed(true); });
    return () => { active = false; };
  }, [open, userId, listQuery]);

  function loadTargets(scope: HeadlessLmsAssignmentScope, searchTerm: string, page: number) {
    setTargetId('');
    setTargets(null);
    setTargetFailed(false);
    setTargetQuery({ scope, search: searchTerm, page });
  }

  function loadAssignments(page: number) {
    setList(null);
    setListFailed(false);
    setListQuery({ page });
  }

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!courseId || !targetId || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.assignHeadlessLmsCourse(userId, courseId, targetQuery.scope, targetId);
      setNotice('Kurs ataması kaydedildi.');
      setTargetId('');
      loadAssignments(1);
    } catch {
      setError('Kurs atanamadı. Kursun yayında ve alıcının aktif olduğunu kontrol edip tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(assignment: HeadlessLmsAssignment) {
    if (busy || !window.confirm(`“${assignment.courseTitle}” kursunun “${assignment.targetName}” ataması kaldırılsın mı?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.revokeHeadlessLmsAssignment(userId, assignment.id);
      setNotice('Kurs ataması kaldırıldı.');
      loadAssignments(list?.rows.length === 1 ? Math.max(1, listQuery.page - 1) : listQuery.page);
    } catch {
      setError('Kurs ataması kaldırılamadı. Tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="border-t border-slate-200 pt-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="w-fit cursor-pointer font-semibold text-indigo-700">Kurs atamaları</summary>
    {open && <section aria-label="Kurs atamaları" className="mt-4 space-y-4">
      {course ? <>
        <p className="break-words text-sm text-slate-700">Atanacak kurs <strong>{course.title}</strong></p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          loadTargets(targetQuery.scope, search.trim(), 1);
        }}>
          <label className="block text-sm font-medium">Alıcı türü
            <select className="mt-1 block rounded border px-3 py-2" value={targetQuery.scope} disabled={busy}
              onChange={event => {
                setSearch('');
                loadTargets(event.target.value === 'group' ? 'group' : 'member', '', 1);
              }}>
              <option value="group">Grup</option>
              <option value="member">Üye</option>
            </select>
          </label>
          <label className="block min-w-0 flex-1 text-sm font-medium">Alıcı ara
            <input className="mt-1 block w-full rounded border px-3 py-2" value={search} maxLength={120}
              disabled={busy} onChange={event => setSearch(event.target.value)} />
          </label>
          <Button type="submit" variant="outline" disabled={busy}>Alıcı ara</Button>
        </form>
        {targetFailed ? <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-red-800">Alıcılar yüklenemedi.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => loadTargets(targetQuery.scope, targetQuery.search, targetQuery.page)}>
            Alıcıları yeniden yükle
          </Button>
        </div> : targets ? <>
          {targets.rows.length ? <form className="flex flex-wrap items-end gap-2" onSubmit={assign}>
            <label className="block min-w-0 flex-1 text-sm font-medium">Alıcı
              <select className="mt-1 block w-full rounded border px-3 py-2" value={targetId}
                disabled={busy} onChange={event => setTargetId(event.target.value)}>
                <option value="">Alıcı seçin</option>
                {targets.rows.map(target => <option key={target.id} value={target.id}>
                  {target.name}{target.context ? ` (${target.context})` : ''}
                </option>)}
              </select>
            </label>
            <Button type="submit" disabled={busy || !targetId}>Kursu ata</Button>
          </form> : <p className="text-sm text-slate-700">Bu aramada aktif alıcı bulunamadı.</p>}
          <div className="flex flex-wrap gap-2">
            {targetQuery.page > 1 && <Button type="button" variant="outline" size="sm" disabled={busy}
              onClick={() => loadTargets(targetQuery.scope, targetQuery.search, targetQuery.page - 1)}>Önceki alıcılar</Button>}
            {targets.hasNext && <Button type="button" variant="outline" size="sm" disabled={busy}
              onClick={() => loadTargets(targetQuery.scope, targetQuery.search, targetQuery.page + 1)}>Sonraki alıcılar</Button>}
          </div>
        </> : <p role="status" className="text-sm text-slate-700">Alıcılar yükleniyor…</p>}
      </> : <p className="text-sm text-slate-700">Atamak için yukarıdan yayındaki bir kurs seçin.</p>}
      {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <h3 className="text-sm font-semibold text-slate-900">Aktif atamalar</h3>
      {listFailed ? <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-red-800">Atamalar yüklenemedi.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => loadAssignments(listQuery.page)}>Atamaları yeniden yükle</Button>
      </div> : list ? <>
        {list.rows.length ? <ul className="divide-y divide-slate-200">
          {list.rows.map(assignment => <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 break-words text-sm">
              <p className="font-medium text-slate-900">{assignment.courseTitle}</p>
              <p className="text-slate-700">{assignment.scope === 'group' ? 'Grup' : 'Üye'} · {assignment.targetName}</p>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { void revoke(assignment); }}>
              Atamayı kaldır
            </Button>
          </li>)}
        </ul> : <p className="text-sm text-slate-700">Aktif kurs ataması bulunamadı.</p>}
        <div className="flex flex-wrap gap-2">
          {listQuery.page > 1 && <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => loadAssignments(listQuery.page - 1)}>Önceki atamalar</Button>}
          {list.hasNext && <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => loadAssignments(listQuery.page + 1)}>Sonraki atamalar</Button>}
        </div>
      </> : <p role="status" className="text-sm text-slate-700">Atamalar yükleniyor…</p>}
    </section>}
  </details>;
}
