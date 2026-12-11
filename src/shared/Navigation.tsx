import { NotificationList } from '../components/NotificationList';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { useAuthStore } from '../stores/authStore';
import { Logo } from './Logo';
import { Button } from './Button';
import { ClipboardList,
  ChevronDown,
  ChevronLeft,
  Home,
  Users,
  User,
  Menu,
  X,
  LogOut,
  Briefcase,
  Bell,
  MessageCircle,
  Zap,
  CreditCard,
} from 'lucide-react';
import { useNotificationStore } from '../stores/notificationStore';
import { useEffect } from 'react';
import { api } from '../api/api';
import { introPending } from '../utils/introGate';
import { adminMenu } from '../data/adminMenu';

gsap.registerPlugin(useGSAP);
const NAV_OPEN = 240, NAV_CLOSED = 76;
const stored = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
};
const store = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* depolama kapalıysa tercih hatırlanmaz */ }
};

export function Navigation({ showMemberActivities }: { showMemberActivities: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Masaüstü menüsü daraltılabilir; genişlik GSAP ile akar, tercih tarayıcıda saklanır.
  const navRef = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(() => stored<boolean>('e4n-nav-collapsed', false) === true);
  const [closed, setClosed] = useState<string[]>(() => stored<string[]>('e4n-nav-closed', []));
  const toggleNav = () => { store('e4n-nav-collapsed', !collapsed); setCollapsed(!collapsed); };
  const toggleGroup = (title: string) => {
    const next = closed.includes(title) ? closed.filter(item => item !== title) : [...closed, title];
    store('e4n-nav-closed', next);
    setClosed(next);
  };

  const baseMemberNavigation = [
    { name: 'Dashboard', href: '/dashboard', icon: Home },
  ];

  // Tanışma onaylanmadan "Üyelik İşlemleri" gösterilmez. Durum okunana kadar da gizli kalır.
  const [membershipOpen, setMembershipOpen] = useState(false);
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let current = true;
    api.getMembershipOffer()
      .then(state => { if (current) setMembershipOpen(!(state.mode === 'offer' && introPending(state))); })
      .catch(() => { if (current) setMembershipOpen(true); });
    return () => { current = false; };
  }, [userId, location.pathname]);

  const first = useRef(true);
  useGSAP(() => {
    const nav = navRef.current;
    const shell = nav?.parentElement;
    if (!nav || !shell) return;
    const still = first.current || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    first.current = false;
    const d = still ? 0 : 0.45;
    gsap.to(shell, { '--nav-w': `${collapsed ? NAV_CLOSED : NAV_OPEN}px`, duration: d, ease: 'power3.inOut' });
    // Yalnız saydamlık değişir; bağlantı adları ekran okuyucuda kalır.
    gsap.to(nav.querySelectorAll('[data-desktop] .nav-label'), {
      opacity: collapsed ? 0 : 1, x: collapsed ? -8 : 0, duration: d * 0.6, delay: collapsed ? 0 : d * 0.35, stagger: still ? 0 : 0.012,
    });
    gsap.to(nav.querySelector('.nav-arrow'), { rotate: collapsed ? 180 : 0, duration: d });
  }, { dependencies: [collapsed, user?.role, membershipOpen, showMemberActivities, closed] });

  const commonNavigation = [
    ...(showMemberActivities ? [{ name: 'Aktiviteler', href: '/activities', icon: Zap }] : []),
    ...(showMemberActivities && user?.role !== 'ADMIN' ? [{ name: 'Formlarım', href: '/my-forms', icon: ClipboardList }] : []),
    ...(membershipOpen ? [{ name: 'Üyelik İşlemleri', href: '/membership', icon: CreditCard }] : []),
  ];

  let navigation = [];

  const isPresident = user?.role === 'PRESIDENT' || user?.role === 'VICE_PRESIDENT';
  const isAdmin = user?.role === 'ADMIN';

  // Separate links for clarity
  const groupsLink = { name: 'Gruplar', href: '/chapter-management', icon: Users };
  const managementLink = { name: 'Grup Yönetimi', href: '/group-management', icon: Briefcase };

  if (isAdmin) {
    navigation = [...baseMemberNavigation];
  } else {
    // Start with base (Dashboard)
    navigation = [...baseMemberNavigation];

    // Add Management link for Presidents/VPs
    if (isPresident) {
      navigation.push(managementLink);
    }

    if (showMemberActivities) {
      navigation.push(groupsLink);
    }

    // Add remaining common items
    navigation.push(...commonNavigation);
  }

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/auth/login');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const isActive = (path: string) => {
    return location.pathname === path;
  };

  const itemClass = (href: string) => 'relative flex min-h-10 items-center gap-3 whitespace-nowrap rounded-xl px-[18px] text-sm transition-colors '
    + 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-e4n-white '
    + (isActive(href)
      ? 'font-semibold text-e4n-white before:absolute before:-left-3 before:inset-y-1 before:w-[5px] before:rounded-r-md before:bg-e4n-red [&>svg]:text-e4n-symbol'
      : 'text-e4n-muted hover:bg-e4n-elevated hover:text-e4n-white');
  const label = (text: string) => <span className="nav-label min-w-0"><span className="e4n-roll"><span>{text}</span></span></span>;
  const adminGroupsNav = (onClick?: () => void, rail = false) => isAdmin && adminMenu.map(group => {
    // Daraltılmış menüde bütün simgeler görünür; açık sayfanın grubu kapanmaz.
    const open = rail || !closed.includes(group.title) || group.items.some(item => isActive(item.to));
    return (
      <div key={group.title}>
        {rail ? <div aria-hidden="true" className="mx-3 my-2 h-px bg-e4n-border" /> : (
          <button type="button" aria-expanded={open} onClick={() => toggleGroup(group.title)}
            className="flex min-h-10 w-full items-end justify-between gap-2 px-[18px] pb-1 pt-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-e4n-muted hover:text-e4n-white">
            <span className="nav-label">{group.title}</span>
            <ChevronDown className={'h-3.5 w-3.5 shrink-0 transition-transform duration-300 ' + (open ? '' : '-rotate-90')} />
          </button>
        )}
        <div className={'-mx-3 grid transition-all duration-300 ' + (open ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr]')}>
          <div className="space-y-0.5 overflow-hidden px-3">
            {group.items.map(({ title, to, icon: Icon }) => (
              <Link key={to} to={to} onClick={onClick} title={title} className={itemClass(to)} aria-current={isActive(to) ? 'page' : undefined}>
                <Icon className="h-4 w-4 shrink-0" />{label(title)}
              </Link>
            ))}
          </div>
        </div>
      </div>
    );
  });
  const brand = (
    <Link to="/dashboard" className="flex items-center gap-2.5 overflow-hidden" aria-label="Event4Network ana sayfa">
      <span className="shrink-0"><Logo variant="icon" /></span>
      <span aria-hidden="true" className="nav-label whitespace-nowrap max-md:!transform-none max-md:!opacity-100 font-display text-sm font-extrabold leading-[0.95] tracking-[-0.04em] text-e4n-white">
        event4<br />network
      </span>
    </Link>
  );

  return (
    <nav ref={navRef} className="border-b border-e4n-border bg-e4n-surface text-e4n-white md:fixed md:inset-y-3 md:left-3 md:z-40 md:flex md:w-[var(--nav-w,240px)] md:flex-col md:rounded-[26px] md:border-b-0">
      <div data-desktop className="flex h-16 items-center justify-between px-4 md:h-20 md:px-5">
        {brand}
        <div className="flex items-center gap-1 md:hidden">
          <NotificationBell />
          <button type="button" aria-expanded={isMobileMenuOpen} onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-e4n-muted hover:bg-e4n-elevated">
            <span className="sr-only">Open main menu</span>
            {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      <div data-desktop className="hidden md:flex md:min-h-0 md:flex-1 md:flex-col md:pb-4">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 [scrollbar-width:none]">
        <p className="nav-label whitespace-nowrap px-[18px] pb-2 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-e4n-muted">
          {isAdmin ? 'Yönetim' : 'Üye alanı'}
        </p>
        <div className="space-y-1">
          {navigation.map(({ name, href, icon: Icon }) => (
            <Link key={name} to={href} title={collapsed ? name : undefined} className={itemClass(href)} aria-current={isActive(href) ? 'page' : undefined}>
              <Icon className="h-4 w-4 shrink-0" />{label(name)}
            </Link>
          ))}
          {user && (
            <Link to="/messages" title={collapsed ? 'Mesajlar' : undefined} className={itemClass('/messages')}>
              <MessageCircle className="h-4 w-4 shrink-0" />{label('Mesajlar')}
            </Link>
          )}
        </div>
        {adminGroupsNav(undefined, collapsed)}
        </div>
        <div className="mx-3 border-t border-e4n-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <Link to="/profile" title={collapsed ? 'Profil' : undefined} className="flex min-w-0 items-center gap-3 overflow-hidden rounded-xl p-2 hover:bg-e4n-elevated">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-e4n-elevated">
                <User className="h-4 w-4" />
              </span>
              <span className="nav-label min-w-0">
                <span className="block truncate text-sm font-medium">{user?.name}</span>
                <span className="block truncate text-xs text-e4n-muted">{user?.profession}</span>
              </span>
            </Link>
          </div>
          <div className={'mt-1 flex items-center px-1 ' + (collapsed ? 'flex-col' : 'justify-between')}>
            <NotificationBell up />
            <button type="button" onClick={handleLogout} title={collapsed ? 'Çıkış' : undefined} className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-sm text-e4n-muted hover:text-e4n-white">
              <LogOut className="h-4 w-4" /><span className={collapsed ? 'sr-only' : ''}>Çıkış</span>
            </button>
          </div>
          <button type="button" onClick={toggleNav} aria-expanded={!collapsed} title={collapsed ? 'Menüyü genişlet' : undefined}
            className="flex min-h-11 w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-xl px-[18px] text-sm text-e4n-muted hover:bg-e4n-elevated hover:text-e4n-white">
            <ChevronLeft className="nav-arrow h-4 w-4 shrink-0" />{label(collapsed ? 'Menüyü genişlet' : 'Menüyü daralt')}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {isMobileMenuOpen && (
        <div className="md:hidden">
          <div className="space-y-1 px-2 pb-3 pt-2">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`
                    flex items-center px-3 py-2 rounded-md text-base font-medium
                    ${isActive(item.href)
                      ? 'border-l-2 border-e4n-red bg-e4n-red/10 text-e4n-white'
                      : 'text-e4n-muted hover:bg-e4n-elevated hover:text-e4n-white'
                    }
                    transition-colors duration-200
                  `}
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  <Icon className="h-5 w-5 mr-3" />
                  {item.name}
                </Link>
              );
            })}

            {adminGroupsNav(() => setIsMobileMenuOpen(false))}

            <div className="border-t border-e4n-border pt-4 pb-3">
              <Link to="/profile" onClick={() => setIsMobileMenuOpen(false)} className="mb-3 flex items-center px-3">
                <div className="h-10 w-10 rounded-full bg-e4n-elevated flex items-center justify-center">
                  <User className="h-5 w-5 text-white" />
                </div>
                <div className="ml-3">
                  <p className="text-base font-medium text-e4n-white">
                    {user?.name}
                  </p>
                  <p className="text-sm text-e4n-muted">
                    {user?.profession}
                  </p>
                </div>
              </Link>
              <Link to="/messages" onClick={() => setIsMobileMenuOpen(false)} className="flex min-h-11 items-center px-3 text-sm text-e4n-muted">
                <MessageCircle className="mr-3 h-5 w-5" />Mesajlar
              </Link>
              <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center px-3 text-sm text-e4n-muted">
                <LogOut className="mr-3 h-5 w-5" />Çıkış
              </button>

            </div>
          </div>
        </div>
      )}
    </nav>
  );
}

function NotificationBell({ up = false }: { up?: boolean }) {
  const { unreadCount, fetchNotifications } = useNotificationStore();
  const { user } = useAuthStore();
  const { key } = useLocation();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => { setIsOpen(false); }, [key]);

  useEffect(() => {
    if (user?.id) fetchNotifications(user.id);
  }, [user, fetchNotifications]);

  return (
    <div className="relative">
      <button
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen && user?.id) void fetchNotifications(user.id);
        }}
        aria-label="Bildirimler" aria-expanded={isOpen}
        className="relative flex h-11 w-11 items-center justify-center rounded-md text-e4n-muted hover:text-e4n-white"
      >
        <Bell className="h-6 w-6" />
        {unreadCount > 0 && (
          <span className="absolute top-0 right-0 block h-2 w-2 rounded-full ring-2 ring-e4n-surface bg-e4n-symbol" />
        )}
      </button>

      {isOpen && (
        <div className={'e4n-toast fixed inset-x-3 top-14 z-50 rounded-md bg-white py-1 text-gray-900 shadow-lg ring-1 ring-black ring-opacity-5 md:absolute md:inset-x-auto md:left-0 md:w-80 '
          + (up ? 'md:bottom-full md:top-auto md:mb-2' : 'md:top-full md:mt-2')}>
          <div className="px-4 py-2 border-b border-gray-100 flex justify-between items-center">
            <span className="text-sm font-semibold text-gray-700">Bildirimler</span>
            {unreadCount > 0 && <span className="text-xs text-red-500">{unreadCount} yeni</span>}
          </div>
          <NotificationList />
        </div>
      )}
    </div>
  );
}
