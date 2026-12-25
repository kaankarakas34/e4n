import { companyRequirement, professionRule, professionExample, memberEffort, meetingSupport, scoringActivities, absenceRule, paymentGate, noGuarantee, clubBenefits, joinSteps } from '../data/clubContent';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { SEO } from '../components/SEO';
import { api } from '../api/api';
import { NextMeetings, useMeetings } from '../components/MeetingCalendar';
import { Decor, IntroVideo, SeatTable, Shuffler } from '../components/LandingParts';
import { still } from '../shared/motion';
import { alreadyShown } from '../boot';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { ArrowRight, ArrowUpRight, Calendar, Plus, Users } from 'lucide-react';

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

const wrap = 'mx-auto w-full max-w-[1200px] px-5 sm:px-8';
const h2 = 'split font-black leading-[0.98] tracking-[-0.045em] text-[clamp(34px,5.4vw,68px)]';
const primary = 'inline-flex min-h-[52px] items-center gap-2 rounded-full bg-[#D00000] px-7 text-[15px] font-semibold text-white transition-transform hover:-translate-y-0.5 active:translate-y-0';
const ghost = 'inline-flex min-h-[52px] items-center gap-2 rounded-full border border-[#3F3F46] px-7 text-[15px] font-semibold hover:border-white';
const textLink = 'mt-6 inline-flex min-h-11 items-center gap-2 font-semibold underline decoration-[#D00000] decoration-2 underline-offset-4';

const WAYS = [
  { title: 'Açık loncalar', text: 'Sektörünüze veya ilgilendiğiniz iş alanına göre WhatsApp topluluklarına katılın. Gelişmeleri takip edin, bilgi paylaşın ve yeni profesyonellerle tanışın.', tag: 'Loncaları keşfedin', path: '/topluluklarimiz', icon: '09-collaboration' },
  { title: 'Açık etkinlikler', text: 'Networking buluşmaları, eğitimler ve konuşmacı oturumlarıyla E4N çevresini tanıyın. Her etkinliğin katılım ve bilet koşullarını kendi sayfasından inceleyin.', tag: 'Etkinliklere bakın', path: '/etkinlikler', icon: '08-opportunity' },
  { title: 'Kapalı gruplar', text: '35 kişilik yapı içinde düzenli olarak bir araya gelin. Grup kabulü; üyelik durumunuz, hizmet uyumu, kontenjan ve başkan görüşmesiyle değerlendirilir.', tag: 'Grupları inceleyin', path: '/kapali-gruplar', icon: '07-community' },
];
const BENEFIT_ICONS = ['07-community', '06-continuity', '09-collaboration', '02-connection', '04-intersection', '01-network', '10-trust', '11-pathway'];
const ROLES = ['Şirket sahipleri', 'Kurucu ortaklar', 'Üst düzey yöneticiler', 'C-Level liderler', 'İş geliştirme karar vericileri', 'Nitelikli iş ortaklığı arayanlar'];

interface EventItem {
  id: string;
  title: string;
  start_at: string;
  is_online?: boolean;
  location?: string;
  summary?: string;
  is_public?: boolean;
  status?: string;
}

export function LandingPage() {
  const navigate = useNavigate();
  const [showFloater, setShowFloater] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const root = useRef<HTMLDivElement>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const { meetings, state: meetingsState } = useMeetings();

  useEffect(() => {
    const handleScroll = () => {
      setShowFloater(window.scrollY > 300);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    api.getPublicEvents()
      .then((data: unknown) => {
        if (Array.isArray(data)) {
          const publicEvents = data
            .filter((e: EventItem) => e.is_public && e.status === 'PUBLISHED')
            .sort((a: EventItem, b: EventItem) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
            .slice(0, 3);
          setEvents(publicEvents);
        }
        setEventsLoading(false);
      })
      .catch(() => setEventsLoading(false));
  }, []);

  useGSAP(() => {
    if (still()) return;
    // Başlıklar ekrana girince kelime kelime yükselir.
    gsap.utils.toArray<HTMLElement>('.split').forEach((el) => {
      if (alreadyShown(el)) return;
      SplitText.create(el, { type: 'words', mask: 'words', wordsClass: 'w', autoSplit: true,
        onSplit: (split) => gsap.from(split.words, { yPercent: 115, duration: 0.9, ease: 'power4.out', stagger: 0.06, scrollTrigger: { trigger: el, start: 'top 88%' } }) });
    });
    gsap.fromTo('.ring-pulse', { scale: 1, opacity: 0.8 }, { scale: 1.9, opacity: 0, duration: 2, repeat: -1, ease: 'power1.out', stagger: 1 });
    // Arka plan sembolleri kaydırdıkça hafifçe süzülür.
    gsap.utils.toArray<HTMLElement>('.decor').forEach((el) => {
      const drift = Number(el.dataset.drift);
      if (drift) gsap.fromTo(el, { y: drift }, { y: -drift, ease: 'none', scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    // Üyelik yolu kaydırdıkça dolar.
    gsap.fromTo('.road', { scaleY: 0 }, { scaleY: 1, ease: 'none', scrollTrigger: { trigger: '.steps', start: 'top 70%', end: 'bottom 70%', scrub: true } });
    gsap.utils.toArray<HTMLElement>('.step').forEach((el) => {
      ScrollTrigger.create({ trigger: el, start: 'top 70%', toggleClass: { targets: el, className: 'lit' } });
    });
  }, { scope: root });

  // Etkinlikler sonradan gelince sayfa boyu değişir; kaydırma noktaları yeniden hesaplanır.
  useEffect(() => { ScrollTrigger.refresh(); }, [eventsLoading, meetingsState]);

  const toggleFaq = (index: number) => {
    setOpenFaq(openFaq === index ? null : index);
  };

  const faqItems = [
    {
      q: 'Üye olmadan önce toplantıları ziyaret edebilir miyim?',
      a: 'Evet! E4N hesabı açtıktan sonra henüz bir abonelik satın almadan dilediğiniz bir kapalı grubun toplantısına 2 defaya kadar ziyaretçi olarak katılabilirsiniz. Grupları inceleyip "Ziyaretçi olmak istiyorum" butonuyla davetiye isteyebilirsiniz. 2 toplantı sonrasında devam etmek için üyelik paketi satın almanız gerekir.'
    },
    {
      q: 'Üye olmak doğrudan bir gruba katılmak mı?',
      a: paymentGate
    },
    {
      q: 'Aynı işi yapan kişiler aynı grupta olabilir mi?',
      a: professionRule
    },
    {
      q: 'Grup ne kadar süre aynı kalır?',
      a: 'Grup dağılımı dört ayda bir shuffle ile yenilenir.'
    },
    {
      q: 'E4N bana müşteri veya satış garantisi veriyor mu?',
      a: noGuarantee
    }
  ];

  return (
    <div ref={root} className="e4n-home overflow-x-clip bg-[#050505] font-[Inter] text-[#F5F5F5] selection:bg-[#D00000] selection:text-white">
      <SEO
        title="Event4Network | 35 Kişilik Gruplarla İş Ağınızı Geliştirin"
        description="E4N'nin açık loncalarını, 35 kişilik kapalı gruplarını ve dört ayda bir yenilenen networking modelini keşfedin. Üyelik ve grup başvurusunu öğrenin."
        canonical="https://www.event4network.com/"
        ogImage="https://www.event4network.com/biz_kimiz_network.png"
      />

      <style>{`.step .node{background:#050505;border-color:#F5F5F5;transition:.3s}.step.lit .node{background:#E31B23;border-color:#E31B23;box-shadow:0 0 0 7px rgba(227,27,35,.2)}html{scroll-behavior:smooth}section[id]{scroll-margin-top:96px}.w-mask{padding-bottom:.16em;margin-bottom:-.16em}`}</style>

      <section className={`${wrap} relative isolate grid items-center gap-12 pb-14 pt-32 lg:min-h-[100svh] lg:grid-cols-[1.05fr_1fr] lg:pb-10 lg:pt-28`}>
        <div>
          <h1 className="split font-black leading-[0.94] tracking-[-0.055em] text-[clamp(44px,7vw,92px)]">Networking <span className="block text-[#E31B23]">Kulübü</span></h1>
          <p className="mt-6 max-w-md text-lg text-[#A1A1AA]">İş insanlarını bir araya getiren, kalıcı iş ilişkilerinin kurulduğu seçici bir iş ve networking kulübü.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#ziyaret" className={primary}>Ziyaretçi olarak gelin<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
            <a href="#yollar" className={ghost}>Katılım yolları</a>
          </div>
        </div>
        <SeatTable />
        <Decor src="b01-hero-right" className="-right-16 top-16 w-[300px] opacity-70 lg:-right-[11vw] lg:top-10 lg:w-[700px]" drift={24} />
        <Decor src="b03-corner-frame" className="-left-8 -bottom-6 w-[220px] opacity-70 lg:-left-[11vw] lg:-bottom-16 lg:w-[400px]" drift={18} />
        <Decor src="b06-network-hub" className="-left-16 bottom-16 w-[520px] opacity-[0.12] lg:left-auto lg:right-[-8vw] lg:top-[16%] lg:w-[820px]" drift={0} />
        <Decor src="07-community-red" className="right-5 top-28 w-12 opacity-80 lg:bottom-10 lg:left-[40%] lg:right-auto lg:top-auto lg:w-16" drift={60} />
      </section>

      <section className={`${wrap} relative isolate py-14 lg:py-24`}>
        <Decor src="g04-four-way" className="-right-12 top-4 w-[180px] opacity-60 lg:right-0 lg:top-0 lg:w-[380px]" />
        <h2 className={h2}>Event4Network nedir?</h2>
        <p className="mt-4 max-w-2xl text-[clamp(18px,2.2vw,26px)] font-medium text-[#A1A1AA]">Tanışarak başlayan, güvenle büyüyen bir iş çevresi.</p>
        <IntroVideo />
        <div className="mt-8 grid grid-cols-[1fr_auto] items-center gap-6 lg:gap-16">
          <div>
            <p className="max-w-2xl text-[#A1A1AA]">Event4Network, iş insanlarını birbirlerinin işini tanımak, deneyim paylaşmak ve iş birliği geliştirmek için bir araya getiren bir networking kulübüdür.</p>
            <Link to="/e4n-nedir" className={textLink}>E4N’yi keşfedin<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
          </div>
          <img src="/brand/g03-interlocking-routes.svg" alt="" aria-hidden="true" loading="lazy" width={240} height={240} className="h-auto w-[72px] sm:w-[160px] lg:w-[260px]" />
        </div>
      </section>

      <section id="ziyaret" className={`${wrap} relative isolate grid gap-12 py-14 lg:py-24 lg:grid-cols-[1fr_1.1fr]`}>
        <div className="lg:sticky lg:top-32 lg:self-start">
          <p className="mb-3 text-sm font-bold text-[#E31B23]">Gelin, ilk önce ziyaretçi olun!</p>
          <h2 className={h2}>Önce gelin, görün. Sonra karar verin.</h2>
          <p className="mt-5 max-w-sm text-[#A1A1AA]">Ödeme, ziyaret ve grup onayından sonra gelir.</p>
          <Link to="/nasil-calisir" className={textLink}>Nasıl çalıştığını inceleyin<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
          <img src="/brand/g07-referral-arrow.svg" alt="" aria-hidden="true" loading="lazy" className="mt-8 hidden w-[340px] lg:block" />
        </div>
        <Decor src="11-pathway-red" className="-right-6 top-16 w-28 opacity-30 lg:hidden" />
        <ol className="steps relative">
          <span aria-hidden="true" className="absolute bottom-10 left-[10px] top-3 w-0.5 bg-[#292929]" />
          <span aria-hidden="true" className="road absolute bottom-10 left-[10px] top-3 w-0.5 origin-top bg-[#F5F5F5]" />
          {joinSteps.map((step, i) => (
            <li key={step.title} className="step relative pb-14 pl-14 last:pb-0">
              <span aria-hidden="true" className="node absolute left-0 top-1.5 h-[22px] w-[22px] rounded-full border-2" />
              <p className="text-sm font-semibold text-[#E31B23]">{i + 1}. adım</p>
              <h3 className="mt-1 text-2xl font-extrabold tracking-[-0.03em]">{step.title}</h3>
              <p className="mt-2 max-w-md text-[#A1A1AA]">{i === 0 ? 'Kendi şirketinizle ya da yetkili temsilcisi olarak katılırsınız.' : step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="yollar" className="relative isolate overflow-hidden py-14 lg:py-24">
        <Decor src="p02-referral-flow" className="hidden opacity-30 lg:block lg:-right-32 lg:-top-24 lg:w-[620px]" drift={20} />
        <div className={wrap}>
          <h2 className={`${h2} max-w-2xl`}>Tek çevre, üç ayrı kapı.</h2>
          <ul className="mt-8 border-t border-[#292929] md:mt-12">
            {WAYS.map((way) => (
              <li key={way.title} className="border-b border-[#292929]">
                <Link to={way.path} className="group relative block overflow-hidden">
                  <span aria-hidden="true" className="absolute inset-0 origin-bottom scale-y-0 bg-[#D00000] transition-transform duration-500 ease-out group-hover:scale-y-100 group-focus-visible:scale-y-100" />
                  <span className="relative grid gap-3 px-2 py-6 md:py-9 md:grid-cols-[1.1fr_1.3fr_auto] md:items-center md:gap-8">
                    <span role="heading" aria-level={3} className="flex items-center gap-4 text-[clamp(30px,4vw,52px)] font-black tracking-[-0.045em]">
                      <img src={`/brand/${way.icon}-white.svg`} alt="" loading="lazy" className="h-10 w-10 flex-none lg:h-14 lg:w-14" />{way.title}
                    </span>
                    <span className="text-[#A1A1AA] group-hover:text-white">{way.text}</span>
                    <span className="inline-flex items-center gap-2 text-sm font-semibold">{way.tag}<ArrowUpRight aria-hidden="true" className="h-5 w-5 transition-transform group-hover:-translate-y-1 group-hover:translate-x-1" /></span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-[#A1A1AA]">Lonca katılımı, E4N aboneliği ve kapalı grup kabulü ayrı süreçlerdir.</p>
        </div>
      </section>

      <section className={`${wrap} relative isolate grid gap-10 py-14 lg:py-24 lg:grid-cols-2`}>
        <Decor src="g05-opportunity-target" className="-right-16 top-0 w-[200px] opacity-30 lg:-right-24 lg:w-[380px]" />
        <h2 className={h2}>Küçük gruplarda birbirinizin işini daha iyi tanıyın.</h2>
        <div className="space-y-4 text-[#A1A1AA]">
          <p>İşinizi kime, hangi durumda ve nasıl önerebileceğini bilen bir çevre oluşturmak zaman ister. Kapalı gruplar bu zamanı düzenli görüşmelerle değerlendirmenizi sağlar.</p>
          <p>{memberEffort} {meetingSupport}</p>
          <p className="rounded-2xl border border-[#D00000]/50 bg-[#0d0d0d] p-5 font-medium text-[#F5F5F5]">{professionRule} {professionExample}</p>
        </div>
      </section>

      <section className={`${wrap} relative isolate py-14 lg:py-24`}>
        <Decor src="g08-continuous-loop" className="-right-10 top-2 w-[170px] opacity-50 lg:right-6 lg:top-10 lg:w-[360px]" />
        <Decor src="06-continuity-red" className="-left-6 bottom-0 w-24 opacity-40 lg:-left-20 lg:bottom-6 lg:w-40" drift={50} />
        <h2 className={`${h2} max-w-3xl`}>Dört ayda bir yeni bir masa.</h2>
        <p className="mb-10 mt-5 max-w-xl text-[#A1A1AA]">Grup dağılımı dört ayda bir yenilenir. Tanıdıklarınızla ilişkiniz sürer, yeni mesleklerle tanışırsınız.</p>
        <Shuffler />
        <Link to="/shuffle" className={textLink}>Shuffle nasıl işler?<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
      </section>

      <section className={`${wrap} relative isolate py-14 lg:py-24`}>
        <Decor src="g06-network-35" className="-right-10 top-4 w-[170px] opacity-40 lg:right-0 lg:w-[340px]" />
        <h2 className={`${h2} max-w-2xl`}>Event4Network size ne sağlar?</h2>
        <p className="mt-5 max-w-2xl text-[#A1A1AA]">{noGuarantee}</p>
        <ul className="mt-8 grid gap-3 sm:mt-12 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {clubBenefits.map((benefit, i) => (
            <li key={benefit.title} className="grid grid-cols-[40px_1fr] gap-x-4 rounded-[20px] border border-[#292929] bg-[#0d0d0d] p-4 transition-all duration-300 hover:-translate-y-1.5 hover:border-[#D00000] sm:block sm:rounded-[24px] sm:p-6">
              <img src={`/brand/${BENEFIT_ICONS[i]}-red.svg`} alt="" loading="lazy" className="row-span-2 h-10 w-10 sm:h-14 sm:w-14" />
              <h3 className="text-base font-extrabold tracking-[-0.02em] sm:mt-5 sm:text-lg">{benefit.title}</h3>
              <p className="mt-1 text-sm text-[#A1A1AA] sm:mt-2">{benefit.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={`${wrap} relative isolate grid gap-12 py-14 lg:py-24 lg:grid-cols-2`}>
        <Decor src="g03-interlocking-routes" className="-bottom-4 -right-12 w-[220px] opacity-50 lg:-right-24 lg:bottom-0 lg:w-[460px]" />
        <div>
          <h2 className={h2}>Kimler için uygun?</h2>
          <p className="mt-5 max-w-lg text-[#A1A1AA]">E4N; iş geliştirmeye zaman ayıran, uzmanlığını açıkça anlatabilen ve karşılıklı katkıya önem veren şirket sahipleri, kurucu ortaklar ve üst düzey yöneticiler için tasarlanır.</p>
          <ul className="mt-8 flex flex-wrap gap-3">{ROLES.map((role) => <li key={role} className="rounded-full border border-[#3F3F46] bg-[#050505] px-4 py-2 text-[13px] font-semibold sm:px-5 sm:py-2.5 sm:text-sm">{role}</li>)}</ul>
          <p className="mt-6 max-w-lg text-sm text-[#A1A1AA]">{companyRequirement}</p>
        </div>
        <div className="self-start rounded-[28px] border border-[#292929] bg-[#0d0d0d] p-5 sm:p-8">
          <img src="/brand/10-trust-red.svg" alt="" loading="lazy" className="h-16 w-16" />
          <h2 className="mt-5 text-3xl font-black tracking-[-0.045em]">İyi bir iş ağı, düzenli katkıyla gelişir.</h2>
          <p className="mt-4 text-[#A1A1AA]">{scoringActivities}</p>
          <p className="mt-3 text-[#A1A1AA]">{absenceRule} Ayrıntılı kuralları ödeme öncesinde inceleyip kabul edersiniz.</p>
          <Link to="/katilim-ilkeleri" className={textLink}>Katılım ilkelerini inceleyin<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
        </div>
      </section>

      <section className={`${wrap} py-14 lg:py-24`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className={h2}>Etkinliklerde tanışın.</h2>
            <p className="mt-5 max-w-2xl text-[#A1A1AA]">Yaklaşan açık buluşmalarımızı ve eğitimlerimizi inceleyin. Konu, şehir, katılım biçimi ve bilet koşullarına göre size uygun etkinliği seçin.</p>
          </div>
          <Link to="/etkinlikler" className={ghost}>Tüm etkinlikler<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
        </div>
        {eventsLoading ? (
          <p className="mt-10 text-[#A1A1AA]">Etkinlikler yükleniyor...</p>
        ) : events.length > 0 ? (
          <ul className="mt-10 grid gap-4 md:grid-cols-3">
            {events.map((ev) => (
              <li key={ev.id} className="flex flex-col rounded-[24px] border border-[#292929] bg-[#0d0d0d] p-6">
                <p className="flex items-center gap-2 text-sm font-bold text-[#E31B23]"><Calendar aria-hidden="true" className="h-4 w-4" />{new Date(ev.start_at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                <h3 className="mt-3 text-lg font-extrabold">{ev.title}</h3>
                <p className="mt-2 line-clamp-3 text-sm text-[#A1A1AA]">{ev.summary || 'Etkinlik detayları ve kayıt için inceleyin.'}</p>
                <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                  <span className="text-xs text-[#A1A1AA]">{ev.is_online ? 'Online Oturum' : ev.location || 'Fiziksel Buluşma'}</span>
                  <button type="button" onClick={() => navigate(`/event/${ev.id}`)} className="min-h-11 rounded-full border border-[#3F3F46] px-5 text-sm font-semibold hover:border-white">İncele</button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-10 rounded-[24px] border border-[#292929] bg-[#0d0d0d] p-6 text-[#A1A1AA]">Yeni etkinlikler açıklandığında burada yer alacak. Duyuruları topluluk kanallarımızdan takip edebilirsiniz.</p>
        )}
        {meetings.length > 0 && (
          <div className="mt-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h3 className="text-2xl font-black tracking-[-0.045em]">Sıradaki grup toplantıları</h3>
              <Link to="/etkinlikler#toplanti-takvimi" className="inline-flex min-h-11 items-center gap-2 font-semibold underline decoration-[#D00000] decoration-2 underline-offset-4">Toplantı takvimi<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            </div>
            <NextMeetings meetings={meetings} />
          </div>
        )}
      </section>

      <section className={`${wrap} relative isolate grid gap-10 py-14 lg:py-24 lg:grid-cols-[1fr_1.4fr]`}>
        <div>
          <h2 className={h2}>Aklınızdaki sorular.</h2>
          <img src="/brand/g02-trust-junction.svg" alt="" aria-hidden="true" loading="lazy" className="mt-8 hidden w-[300px] lg:block" />
        </div>
        <div className="border-t border-[#292929]">
          {faqItems.map((item, i) => (
            <div key={item.q} className="border-b border-[#292929]">
              <button type="button" aria-expanded={openFaq === i} onClick={() => toggleFaq(i)} className="flex min-h-[72px] w-full items-center justify-between gap-6 py-3 text-left text-lg font-semibold">
                {item.q}<Plus aria-hidden="true" className={`h-5 w-5 flex-none text-[#E31B23] transition-transform duration-300 ${openFaq === i ? 'rotate-45' : ''}`} />
              </button>
              <div className={`grid transition-all duration-500 ${openFaq === i ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'}`}>
                <div className="overflow-hidden"><p className="max-w-2xl pb-6 text-[#A1A1AA]">{item.a}</p></div>
              </div>
            </div>
          ))}
          <Link to="/sikca-sorulan-sorular" className={textLink}>Tüm soruları inceleyin<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
        </div>
      </section>

      <section className={`${wrap} relative isolate pb-24`}>
        <Decor src="g01-connection-corner" className="-left-8 -top-16 w-[130px] opacity-60 lg:-left-28 lg:-top-32 lg:w-[300px]" />
        <div className="relative overflow-hidden rounded-[32px] bg-[#D00000] px-6 py-16 sm:px-14 sm:py-24">
          <img src="/brand/hero.svg" alt="" aria-hidden="true" loading="lazy" className="pointer-events-none absolute right-0 top-0 hidden h-full w-auto opacity-40 brightness-0 invert md:block" />
          <h2 className={`${h2} relative max-w-2xl`}>Mesleğinizin koltuğu boş mu? Gelin, görün.</h2>
          <div className="relative mt-8 flex flex-wrap gap-3">
            <Link to="/auth/register" className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-[#F5F5F5] px-7 text-[15px] font-semibold text-[#050505]">Üye olun<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            <Link to="/uyelik" className="inline-flex min-h-[52px] items-center rounded-full border border-white px-7 text-[15px] font-semibold">Üyeliği inceleyin</Link>
          </div>
        </div>
      </section>

      {/* Floating CTA Button for Community */}
      <div
        className={`fixed bottom-6 left-5 sm:left-8 z-40 transition-all duration-500 transform ${
          showFloater ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto' : 'opacity-0 translate-y-10 scale-95 pointer-events-none'
        } w-auto`}
      >
        <button
          onClick={() => navigate('/topluluklarimiz')}
          className="relative w-full flex items-center justify-between sm:justify-start gap-3 px-4 py-2.5 sm:px-5 sm:py-3.5 rounded-full sm:rounded-2xl bg-gradient-to-r from-red-600 via-red-500 to-rose-600 text-white font-bold text-[13px] sm:text-base shadow-[0_10px_30px_rgba(220,38,38,0.35)] hover:shadow-[0_15px_35px_rgba(220,38,38,0.5)] transition-all duration-300 hover:scale-[1.02] sm:hover:scale-105 active:scale-95 group border border-white/10 overflow-hidden"
        >
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-3 w-3 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#fff] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-400 border border-red-600"></span>
            </span>
            <Users className="w-5 h-5 text-white/90 group-hover:scale-110 transition-transform flex-shrink-0" />
            <span className="tracking-wide whitespace-nowrap">Topluluklarımıza Katılın</span>
          </div>
          <ArrowRight className="hidden sm:block w-5 h-5 text-white/80 group-hover:translate-x-1 transition-transform ml-1 flex-shrink-0" />
        </button>
      </div>
    </div>
  );
}
