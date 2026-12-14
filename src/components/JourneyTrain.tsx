import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Check } from 'lucide-react';
import { stages } from '../data/adminPipeline';
import { still } from '../shared/motion';

// Adayın üyelik yolu: tren bulunduğu istasyona raylarda gelir, geçilen istasyonlar dolar.
const last = stages.length - 1;
const spot = (index: number) => (index / last) * 100 + '%';
let lastSpot = new Map<string, number>();

export function JourneyTrain({ stage, trackKey }: { stage: string; trackKey: string }) {
  const root = useRef<HTMLDivElement>(null);
  const found = stages.findIndex(item => item.id === stage);
  const current = found < 0 ? 0 : found;

  useGSAP(() => {
    const from = lastSpot.get(trackKey) ?? 0;
    lastSpot.set(trackKey, current);
    if (lastSpot.size > 50) lastSpot = new Map([[trackKey, current]]);
    const to = (current / last) * 100;
    const start = (from / last) * 100;
    if (still()) {
      gsap.set('.jt-train', { left: to + '%' });
      gsap.set('.jt-fill', { width: to + '%' });
      return;
    }
    const distance = Math.abs(current - from);
    const time = distance ? Math.min(0.5 + distance * 0.45, 1.9) : 0.7;
    gsap.fromTo('.jt-train', { left: (distance ? start : 0) + '%' }, { left: to + '%', duration: time, ease: 'power2.inOut' });
    gsap.fromTo('.jt-fill', { width: (distance ? start : 0) + '%' }, { width: to + '%', duration: time, ease: 'power2.inOut' });
    gsap.fromTo('.jt-station', { scale: 0.6, opacity: 0.4 }, { scale: 1, opacity: 1, duration: 0.4, stagger: 0.08, ease: 'back.out(2.5)', clearProps: 'transform,opacity' });
    gsap.to('.jt-body', { y: -1.5, duration: 0.18, repeat: -1, yoyo: true, ease: 'sine.inOut' });
    gsap.fromTo('.jt-smoke', { y: 0, x: 0, opacity: 0.7, scale: 0.5 }, { y: -22, x: -10, opacity: 0, scale: 1.4, duration: 1.3, repeat: -1, stagger: 0.43, ease: 'power1.out' });
    gsap.fromTo('.jt-ring', { scale: 1, opacity: 0.8 }, { scale: 2.3, opacity: 0, duration: 1.5, repeat: -1, ease: 'power1.out' });
  }, { scope: root, dependencies: [current, trackKey], revertOnUpdate: true });

  return (
    <div ref={root} className="mt-6">
      <div className="relative mx-[10%] h-16">
        <div aria-hidden="true" className="absolute left-0 right-0 top-9 h-1 rounded-full bg-e4n-border" />
        <div aria-hidden="true" className="jt-fill absolute left-0 top-9 h-1 rounded-full bg-e4n-red" style={{ width: spot(current) }} />
        <div aria-hidden="true" className="absolute left-0 right-0 top-[42px] h-px"
          style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.28) 0 2px, transparent 2px 10px)' }} />
        {stages.map((item, index) => (
          <span key={item.id} aria-hidden="true" style={{ left: spot(index) }}
            className="absolute top-[30px] -ml-[9px] h-[18px] w-[18px]">
            {index === current && <span className="jt-ring absolute inset-0 rounded-full border-2 border-e4n-symbol opacity-0" />}
            <span className={'jt-station flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 '
              + (index < current ? 'border-e4n-red bg-e4n-red text-white'
                : index === current ? 'border-e4n-symbol bg-e4n-black' : 'border-e4n-muted bg-e4n-black')}>
              {index < current && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
          </span>
        ))}
        <div aria-hidden="true" className="jt-train absolute top-0 -ml-6 h-9 w-12" style={{ left: spot(current) }}>
          <span className="jt-smoke absolute left-[6px] top-1 h-2 w-2 rounded-full bg-e4n-muted/70" />
          <span className="jt-smoke absolute left-[6px] top-1 h-2 w-2 rounded-full bg-e4n-muted/70" />
          <span className="jt-smoke absolute left-[6px] top-1 h-2 w-2 rounded-full bg-e4n-muted/70" />
          <svg viewBox="0 0 48 36" className="jt-body absolute inset-0 h-9 w-12">
            <rect x="3" y="12" width="28" height="15" rx="3" fill="#e30613" />
            <rect x="31" y="6" width="14" height="21" rx="3" fill="#b8040f" />
            <rect x="34" y="9" width="8" height="7" rx="1.5" fill="#f4f4f5" />
            <rect x="7" y="16" width="5" height="5" rx="1" fill="#f4f4f5" />
            <rect x="15" y="16" width="5" height="5" rx="1" fill="#f4f4f5" />
            <rect x="5" y="6" width="5" height="6" rx="1" fill="#71717a" />
            <circle cx="12" cy="29" r="4" fill="#18181b" stroke="#f4f4f5" strokeWidth="1.5" />
            <circle cx="26" cy="29" r="4" fill="#18181b" stroke="#f4f4f5" strokeWidth="1.5" />
            <circle cx="39" cy="29" r="4" fill="#18181b" stroke="#f4f4f5" strokeWidth="1.5" />
          </svg>
        </div>
      </div>
      <ol aria-label="Üyelik aşaması" className="grid grid-cols-5 text-center">
        {stages.map((item, index) => (
          <li key={item.id} aria-current={index === current ? 'step' : undefined}
            className={'px-0.5 text-[11px] leading-tight sm:text-xs ' + (index === current ? 'font-semibold text-e4n-white'
              : index < current ? 'font-medium text-e4n-white/80' : 'text-e4n-muted')}>
            {item.label}
          </li>
        ))}
      </ol>
    </div>
  );
}
