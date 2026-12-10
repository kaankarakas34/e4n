import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Link } from 'react-router-dom';
import { CountUp, Loading, Reveal, Scramble, still } from '../shared/motion';
import { age, stages, type Job } from '../data/adminPipeline';
import { Button } from '../shared/Button';

const shown = 4;

// Pathways: adayın tanışmadan üyeliğe giden yolu. Kırmızı düğüm = yöneticide bekleyen iş var.
export function MembershipPathway({ jobs, loading, failed, more, retry }: {
  jobs: Job[]; loading: boolean; failed: string[]; more: boolean; retry: () => void;
}) {
  const mine = jobs.filter(job => job.mine).length;
  const root = useRef<HTMLElement>(null);
  // Yol çizilir, düğümler patlayarak gelir, kartlar sırayla yerleşir.
  useGSAP(() => {
    if (loading || still()) return;
    const down = !window.matchMedia('(min-width: 1280px)').matches;
    gsap.from('.e4n-line', { [down ? 'scaleY' : 'scaleX']: 0, transformOrigin: down ? '50% 0%' : '0% 50%', duration: 0.35, stagger: 0.25, ease: 'none', clearProps: 'transform' });
    gsap.from('.e4n-node', { scale: 0, duration: 0.45, stagger: 0.25, ease: 'back.out(3)', clearProps: 'transform' });
    gsap.from('.e4n-job', { opacity: 0, y: 14, duration: 0.45, delay: 0.35, stagger: 0.05, ease: 'power3.out', clearProps: 'all' });
    gsap.fromTo('.e4n-pulse', { scale: 1, opacity: 0.9 }, { scale: 2.4, opacity: 0, duration: 1.5, repeat: -1, ease: 'power1.out' });
  }, { scope: root, dependencies: [loading, jobs.length], revertOnUpdate: true });
  const headline = loading ? 'İşler yükleniyor…'
    : mine ? <><span className="text-e4n-symbol">{`${mine}${more ? '+' : ''} iş`}</span>{' senden cevap bekliyor.'}</>
    : failed.length ? 'Bazı işler okunamadı.' : 'Sende bekleyen iş yok.';

  return (
    <section ref={root} aria-label="Üyelik hattı" aria-busy={loading}>
      <h2 className="max-w-3xl font-display text-4xl font-black leading-[0.95] tracking-[-0.05em] sm:text-6xl"><Reveal key={loading ? 'wait' : 'ready'}>{headline}</Reveal></h2>
      <p className="mt-3 max-w-xl text-e4n-muted">
        <Reveal blur>Adayların üyeliğe giden yolu. Kırmızı kenarlı olanlar sende bekliyor; diğerleri adayda veya grup başkanında.</Reveal>
      </p>
      {loading && <Loading label="Adaylar okunuyor..." rows={2} />}
      {failed.length > 0 && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-e4n-border bg-e4n-surface p-4 text-sm">
          <span>Okunamadı: {failed.join(', ')}. Sayılar eksik olabilir.</span>
          <Button variant="quiet" onClick={retry}>Tekrar dene</Button>
        </div>
      )}
      <ol className="mt-10 grid grid-cols-1 xl:grid-cols-5">
        {stages.map((stage, index) => {
          const rows = jobs.filter(job => job.stage === stage.id);
          const hot = rows.some(job => job.mine);
          const last = index === stages.length - 1;
          return (
            <li key={stage.id} className="relative min-w-0 pb-6 pl-9 xl:pb-0 xl:pl-0 xl:pr-3 xl:pt-10">
              {!last && <span aria-hidden="true" className="e4n-line absolute bottom-0 left-[8px] top-4 w-0.5 bg-e4n-white xl:bottom-auto xl:left-4 xl:right-0 xl:top-[8px] xl:h-0.5 xl:w-auto" />}
              {hot && <span aria-hidden="true" className="e4n-pulse pointer-events-none absolute left-0 top-0.5 h-[18px] w-[18px] rounded-full border-2 border-e4n-symbol opacity-0 xl:top-0" />}
              <span aria-hidden="true" className={'e4n-node absolute left-0 top-0.5 h-[18px] w-[18px] rounded-full border-2 xl:top-0 '
                + (hot ? 'border-e4n-symbol bg-e4n-symbol ring-4 ring-e4n-red/25' : 'border-e4n-white bg-e4n-black')} />
              <div className="flex items-baseline gap-3 xl:block">
                <h3 className="text-sm font-semibold text-e4n-muted">{stage.label}</h3>
                <p className="text-3xl font-extrabold tabular-nums tracking-[-0.04em] xl:mb-3 xl:text-5xl">{loading ? '·' : <CountUp value={rows.length} />}</p>
              </div>
              <ul className="space-y-2">
                {rows.slice(0, shown).map(job => (
                  <li key={job.id} className="e4n-job">
                    <Link to={'/admin/inbox?job=' + encodeURIComponent(job.id)}
                      className={'block rounded-lg border bg-e4n-surface px-3 py-2.5 hover:bg-e4n-elevated ' + (job.mine ? 'border-e4n-red' : 'border-e4n-border')}>
                      <span className="block truncate text-sm font-semibold">{last ? <Scramble text={job.name} /> : job.name}</span>
                      <span className={'block text-xs ' + (job.mine ? 'text-e4n-white' : 'text-e4n-muted')}>
                        {job.note}{job.mine && job.since ? ' · ' + age(job.since) : ''}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {rows.length > shown && <Link to="/admin/inbox" className="mt-2 inline-block text-sm underline">+{rows.length - shown} daha</Link>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
