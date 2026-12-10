import type { MembershipBadge } from '../api/api';

const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeZone: 'Europe/Istanbul',
});
const countLabel = new Intl.NumberFormat('tr-TR');

export function MembershipBadges({ badges, className = '' }: { badges?: MembershipBadge[]; className?: string }) {
  if (!badges) return null;

  return <section aria-label="Rozetler ve başarılar" className={'border-t border-slate-200 pt-3 text-sm ' + className}>
    <details>
      <summary className="cursor-pointer rounded font-semibold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600">
        Rozetler ve başarılar <span className="font-normal text-slate-700">· {countLabel.format(badges.length)}</span>
      </summary>
      {badges.length ? <ul className="mt-2 divide-y divide-slate-200">
        {badges.map(badge => <li key={badge.id} className="space-y-1 break-words py-2 text-slate-700">
          <p className="font-medium text-slate-950">{badge.title}</p>
          {badge.earnedAt && <time dateTime={badge.earnedAt}>{dateLabel.format(new Date(badge.earnedAt))}</time>}
        </li>)}
      </ul> : <p className="mt-2 text-slate-700">Henüz kayıtlı rozet yok.</p>}
    </details>
  </section>;
}
