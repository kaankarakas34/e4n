import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, Menu, X } from 'lucide-react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { useAuthStore } from '../stores/authStore';
import { still } from '../shared/motion';
import logo from '../assets/e4n-logo.png';

type SubItem = { name: string; path: string; icon: string };
type Item = { name: string; path: string; children?: SubItem[] };

const MENU: Item[] = [
  { name: 'Nasıl Çalışır?', path: '/nasil-calisir', children: [
    { name: 'Nasıl Çalışır? (Genel)', path: '/nasil-calisir', icon: '11-pathway' },
    { name: 'E4N Nedir?', path: '/e4n-nedir', icon: '01-network' },
    { name: 'Kapalı Gruplar', path: '/kapali-gruplar', icon: '07-community' },
    { name: 'Shuffle', path: '/shuffle', icon: '06-continuity' },
    { name: 'Katılım İlkeleri', path: '/katilim-ilkeleri', icon: '10-trust' },
  ] },
  { name: 'Topluluklar', path: '/topluluklarimiz', children: [
    { name: 'Topluluklar ve Loncalar', path: '/topluluklarimiz', icon: '09-collaboration' },
    { name: 'İstanbul', path: '/networking/istanbul', icon: '04-intersection' },
    { name: 'Ankara', path: '/networking/ankara', icon: '02-connection' },
    { name: 'İzmir', path: '/networking/izmir', icon: '12-matching' },
  ] },
  { name: 'Etkinlikler', path: '/etkinlikler' },
  { name: 'Üyelik', path: '/uyelik' },
  { name: 'Rehber', path: '/is-agi-rehberi' },
];

const isActive = (item: Item, path: string) =>
  path === item.path || !!item.children?.some((child) => child.path === path) || (item.path === '/is-agi-rehberi' && path.startsWith('/blog'));

/* Geniş açılır menü: her sayfanın yanında marka sembolü. */
function Mega({ item, onPick }: { item: Item; onPick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (!still()) gsap.from(ref.current!.querySelectorAll('.mc'), { y: 18, opacity: 0, duration: 0.4, stagger: 0.05, ease: 'power3.out' });
  }, { dependencies: [item.name] });
  return (
    <div ref={ref} className="relative hidden overflow-hidden rounded-[32px] border border-[#292929] bg-[#0b0b0b] shadow-[0_30px_60px_rgba(0,0,0,0.6)] lg:block">
      <img src="/brand/b05-referral-flow.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-10 bottom-0 w-[460px] opacity-40" />
      <div className="relative mx-auto grid max-w-[1200px] grid-cols-[220px_1fr] gap-8 px-8 py-8">
        <p className="mc text-3xl font-black tracking-[-0.045em] text-white">{item.name}</p>
        <div className="grid grid-cols-3 gap-3">
          {item.children!.map((child) => (
            <Link key={child.path} to={child.path} onClick={onPick} className="mc flex min-h-[76px] items-center gap-4 rounded-2xl border border-[#292929] bg-[#111111] px-4 text-sm font-semibold text-white hover:border-[#D00000]">
              <img src={`/brand/${child.icon}-red.svg`} alt="" className="h-10 w-10 flex-none" />{child.name}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

function MobileMenu({ signedIn, onPick }: { signedIn: boolean; onPick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (!still()) gsap.from(ref.current!.querySelectorAll('.mi'), { x: -30, opacity: 0, duration: 0.5, stagger: 0.06, ease: 'power3.out' });
  });
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
  return (
    <div ref={ref} className="pointer-events-auto absolute inset-x-0 top-full h-[100vh] overflow-y-auto overflow-x-hidden bg-[#050505] px-6 pb-[140px] pt-4 lg:hidden">
      <img src="/brand/b06-network-hub.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -right-24 bottom-0 w-[420px] opacity-30" />
      <ul className="relative mx-auto max-w-xl">
        {MENU.map((item) => (
          <li key={item.path} className="mi border-b border-[#1c1c1c] py-2">
            <Link to={item.path} onClick={onPick} className="flex min-h-12 items-center justify-between text-3xl font-black tracking-[-0.04em] text-[#F5F5F5]">
              {item.name}<ArrowUpRight aria-hidden="true" className="h-6 w-6 flex-none text-[#E31B23]" />
            </Link>
            {item.children ? (
              <div className="flex flex-wrap gap-x-5">
                {item.children.slice(1).map((child) => <Link key={child.path} to={child.path} onClick={onPick} className="inline-flex min-h-11 items-center text-sm text-[#A1A1AA] hover:text-white">{child.name}</Link>)}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="mi relative mx-auto mt-6 flex max-w-xl flex-wrap gap-3">
        {signedIn ? (
          <Link to="/dashboard" onClick={onPick} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-[#D00000] px-6 text-sm font-bold text-white">Panelim</Link>
        ) : (
          <>
            <Link to="/auth/register" onClick={onPick} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-[#D00000] px-6 text-sm font-bold text-white">Üye Ol</Link>
            <Link to="/auth/login" onClick={onPick} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-[#3F3F46] px-6 text-sm font-semibold text-white">Giriş Yap</Link>
          </>
        )}
      </div>
    </div>
  );
}

/* Yüzen kapsül üst menü: kırmızı hap menüler arasında kayar, sayfa kaydırılınca çubuk daralır. */
export function PublicHeader() {
  const { pathname } = useLocation();
  const { user } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState<Item | null>(null);
  const [small, setSmall] = useState(false);
  const pill = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const onScroll = () => setSmall(window.scrollY > 30);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const close = () => {
    setWide(null);
    if (pill.current) gsap.to(pill.current, { opacity: 0, duration: 0.25 });
  };
  useEffect(() => { close(); setOpen(false); }, [pathname]);

  const show = (item: Item, element: HTMLElement) => {
    setWide(item.children ? item : null);
    const box = pill.current?.parentElement?.getBoundingClientRect();
    if (!box) return;
    const rect = element.getBoundingClientRect();
    gsap.to(pill.current, { x: rect.left - box.left, width: rect.width, opacity: 1, duration: still() ? 0 : 0.4, ease: 'power3.out' });
  };

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 py-3 font-[Inter]">
      <div
        className={`pointer-events-auto mx-auto transition-all duration-500 ${small ? 'max-w-[1080px]' : 'max-w-[1200px]'}`}
        onPointerLeave={close}
        onKeyDown={(event) => event.key === 'Escape' && close()}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
      >
        <div className={`flex items-center justify-between gap-3 rounded-full border border-[#292929] bg-[#111111]/95 pl-5 pr-2 shadow-[0_18px_50px_rgba(0,0,0,0.45)] transition-all duration-500 ${small ? 'h-[60px]' : 'h-[72px]'}`}>
          <Link to="/" aria-label="Event4Network ana sayfa" className="flex flex-none items-center gap-2.5">
            <img src={logo} alt="" className={small ? 'h-8 w-auto' : 'h-10 w-auto'} />
            <span aria-hidden="true" className="text-[15px] font-extrabold leading-[0.95] tracking-[-0.04em] text-[#F5F5F5]">event4<br />network</span>
          </Link>
          <nav aria-label="Ana menü" className="relative hidden items-stretch lg:flex">
            <span ref={pill} aria-hidden="true" className="absolute left-0 top-0 h-11 rounded-full bg-[#D00000] opacity-0" />
            {MENU.map((item) => (
              <div key={item.path} className="relative flex items-stretch whitespace-nowrap" onPointerEnter={(event: ReactPointerEvent<HTMLDivElement>) => show(item, event.currentTarget)}>
                <Link
                  to={item.path}
                  onClick={close}
                  onFocus={(event) => show(item, event.currentTarget.parentElement!)}
                  aria-current={pathname === item.path ? 'page' : undefined}
                  className={`relative z-10 inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-white xl:px-4 ${isActive(item, pathname) ? 'bg-white/10' : ''}`}
                >
                  {item.name}{item.children ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-60" /> : null}
                </Link>
              </div>
            ))}
          </nav>
          <div className="hidden items-center gap-1 lg:flex">
            {user ? (
              <Link to="/dashboard" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-[#F5F5F5] px-5 text-sm font-bold text-[#050505]">Panelim</Link>
            ) : (
              <>
                <Link to="/auth/login" className="inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm font-semibold text-[#F5F5F5] hover:text-[#E31B23]">Giriş Yap</Link>
                <Link to="/auth/register" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-[#F5F5F5] px-5 text-sm font-bold text-[#050505]">Üye Ol</Link>
              </>
            )}
          </div>
          <button type="button" aria-expanded={open} aria-label={open ? 'Menüyü kapat' : 'Menüyü aç'} onClick={() => setOpen(!open)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-[#F5F5F5] lg:hidden">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {wide ? <div className="pt-2"><Mega item={wide} onPick={close} /></div> : null}
      </div>
      {open ? <MobileMenu signedIn={!!user} onPick={() => setOpen(false)} /> : null}
    </header>
  );
}
