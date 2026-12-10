import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { api } from '../api/api';
import {
  absenceRule, clubBenefits, meetingSupport, memberEffort, noGuarantee, professionRule,
} from '../data/clubContent';

type PublicEvent = { id: string; title: string; start_at: string; city?: string; is_online?: boolean };
const eventDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
const card = 'rounded-lg border border-e4n-border bg-e4n-surface p-5 sm:p-6';
const heading = 'text-xl font-bold tracking-tight';
const link = 'inline-flex min-h-11 items-center font-semibold underline decoration-e4n-red decoration-2 underline-offset-4';
// clubBenefits sırasıyla eşleşen Pathways sembolleri
const symbols = ['01-network', '06-continuity', '09-collaboration', '02-connection', '07-community', '12-matching', '05-referral', '11-pathway'];

function Action({ to, label, locked }: { to: string; label: string; locked: boolean }) {
  return locked
    ? <span className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-e4n-muted">
        <Lock aria-hidden="true" className="h-4 w-4" />{label} · tanışmadan sonra açılır
      </span>
    : <Link className={link} to={to}>{label}</Link>;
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
      <h2 id="aday-video" className={heading}>E4N nedir?</h2>
      <iframe className="mt-4 aspect-video w-full rounded-lg" title="E4N tanıtım videosu"
        src="https://www.youtube.com/embed/YxytUnNFJJE" loading="lazy" allowFullScreen
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" />
    </section>

    <div className="grid gap-6 md:grid-cols-2">
      <section className={card} aria-labelledby="aday-etkinlik">
        <h2 id="aday-etkinlik" className={heading}>Yaklaşan etkinlikler</h2>
        {events === null && <p className="mt-3 text-e4n-muted" role="status">Etkinlikler yükleniyor…</p>}
        {events?.length === 0 && <p className="mt-3 text-e4n-muted">Şu an yayında bir etkinlik yok.</p>}
        <ul className="mt-3 divide-y divide-e4n-border">
          {events?.map(event => <li key={event.id} className="py-2">
            <p className="font-medium">{event.title}</p>
            <p className="text-sm text-e4n-muted">
              {eventDate.format(new Date(event.start_at))}{event.is_online ? ' · Online' : event.city ? ' · ' + event.city : ''}
            </p>
          </li>)}
        </ul>
        <Action locked={locked} to="/etkinlikler" label="Etkinliklere katıl" />
      </section>
      <section className={card} aria-labelledby="aday-topluluk">
        <h2 id="aday-topluluk" className={heading}>Topluluklar</h2>
        <p className="mt-3 text-e4n-muted">Sektörel loncalar ve gruplar, tamamlayıcı işler yapan üyeleri bir araya getirir.</p>
        <Action locked={locked} to="/topluluklarimiz" label="Topluluklara katıl" />
      </section>
    </div>

    <section className={card} aria-labelledby="aday-kazanim">
      <h2 id="aday-kazanim" className={heading}>E4N size ne katar?</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {clubBenefits.map((benefit, index) => <li key={benefit.title} className="flex gap-4 rounded-md bg-e4n-elevated p-4">
          <img src={'/brand/' + symbols[index % symbols.length] + '.svg'} alt="" aria-hidden="true" className="h-10 w-10 shrink-0" />
          <div>
            <p className="font-semibold">{benefit.title}</p>
            <p className="mt-1 text-sm text-e4n-muted">{benefit.text}</p>
          </div>
        </li>)}
      </ul>
      <p className="mt-4 text-sm text-e4n-muted">{noGuarantee}</p>
    </section>

    <div className="grid gap-6 md:grid-cols-2">
      <section className={card} aria-labelledby="aday-beklenti">
        <h2 id="aday-beklenti" className={heading}>Üyelerden beklentimiz</h2>
        <p className="mt-3 text-e4n-muted">{memberEffort}</p>
        <p className="mt-3 text-e4n-muted">{meetingSupport}</p>
      </section>
      <section className={card} aria-labelledby="aday-kural">
        <h2 id="aday-kural" className={heading}>Topluluk kuralları</h2>
        <p className="mt-3 text-e4n-muted">{professionRule}</p>
        <p className="mt-3 text-e4n-muted">{absenceRule}</p>
        <Link className={'mt-2 ' + link} to="/rehber">
          Bütün kuralları oku
        </Link>
      </section>
    </div>
  </>;
}
