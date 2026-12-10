import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { api } from '../api/api';
import {
  absenceRule, clubBenefits, meetingSupport, memberEffort, noGuarantee, professionRule,
} from '../data/clubContent';

type PublicEvent = { id: string; title: string; start_at: string; city?: string; is_online?: boolean };
const eventDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
const card = 'rounded-xl border border-gray-200 bg-white p-5 sm:p-6';

function Action({ to, label, locked }: { to: string; label: string; locked: boolean }) {
  return locked
    ? <span className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-gray-500">
        <Lock aria-hidden="true" className="h-4 w-4" />{label} · tanışmadan sonra açılır
      </span>
    : <Link className="inline-flex min-h-10 items-center font-semibold text-indigo-700 underline" to={to}>{label}</Link>;
}

/** Adayın ana sayfasındaki tanıtım: video, etkinlikler, topluluklar, beklentiler ve kazanımlar. */
export function CandidateDiscovery({ locked }: { locked: boolean }) {
  const [events, setEvents] = useState<PublicEvent[] | null>(null);

  useEffect(() => {
    let current = true;
    api.getPublicEvents()
      .then((rows: PublicEvent[]) => {
        const upcoming = (Array.isArray(rows) ? rows : [])
          .filter(event => Date.parse(event.start_at) > Date.now())
          .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
        if (current) setEvents(upcoming.slice(0, 4));
      })
      .catch(() => { if (current) setEvents([]); });
    return () => { current = false; };
  }, []);

  return <>
    <section className={card} aria-labelledby="aday-video">
      <h2 id="aday-video" className="text-xl font-bold text-gray-900">E4N nedir?</h2>
      <iframe className="mt-4 aspect-video w-full rounded-lg" title="E4N tanıtım videosu"
        src="https://www.youtube.com/embed/YxytUnNFJJE" loading="lazy" allowFullScreen
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" />
    </section>

    <div className="grid gap-6 md:grid-cols-2">
      <section className={card} aria-labelledby="aday-etkinlik">
        <h2 id="aday-etkinlik" className="text-xl font-bold text-gray-900">Yaklaşan etkinlikler</h2>
        {events === null && <p className="mt-3 text-gray-600" role="status">Etkinlikler yükleniyor…</p>}
        {events?.length === 0 && <p className="mt-3 text-gray-600">Şu an yayında bir etkinlik yok.</p>}
        <ul className="mt-3 divide-y divide-gray-100">
          {events?.map(event => <li key={event.id} className="py-2">
            <p className="font-medium text-gray-900">{event.title}</p>
            <p className="text-sm text-gray-600">
              {eventDate.format(new Date(event.start_at))}{event.is_online ? ' · Online' : event.city ? ' · ' + event.city : ''}
            </p>
          </li>)}
        </ul>
        <Action locked={locked} to="/etkinlikler" label="Etkinliklere katıl" />
      </section>
      <section className={card} aria-labelledby="aday-topluluk">
        <h2 id="aday-topluluk" className="text-xl font-bold text-gray-900">Topluluklar</h2>
        <p className="mt-3 text-gray-700">Sektörel loncalar ve gruplar, tamamlayıcı işler yapan üyeleri bir araya getirir.</p>
        <Action locked={locked} to="/topluluklarimiz" label="Topluluklara katıl" />
      </section>
    </div>

    <section className={card} aria-labelledby="aday-kazanim">
      <h2 id="aday-kazanim" className="text-xl font-bold text-gray-900">E4N size ne katar?</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {clubBenefits.map(benefit => <li key={benefit.title}>
          <p className="font-semibold text-gray-900">{benefit.title}</p>
          <p className="text-sm text-gray-700">{benefit.text}</p>
        </li>)}
      </ul>
      <p className="mt-4 text-sm text-gray-600">{noGuarantee}</p>
    </section>

    <div className="grid gap-6 md:grid-cols-2">
      <section className={card} aria-labelledby="aday-beklenti">
        <h2 id="aday-beklenti" className="text-xl font-bold text-gray-900">Üyelerden beklentimiz</h2>
        <p className="mt-3 text-gray-700">{memberEffort}</p>
        <p className="mt-3 text-gray-700">{meetingSupport}</p>
      </section>
      <section className={card} aria-labelledby="aday-kural">
        <h2 id="aday-kural" className="text-xl font-bold text-gray-900">Topluluk kuralları</h2>
        <p className="mt-3 text-gray-700">{professionRule}</p>
        <p className="mt-3 text-gray-700">{absenceRule}</p>
        <Link className="mt-2 inline-flex min-h-10 items-center font-semibold text-indigo-700 underline" to="/rehber">
          Bütün kuralları oku
        </Link>
      </section>
    </div>
  </>;
}
