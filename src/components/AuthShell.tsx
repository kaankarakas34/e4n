import { Suspense } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Logo } from '../shared/Logo';

/** Giriş, üyelik ve şifre ekranlarının ortak marka çerçevesi. */
export function AuthShell() {
  return (
    <div className="e4n-public e4n-auth relative min-h-screen font-[Inter] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative isolate hidden overflow-hidden border-r border-[#292929] bg-[#0A0A0A] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <img src="/brand/g06-network-35.svg" alt="" className="pointer-events-none absolute -right-44 -top-40 -z-10 w-[420px] max-w-none opacity-40" />
        <img src="/brand/g03-interlocking-routes.svg" alt="" className="pointer-events-none absolute -bottom-40 -left-44 -z-10 w-[460px] max-w-none opacity-30" />
        <Link to="/" aria-label="Ana sayfa" className="self-start rounded-md"><Logo /></Link>
        <div>
          <p className="text-[clamp(30px,2.9vw,48px)] font-black leading-[1] tracking-[-0.045em] text-[#F5F5F5]">
            Profesyonel Ağınızı<br /><span className="text-[#E31B23]">Geleceğe Taşıyın</span>
          </p>
          <p className="mt-5 max-w-md text-base leading-relaxed text-[#A1A1AA]">
            E4N modeli ile işinizi büyütün, referanslarınızı yönetin ve global bir ağın parçası olun. Başarıya giden yolda yanınızdayız.
          </p>
        </div>
        <p className="text-sm text-[#8B8B94]">© 2026 Event 4 Network · Tüm hakları saklıdır.</p>
      </aside>

      <div className="relative isolate min-w-0 overflow-hidden">
        <img src="/brand/g04-four-way.svg" alt="" className="pointer-events-none absolute -right-14 top-2 -z-10 w-[150px] max-w-none opacity-30 lg:-right-24 lg:top-10 lg:w-[300px]" />
        <header className="px-4 pt-5 lg:hidden">
          <Link to="/" aria-label="Ana sayfa" className="inline-block rounded-md"><Logo /></Link>
        </header>
        <div data-auth-body><Suspense fallback={<div role="status" aria-label="Yükleniyor" className="min-h-screen" />}><Outlet /></Suspense></div>
      </div>
    </div>
  );
}
