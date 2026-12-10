import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { CountUp, Reveal } from './motion';

// E4N panel yapı taşları (Pathways): sayfa başlığı, sayaç kutusu, bölüm başlığı.

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow: string; title: ReactNode; description?: ReactNode; actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-col gap-4 border-b border-e4n-border pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-e4n-muted">{eyebrow}</p>
        <h1 className="mt-2 break-words font-display text-3xl font-black leading-[0.98] tracking-[-0.045em] text-e4n-white sm:text-5xl"><Reveal play={typeof title === 'string' ? title : undefined}>{title}</Reveal></h1>
        {description && <div className="mt-3 text-sm text-e4n-muted"><Reveal blur>{description}</Reveal></div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// hero: yöneticide bekleyen iş gibi eylem isteyen tek kutu kırmızıdır. to: köşedeki okla ilgili ekran açılır.
export function StatTile({ label, value, hint, symbol, to, hero, children }: {
  label: string; value: ReactNode; hint?: string; symbol?: string; to?: string; hero?: boolean; children?: ReactNode;
}) {
  const soft = hero ? 'text-white' : 'text-e4n-muted';
  return (
    <div data-fx="tilt" className={'e4n-card e4n-spot relative min-w-0 p-5 ' + (hero ? 'bg-e4n-red' : 'bg-e4n-surface')}>
      {to ? (
        <Link to={to} aria-label={label + ' ekranını aç'} className={'absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full '
          + (hero ? 'bg-e4n-white text-e4n-black' : 'border border-e4n-muted text-e4n-white hover:bg-e4n-white hover:text-e4n-black')}>
          <ArrowUpRight className="h-5 w-5" />
        </Link>
      ) : symbol && <img src={`/brand/${symbol}.svg`} alt="" aria-hidden="true" className="absolute right-4 top-4 h-8 w-8" />}
      <p className={'pr-12 text-sm ' + soft}>{label}</p>
      {/* "Yükleniyor", "Veri yok" gibi yazılar sayı kadar büyük olmaz */}
      <p className={'mt-2 font-bold tabular-nums tracking-tight text-e4n-white ' + (typeof value === 'string' && /^\p{L}/u.test(value) ? 'text-lg' : 'text-4xl')}><CountUp value={value} /></p>
      {hint && <p className={'mt-1 text-xs ' + soft}>{hint}</p>}
      {children && <div className="text-sm text-e4n-muted [&_button]:mt-3 [&_button]:whitespace-nowrap">{children}</div>}
    </div>
  );
}

// Kutular dar alanda ezilmek yerine alt satıra geçer.
export function StatGrid({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={'flex flex-wrap gap-4 [&>*]:flex-[1_1_13rem] ' + className}>{children}</div>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-e4n-muted">{children}</h2>;
}
