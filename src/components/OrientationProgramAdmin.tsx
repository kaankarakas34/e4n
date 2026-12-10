import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type OrientationProgramAdmin as ProgramState } from '../api/api';
import { Button } from '../shared/Button';

const publishDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

export function OrientationProgramAdmin({ ownerId, catalogueRevision = 0, standalone = false }: {
  ownerId: string;
  catalogueRevision?: number;
  standalone?: boolean;
}) {
  const [state, setState] = useState<ProgramState | null>(null);
  const [version, setVersion] = useState('');
  const [minimum, setMinimum] = useState('');
  const [rules, setRules] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const loadedVersion = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let current = true;
    api.getOrientationProgram(ownerId).then(result => {
      if (!current) return;
      setState(result);
      if (result.enabled && result.program && loadedVersion.current !== result.program.version) {
        loadedVersion.current = result.program.version;
        setRules(result.program.rules_text);
        setMinimum(String(result.program.minimum_birebirs));
        setSelected(result.program.videos.map(video => video.id));
      }
    }).catch(() => {
      if (current) setError('Giriş eğitimi ayarları yüklenemedi.');
    });
    return () => { current = false; };
  }, [ownerId, revision, catalogueRevision]);

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !version.trim() || !rules.trim() || !minimum || !selected.length || missing.length) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api.publishOrientationProgram(ownerId, {
        version: version.trim(), rulesText: rules.trim(), minimumBirebirs: Number(minimum), videoIds: selected,
      });
      setSaved(version.trim());
      setVersion('');
      setRevision(value => value + 1);
    } catch (error) {
      let message = 'Giriş eğitimi yayımlanamadı.';
      if (error instanceof Error) {
        try {
          const body = JSON.parse(error.message);
          if (typeof body.error === 'string') message = body.error;
        } catch { /* Keep the fallback. */ }
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  };
  if (!state?.enabled) {
    if (error) return <div className="space-y-2">
      <p role="alert">{error}</p>
      {standalone && <Button variant="outline" onClick={() => { setError(null); setRevision(value => value + 1); }}>Tekrar dene</Button>}
    </div>;
    if (!standalone) return null;
    return <p role="status">{state ? 'Yeni Üye giriş programı bu ortamda kapalı.' : 'Giriş programı yükleniyor…'}</p>;
  }
  const availableIds = new Set(state.materials.map(video => video.id));
  const missing = selected.filter(id => !availableIds.has(id));
  return <section className="mb-6 space-y-4 rounded border bg-white p-5" aria-label="Yeni Üye giriş eğitimi ayarları">
    <h2 className="text-lg font-semibold">{standalone ? 'Program ayarları' : 'Yeni Üye giriş eğitimi'}</h2>
    <p>{state.program ? 'Yayımdaki sürüm ' + state.program.version : 'Henüz program yayımlanmadı.'}</p>
    {standalone && state.program && <details className="space-y-3 rounded border border-slate-200 p-4">
      <summary className="cursor-pointer font-semibold">Yayımdaki koşulları gör</summary>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div>
          <dt className="font-medium">Yayım tarihi</dt>
          <dd><time dateTime={state.program.published_at}>{publishDate.format(new Date(state.program.published_at))}</time></dd>
        </div>
        <div>
          <dt className="font-medium">Gerekli ilk birebir sayısı</dt>
          <dd>{state.program.minimum_birebirs}</dd>
        </div>
      </dl>
      <div>
        <h3 className="font-semibold">Zorunlu videolar</h3>
        <ol className="list-decimal space-y-1 pl-5">
          {state.program.videos.map(video => <li key={video.id} className="break-words">{video.title}</li>)}
        </ol>
      </div>
      <div>
        <h3 className="font-semibold">Üyeye sunulan kurallar</h3>
        <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{state.program.rules_text}</p>
      </div>
    </details>}
    <form onSubmit={publish} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">Yeni sürüm adı
          <input required maxLength={80} value={version} onChange={event => setVersion(event.target.value)}
            className="mt-1 block w-full rounded border p-2" />
        </label>
        <label className="block">Gerekli ilk birebir sayısı
          <input required type="number" min={1} max={100} value={minimum} onChange={event => setMinimum(event.target.value)}
            className="mt-1 block w-full rounded border p-2" />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Zorunlu LMS videoları</legend>
        {state.headlessUnavailable && <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm text-slate-700">Headless LMS videoları alınamadı.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setError(null);
            setRevision(value => value + 1);
          }}>Kataloğu yenile</Button>
        </div>}
        {!state.materials.length && <p>Tüm gruplara açık aktif kurslarda video bulunamadı.</p>}
        {state.materials.map(video => <label key={video.id} className="flex items-center gap-2">
          <input type="checkbox" checked={selected.includes(video.id)} onChange={event => setSelected(ids =>
            event.target.checked ? [...ids, video.id] : ids.filter(id => id !== video.id))} />
          <span>{video.title} · {video.course_title} / {video.lesson_title}{video.source === 'headless' ? ' (Headless LMS)' : ''}</span>
        </label>)}
        {missing.length > 0 && <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm text-slate-700">{missing.length} seçili video şu anda katalogda görünmüyor.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setSelected(ids => ids.filter(id => availableIds.has(id)));
          }}>Görünmeyen seçimleri kaldır</Button>
        </div>}
      </fieldset>
      <label className="block">Kurallar ve üye sorumlulukları
        <textarea required rows={5} maxLength={30000} value={rules} onChange={event => setRules(event.target.value)}
          className="mt-1 block w-full rounded border p-2" />
      </label>
      <Button type="submit" disabled={busy || missing.length > 0 || !version.trim() || !minimum || !selected.length || !rules.trim()}>Giriş eğitimini yayımla</Button>
    </form>
    {saved && <p role="status">{saved} sürümü yayımlandı.</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
