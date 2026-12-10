/* Panel hareketleri (GSAP). Kurallar: yazıların metni değişmez, "animasyonları azalt" açıksa hiçbir şey oynamaz. */
import { cloneElement, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';

gsap.registerPlugin(useGSAP, DrawSVGPlugin, MotionPathPlugin, ScrambleTextPlugin);

export const still = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const words = (node: ReactNode): ReactNode => {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node).split(/(\s+)/).map((part, index) => !part.trim() ? part : (
      <span key={index} className="e4n-wordbox"><span className="e4n-word">{part}</span></span>
    ));
  }
  if (Array.isArray(node)) return node.map((child, index) => <span key={index} className="contents">{words(child)}</span>);
  if (isValidElement<{ children?: ReactNode }>(node)) return cloneElement(node, undefined, words(node.props.children));
  return node;
};

/* Başlıklar: kelimeler aşağıdan yükselir. blur: açıklama yazıları bulanıktan netleşir. */
export function Reveal({ children, blur, play }: { children: ReactNode; blur?: boolean; play?: unknown }) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    if (still()) return;
    const targets = ref.current!.querySelectorAll('.e4n-word');
    if (!targets.length) return;
    gsap.from(targets, blur
      ? { opacity: 0, filter: 'blur(10px)', y: 10, duration: 0.7, stagger: 0.025, ease: 'power3.out', clearProps: 'all' }
      : { yPercent: 115, duration: 0.8, stagger: 0.07, ease: 'power4.out', clearProps: 'all' });
  }, { dependencies: [play], revertOnUpdate: true });
  return <span ref={ref}>{words(children)}</span>;
}

/* Sayaç: 0'dan hedefe sayar. "5+" gibi değerlerde ek korunur; sayı olmayan yazılar olduğu gibi kalır. */
export function CountUp({ value }: { value: ReactNode }) {
  const match = typeof value === 'number' ? [String(value), String(value), ''] : typeof value === 'string' ? /^(\d+)(\+?)$/.exec(value) : null;
  const target = match ? Number(match[1]) : null;
  const [shown, setShown] = useState(() => (still() || target === null ? target : 0));
  useEffect(() => {
    if (target === null || still()) { setShown(target); return; }
    const box = { v: 0 };
    const tween = gsap.to(box, { v: target, duration: 1.1, ease: 'power3.out', onUpdate: () => setShown(Math.round(box.v)) });
    return () => { tween.kill(); };
  }, [target]);
  if (!match) return <>{value}</>;
  return <>{shown}{match[2]}</>;
}

/* Şifre çözülür gibi beliren ad (yeni üyeler). */
export function Scramble({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    if (still()) return;
    const node = ref.current!.firstElementChild as HTMLElement;
    gsap.fromTo(node, { opacity: 1 }, { duration: 1.3, scrambleText: { text, chars: 'upperAndLowerCase', speed: 0.5 } });
  }, { dependencies: [text], revertOnUpdate: true });
  // key: metin değişince React düğümü yeniden kurar, eklentinin yazdığı eski metin kalmaz.
  return <span ref={ref}><span key={text}>{text}</span></span>;
}

/* El çizimi alt çizgi. */
export function Underline({ children }: { children: ReactNode }) {
  const ref = useRef<SVGPathElement>(null);
  useGSAP(() => { if (!still()) gsap.from(ref.current, { drawSVG: '0%', duration: 1, delay: 0.4, ease: 'power2.inOut' }); });
  return (
    <span className="relative inline-block">
      {children}
      <svg aria-hidden="true" viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-2.5 w-full">
        <path ref={ref} d="M3 8 C50 2 100 2 125 6 S180 10 197 4" fill="none" stroke="#E31B23" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/* Yükleniyor: yolda ilerleyen nokta ve altında iskelet satırlar. Yazı ekran okuyucu için kalır. */
export function Loading({ label = 'Yükleniyor...', rows = 3 }: { label?: string; rows?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (still()) return;
    const path = ref.current!.querySelector('path');
    if (path && 'getTotalLength' in path) {
      gsap.to(ref.current!.querySelector('circle'), { motionPath: { path, align: path, alignOrigin: [0.5, 0.5] }, duration: 1.8, repeat: -1, ease: 'power1.inOut' });
    }
    gsap.fromTo(ref.current!.querySelectorAll('.e4n-skeleton'), { opacity: 0.35 }, { opacity: 1, duration: 0.6, repeat: -1, yoyo: true, stagger: 0.12 });
  }, { scope: ref });
  return (
    <div ref={ref} role="status" className="space-y-3 py-2">
      <div className="flex items-center gap-4">
        <svg aria-hidden="true" viewBox="0 0 120 32" className="h-8 w-28 shrink-0">
          <path d="M6 26 H34 Q42 26 42 18 V14 Q42 6 50 6 H70 Q78 6 78 14 Q78 20 86 20 H114" fill="none" stroke="#3F3F46" strokeWidth="2.5" />
          <circle cx="6" cy="26" r="5" fill="#E31B23" />
        </svg>
        <span className="text-sm text-e4n-muted">{label}</span>
      </div>
      {Array.from({ length: rows }, (_, index) => <div key={index} aria-hidden="true" className="e4n-skeleton h-12 rounded-lg bg-e4n-elevated" />)}
    </div>
  );
}

/* Kayan şerit (süs; ekran okuyucu atlar). */
export function Marquee({ items }: { items: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => { if (!still()) gsap.to(ref.current, { xPercent: -50, duration: 24, ease: 'none', repeat: -1 }); });
  return (
    <div aria-hidden="true" className="overflow-hidden py-3">
      <div ref={ref} className="flex w-max whitespace-nowrap font-display text-2xl font-black uppercase tracking-tight text-e4n-white">
        {[0, 1].map(copy => (
          <span key={copy} className="flex shrink-0">
            {[...items, ...items].map((item, index) => <span key={index} className="pr-5">{item} <b className="pl-4 text-e4n-symbol">•</b></span>)}
          </span>
        ))}
      </div>
    </div>
  );
}

/* Halka gösterge. */
export function Ring({ value, max }: { value: number; max: number }) {
  const ref = useRef<SVGCircleElement>(null);
  const percent = Math.max(0, Math.min(100, (value / max) * 100));
  useGSAP(() => {
    gsap.fromTo(ref.current, { drawSVG: '0%' }, { drawSVG: `${percent}%`, duration: still() ? 0 : 1.4, ease: 'power3.inOut' });
  }, { dependencies: [percent], revertOnUpdate: true });
  return (
    <div role="img" aria-label={`${max} koltuğun ${value} tanesi dolu`} className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r="50" fill="none" stroke="#292929" strokeWidth="12" />
        <circle ref={ref} cx="60" cy="60" r="50" fill="none" stroke="#E31B23" strokeWidth="12" strokeLinecap={percent ? 'round' : 'butt'} />
      </svg>
      <p aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
        <b className="text-3xl font-black text-e4n-white"><CountUp value={value} /></b>
        <span className="text-xs text-e4n-muted">/ {max}</span>
      </p>
    </div>
  );
}

/* İmleç hareketleri tek yerden dinlenir: mıknatıs düğme, imleçten dolan düğme, eğilen kart. */
export function useMotionLayer() {
  useEffect(() => {
    if (still() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const touched = new Set<HTMLElement>();
    const find = (event: Event) => (event.target as Element).closest?.<HTMLElement>('[data-fx]') ?? null;
    const has = (element: HTMLElement, name: string) => element.dataset.fx!.split(' ').includes(name);
    const place = (element: HTMLElement, event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      const x = event.clientX - box.left, y = event.clientY - box.top;
      element.style.setProperty('--fx-x', `${x}px`);
      element.style.setProperty('--fx-y', `${y}px`);
      return { box, x, y };
    };
    const move = (event: PointerEvent) => {
      const element = find(event);
      if (!element) return;
      touched.add(element);
      const { box, x, y } = place(element, event);
      if (has(element, 'magnet')) gsap.to(element, { x: (x - box.width / 2) * 0.18, y: (y - box.height / 2) * 0.3, duration: 0.4, ease: 'power3.out' });
      if (has(element, 'tilt')) gsap.to(element, { rotateY: (x / box.width - 0.5) * 7, rotateX: (0.5 - y / box.height) * 7, transformPerspective: 800, duration: 0.4 });
    };
    const over = (event: PointerEvent) => {
      const element = find(event);
      if (!element || element.contains(event.relatedTarget as Node | null)) return;
      touched.add(element);
      place(element, event);
      if (has(element, 'fill')) gsap.to(element, { '--fx-r': '340px', duration: 0.55, ease: 'power2.out' });
    };
    const out = (event: PointerEvent) => {
      const element = find(event);
      if (!element || element.contains(event.relatedTarget as Node | null)) return;
      if (has(element, 'fill')) gsap.to(element, { '--fx-r': '0px', duration: 0.35 });
      if (has(element, 'magnet')) gsap.to(element, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1,0.35)' });
      if (has(element, 'tilt')) gsap.to(element, { rotateX: 0, rotateY: 0, duration: 0.6, ease: 'power3.out' });
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      touched.forEach(element => gsap.set(element, { clearProps: 'transform' }));
    };
  }, []);
}
