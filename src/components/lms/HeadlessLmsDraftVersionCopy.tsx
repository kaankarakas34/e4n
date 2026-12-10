import { useEffect, useRef, useState } from 'react';
import { api, headlessLmsAuthoringApi, headlessLmsWriteError, type HeadlessLmsCourseDraft, type HeadlessLmsCourseSelection } from '../../api/api';
import { Button } from '../../shared/Button';

export function HeadlessLmsDraftVersionCopy({ course, userId, onReady, onClose }: {
  course: HeadlessLmsCourseDraft;
  userId: string;
  onReady: () => void;
  onClose?: () => void;
}) {
  const [sourceId, setSourceId] = useState(course.versionCopy?.sourceId ?? '');
  const [sourceTitle, setSourceTitle] = useState(course.versionCopy?.sourceTitle ?? '');
  const [prepared, setPrepared] = useState(course.versionCopy !== null);
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [search, setSearch] = useState('');
  const [catalogue, setCatalogue] = useState<HeadlessLmsCourseSelection | null>(null);
  const [readError, setReadError] = useState('');
  const [copyError, setCopyError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (prepared) return;
    let active = true;
    api.getHeadlessLmsCourseSelection(userId, query.page, query.search).then(data => {
      if (active) setCatalogue(data);
    }).catch(() => { if (active) setReadError('Yayındaki kurslar yüklenemedi.'); });
    return () => { active = false; };
  }, [userId, query, prepared]);

  function load(page: number, term: string) {
    setCatalogue(null);
    setReadError('');
    setCopyError('');
    setSourceId('');
    setQuery({ page, search: term });
  }

  async function copy() {
    if (!sourceId || busy) return;
    setBusy(true);
    setCopyError('');
    try {
      let result = prepared ? { complete: false } : await headlessLmsAuthoringApi.prepareVersionCopy(userId, course.id, sourceId);
      if (!mounted.current) return;
      setPrepared(true);
      while (!result.complete && mounted.current) result = await headlessLmsAuthoringApi.continueVersionCopy(userId, course.id);
      if (mounted.current) onReady();
    } catch (error) {
      if (mounted.current) setCopyError(headlessLmsWriteError(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <section aria-label="Yayındaki kurstan kopyala" className="max-w-2xl space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold">Yayındaki kurstan kopyala</h4>
      {onClose && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>Taslağa dön</Button>}
    </div>
    {prepared ? <p className="break-words text-sm text-slate-700">Kaynak kurs <strong>{sourceTitle}</strong></p> : <>
      <p className="text-sm text-slate-700">E4N’de düzenlenebilen dersleri, bağlı belgeleri ve sınav ayarlarını bu taslağa kopyalayın.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        load(1, search.trim());
      }}>
        <label className="block min-w-0 flex-1 text-sm font-medium">Kaynak kurs ara
          <input className="mt-1 w-full rounded border border-slate-300 px-3 py-2" value={search}
            disabled={busy} maxLength={200} onChange={event => setSearch(event.target.value)} />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>Ara</Button>
      </form>
      {readError && <div className="space-y-2">
        <p role="alert" className="text-sm text-red-800">{readError}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => load(query.page, query.search)}>Tekrar dene</Button>
      </div>}
      {!catalogue && !readError && <p role="status" className="text-sm">Kurslar yükleniyor…</p>}
      {catalogue?.enabled === false && <p className="text-sm">Kurs bağlantısı kapalı.</p>}
      {catalogue?.enabled && <>
        {catalogue.courses.length ? <label className="block text-sm font-medium">Kaynak kurs
          <select value={sourceId} disabled={busy} className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
            onChange={event => {
              const chosen = catalogue.courses.find(item => item.id === event.target.value);
              setSourceId(chosen?.id ?? '');
              setSourceTitle(chosen?.title ?? '');
              setCopyError('');
            }}>
            <option value="">Kurs seçin</option>
            {catalogue.courses.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label> : <p className="text-sm">Bu aramada yayındaki kurs bulunamadı.</p>}
        {(query.page > 1 || catalogue.hasNext) && <div className="flex flex-wrap gap-2">
          {query.page > 1 && <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => load(query.page - 1, query.search)}>Önceki sayfa</Button>}
          {catalogue.hasNext && <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => load(query.page + 1, query.search)}>Sonraki sayfa</Button>}
        </div>}
      </>}
    </>}
    <Button type="button" onClick={() => void copy()} disabled={busy || !sourceId}>
      {busy ? 'Kopyalanıyor…' : prepared ? 'Kopyalamaya devam et' : 'İçeriği taslağa kopyala'}
    </Button>
    {copyError && <p role="alert" className="text-sm text-red-800">{copyError}</p>}
  </section>;
}
