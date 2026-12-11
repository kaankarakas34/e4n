/* Ana sayfanın hareketli parçaları: 35 koltuklu masa, shuffle gösterimi, video ve arka plan sembolleri. */
import { useRef, useState } from 'react';
import { Play, Shuffle } from 'lucide-react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Flip } from 'gsap/Flip';
import { still } from '../shared/motion';
import { alreadyShown } from '../boot';
import poster from '../assets/seo/biz_kimiz_network.webp';

gsap.registerPlugin(useGSAP, Flip);

/* Marka sembolleri arka planda. Temel sınıflar mobil, lg: sınıfları masaüstü boyutu ve yeridir. */
export function Decor({ src, className, drift = 40 }: { src: string; className: string; drift?: number }) {
  return <img src={`/brand/${src}.svg`} alt="" aria-hidden="true" loading="lazy" data-drift={drift} className={`decor pointer-events-none absolute -z-10 max-w-none select-none ${className}`} />;
}

/* Temsili meslek dağılımı; gerçek bir grubun üyeleri değildir. */
const JOBS = ['Avukat', 'Mimar', 'Mali müşavir', 'Sigortacı', 'Yazılımcı', 'Reklam ajansı', 'Gayrimenkul', 'İç mimar', 'Lojistik', 'Matbaa',
  'Etkinlik', 'Fotoğrafçı', 'İnsan kaynakları', 'Danışman', 'Turizm', 'Mobilya', 'Güvenlik', 'Temizlik', 'Gıda', 'Tekstil',
  'Enerji', 'Otomotiv', 'Sağlık', 'Eğitim', 'Çevirmen', 'Marka tescil', 'Dış ticaret', 'Elektrik', 'Peyzaj', 'Kurumsal hediye',
  'Telekom', 'Video prodüksiyon', 'Finans', 'Web tasarım', 'Organizasyon'];

export function SeatTable() {
  const [pick, setPick] = useState(0);
  const [touched, setTouched] = useState(false);
  const stop = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    if (still()) return;
    if (!alreadyShown(root.current)) gsap.from('.seat', { scale: 0, opacity: 0, duration: 0.5, delay: 0.5, stagger: 0.035, ease: 'back.out(2.5)' });
    // Ziyaretçi seçim yapana kadar koltuklar sırayla tanıtılır.
    const timer = window.setInterval(() => { if (!stop.current) setPick((p) => (p + 1) % JOBS.length); }, 2200);
    return () => window.clearInterval(timer);
  }, { scope: root });

  useGSAP(() => {
    if (!still()) gsap.fromTo('.chosen', { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.45, ease: 'power4.out' });
  }, { scope: root, dependencies: [pick] });

  const choose = (i: number) => { stop.current = true; setTouched(true); setPick(i); };
  return (
    <div ref={root} className="mx-auto w-full max-w-[520px]">
      <div className="relative aspect-square">
        <div aria-hidden="true" className="absolute inset-[15%] rounded-full border border-[#292929] bg-[radial-gradient(circle,#161616,#0A0A0A_70%)]" />
        {JOBS.map((job, i) => {
          const angle = (i / JOBS.length) * Math.PI * 2 - Math.PI / 2;
          const on = i === pick;
          return (
            <button key={job} type="button" onClick={() => choose(i)} onPointerEnter={() => choose(i)} aria-label={`${job} koltuğu`} aria-pressed={on}
              className="seat absolute grid h-[8%] w-[8%] -translate-x-1/2 -translate-y-1/2 place-items-center"
              style={{ left: `${(50 + 45 * Math.cos(angle)).toFixed(3)}%`, top: `${(50 + 45 * Math.sin(angle)).toFixed(3)}%` }}>
              <span className={`block rounded-full transition-all duration-300 ${on ? 'h-full w-full bg-[#E31B23] shadow-[0_0_0_6px_rgba(227,27,35,0.22)]' : 'h-[55%] w-[55%] bg-[#F5F5F5]'}`} />
            </button>
          );
        })}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center" aria-live={touched ? 'polite' : 'off'}>
          <p className="text-[13px] text-[#A1A1AA]">Bu masada</p>
          <p className="chosen mt-1 max-w-[62%] text-[clamp(26px,4.4vw,40px)] font-black leading-[1.02] tracking-[-0.045em]">{JOBS[pick]}</p>
          <p className="mt-2 text-[13px] text-[#A1A1AA]">koltuğu tek kişilik.</p>
        </div>
      </div>
      <p className="mt-3 text-center text-[12px] text-[#8A8A93]">Temsili bir grup. Bir koltuğa dokunun.</p>
    </div>
  );
}

const mix = (order: number[]) => {
  const next = [...order];
  for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
  return next;
};

export function Shuffler() {
  const [order, setOrder] = useState(() => Array.from({ length: 36 }, (_, i) => i));
  const root = useRef<HTMLDivElement>(null);
  const state = useRef<ReturnType<typeof Flip.getState> | null>(null);
  const run = () => { state.current = Flip.getState(root.current!.querySelectorAll('[data-flip-id]')); setOrder(mix); };
  useGSAP(() => {
    if (state.current) Flip.from(state.current, { targets: root.current!.querySelectorAll('[data-flip-id]'), duration: still() ? 0 : 0.9, ease: 'power3.inOut', stagger: 0.008, absolute: true });
  }, { dependencies: [order] });
  return (
    <div>
      <div ref={root} aria-hidden="true" className="grid grid-cols-3 gap-2 sm:gap-4">
        {['A', 'B', 'C'].map((name, group) => (
          <div key={name} className="rounded-[18px] border border-[#292929] bg-[#111111] p-3 sm:rounded-[24px] sm:p-5">
            <p className="text-sm font-semibold text-[#A1A1AA]">Grup {name}</p>
            <div className="mt-3 grid grid-cols-3 justify-items-center gap-2 sm:mt-4 sm:grid-cols-4 sm:gap-3">
              {order.slice(group * 12, group * 12 + 12).map((id) => <span key={id} data-flip-id={id} className={`h-5 w-5 rounded-full sm:h-8 sm:w-8 ${id < 12 ? 'bg-[#E31B23]' : 'bg-[#F5F5F5]'}`} />)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" onClick={run} className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-[#D00000] px-7 text-[15px] font-semibold text-white"><Shuffle aria-hidden="true" className="h-4 w-4" />Shuffle yap</button>
        <p className="max-w-md text-sm text-[#A1A1AA]">Kırmızılar ilk döneminizde tanıdıklarınız. Dağılsalar da ilişkiniz sizinle kalır.</p>
      </div>
    </div>
  );
}

/* Video ancak oynat düğmesine basılınca yüklenir. */
export function IntroVideo() {
  const [play, setPlay] = useState(false);
  const box = 'mt-10 block aspect-[4/5] w-full overflow-hidden rounded-[28px] sm:aspect-[16/9]';
  if (play) {
    return <iframe className={`${box} border-0`} src="https://www.youtube-nocookie.com/embed/YxytUnNFJJE?autoplay=1" title="Event4Network (E4N) tanıtım videosu" allow="autoplay; encrypted-media; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />;
  }
  return (
    <button type="button" onClick={() => setPlay(true)} className={`${box} photo group relative`} aria-label="Event4Network tanıtım videosunu oynat">
      <img src={poster} alt="" width={1024} height={1024} loading="lazy" className="h-full w-full object-cover object-[50%_45%]" />
      <span aria-hidden="true" className="absolute inset-0 bg-black/55 transition-colors duration-300 group-hover:bg-black/40" />
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-5">
        <span className="relative grid h-24 w-24 place-items-center sm:h-28 sm:w-28">
          <span aria-hidden="true" className="ring-pulse absolute inset-0 rounded-full border-2 border-white" />
          <span aria-hidden="true" className="ring-pulse absolute inset-0 rounded-full border-2 border-white" />
          <span className="relative grid h-full w-full place-items-center rounded-full bg-[#D00000] shadow-[0_18px_60px_rgba(208,0,0,0.65)] transition-transform duration-300 group-hover:scale-110">
            <Play aria-hidden="true" className="ml-1.5 h-10 w-10 fill-white text-white" />
          </span>
        </span>
        <span className="rounded-full bg-[#fff] px-6 py-3 text-[15px] font-bold text-[#050505]">Videoyu izle</span>
      </span>
    </button>
  );
}
