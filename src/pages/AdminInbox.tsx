import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Flip } from 'gsap/Flip';
import { CountUp, Loading, Reveal, still } from '../shared/motion';
import { ArrowUpRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { age, stages, useAdminPipeline, type Job } from '../data/adminPipeline';
import { useAuthStore } from '../stores/authStore';
import { Button } from '../shared/Button';

const groups: Array<{ id: Job['stage']; label: string }> = [...stages, { id: 'support', label: 'Destek' }];

gsap.registerPlugin(Flip);

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toLocaleUpperCase('tr')).join('');

// Bekleyen işler: solda liste, sağda seçilen iş. İşlem, ilgili mevcut ekranda yapılır.
export function AdminInbox() {
  const user = useAuthStore(state => state.user);
  const isAdmin = user?.role === 'ADMIN';
  const { jobs, loading, failed, more, retry } = useAdminPipeline(isAdmin ? user.id : undefined);
  const [params, setParams] = useSearchParams();
  const selected = jobs.find(job => job.id === params.get('job')) ?? jobs[0];
  const ordered = groups.flatMap(group => jobs.filter(job => job.stage === group.id));
  const mine = jobs.filter(job => job.mine).length;
  const select = (id: string) => setParams({ job: id }, { replace: true });
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const stageFrom = useRef<ReturnType<typeof Flip.getState>>();

  useGSAP(() => {
    if (loading || still() || !list.current) return;
    gsap.from(list.current.querySelectorAll('button'), { opacity: 0, x: -16, duration: 0.4, stagger: 0.05, ease: 'power3.out', clearProps: 'all' });
  }, { dependencies: [loading, jobs.length], revertOnUpdate: true });

  // Seçim değişince ayrıntılar sırayla açılır, kırmızı aşama hapı yeni yerine kayar.
  useGSAP(() => {
    const panel = detail.current;
    if (!panel) return;
    const pill = panel.querySelector('[data-flip-id="stage"]');
    if (still()) return;
    gsap.from(panel.querySelectorAll('dl > div'), { opacity: 0, y: 12, duration: 0.4, stagger: 0.06, ease: 'power3.out', clearProps: 'all' });
    if (pill && stageFrom.current) Flip.from(stageFrom.current, { targets: pill, duration: 0.55, ease: 'power3.inOut' });
    stageFrom.current = pill ? Flip.getState(pill) : undefined;
  }, { dependencies: [selected?.id] });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if ((event.target as HTMLElement).closest('input,textarea,select') || !selected) return;
      event.preventDefault();
      const next = ordered[ordered.findIndex(job => job.id === selected.id) + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next) select(next.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!isAdmin) return <p className="p-6" role="alert">Bu alan yalnızca admin içindir.</p>;

  return (
    <main className="px-4 py-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-black tracking-[-0.045em] sm:text-4xl">{loading ? 'Bekleyen işler' : <>Bekleyen <CountUp value={jobs.length} />{more ? '+' : ''} iş</>}</h1>
        {!loading && <p className="mt-1 text-sm text-e4n-muted">{mine ? `${mine} tanesi sende` : 'Sende bekleyen yok'}</p>}
      </header>
      {failed.length > 0 && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-e4n-border p-3 text-sm">
          <p>Okunamadı: {failed.join(', ')}.</p>
          <Button variant="quiet" onClick={retry}>Tekrar dene</Button>
        </div>
      )}
      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <div ref={list} className="e4n-card min-w-0 bg-e4n-surface p-4">
          {loading && <Loading label="Yükleniyor…" />}
          {!loading && !jobs.length && <p className="p-2 text-sm text-e4n-muted">Bekleyen iş yok.</p>}
          {groups.map(group => {
            const rows = jobs.filter(job => job.stage === group.id);
            if (!rows.length) return null;
            return (
              <section key={group.id} aria-label={group.label} className="mb-3 last:mb-0">
                <h2 className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-[0.06em] text-e4n-muted">{group.label}</h2>
                {rows.map(job => (
                  <button key={job.id} type="button" onClick={() => select(job.id)} aria-current={selected?.id === job.id}
                    className={'mb-1 flex min-h-14 w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left '
                      + (selected?.id === job.id ? 'border-e4n-red bg-e4n-red/15' : 'border-transparent hover:bg-e4n-elevated')}>
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-e4n-white text-xs font-bold text-e4n-black">{initials(job.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{job.name}</span>
                      <span className="block truncate text-sm text-e4n-muted">{job.note}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-e4n-muted">
                      {job.mine && <b className="block text-e4n-white">Sende</b>}
                      {age(job.since)}
                    </span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>

        {selected && (
          <article ref={detail} className="e4n-card min-w-0 bg-e4n-surface p-5 sm:p-7 lg:sticky lg:top-4" aria-live="polite">
            <p className="text-sm text-e4n-muted">
              {groups.find(group => group.id === selected.stage)?.label}{selected.mine ? ' · sende bekliyor' : ''}
            </p>
            <h2 className="mt-1 break-words font-display text-3xl font-extrabold leading-tight tracking-[-0.04em] sm:text-4xl"><Reveal play={selected.id}>{selected.name}</Reveal></h2>
            <p className="mt-1">{selected.note}</p>
            {selected.stage !== 'support' && (
              <ol aria-label="Üyelik aşaması" className="mt-5 flex flex-wrap gap-2">
                {stages.map(stage => (
                  <li key={stage.id} aria-current={stage.id === selected.stage ? 'step' : undefined}
                    className={'relative inline-flex h-9 items-center rounded-full px-3.5 text-xs font-medium '
                      + (stage.id === selected.stage ? 'text-white' : 'bg-e4n-black text-e4n-muted')}>
                    {stage.id === selected.stage && <span data-flip-id="stage" aria-hidden="true" className="absolute inset-0 rounded-full bg-e4n-red" />}
                    <span className="relative">{stage.label}</span>
                  </li>
                ))}
              </ol>
            )}
            <dl className="my-6 grid gap-3 sm:grid-cols-2">
              {selected.details.map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-lg bg-e4n-black p-3.5">
                  <dt className="text-xs text-e4n-muted">{label}</dt>
                  <dd className="mt-1 break-words text-sm font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <Link to={selected.href} data-fx="magnet fill" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-e4n-red px-6 text-sm font-semibold text-white hover:bg-e4n-symbol">
              {selected.action}<ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </article>
        )}
      </div>
    </main>
  );
}
