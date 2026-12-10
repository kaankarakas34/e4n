import { membershipDegrees, type MembershipDegreeId } from '../config/membershipDegrees';
import { Link } from 'react-router-dom';
import type { MembershipBadge, MembershipTrainingContribution as TrainingContribution } from '../api/api';
import { MembershipBadges } from './MembershipBadges';
import { MembershipTrainingContribution } from './MembershipTrainingContribution';

const pointFormat = new Intl.NumberFormat('tr-TR');

export function MembershipDegree({ degreeId, groupName, compact = false, trainingContribution, badges, hasOrientationReceipt = false }: {
  degreeId: MembershipDegreeId | null;
  groupName?: string;
  compact?: boolean;
  trainingContribution?: TrainingContribution;
  badges?: MembershipBadge[];
  hasOrientationReceipt?: boolean;
}) {
  const degree = membershipDegrees.find(entry => entry.id === degreeId);
  if (!degree) {
    return compact && degreeId === null
      ? <section className="mt-4 space-y-3 border-t border-gray-200 pt-3" aria-label="Üyelik durumu">
          <p className="text-sm font-semibold text-gray-800">Yeni Üye</p>
          <MembershipTrainingContribution contribution={trainingContribution} />
          <MembershipBadges badges={badges} />
        </section>
      : null;
  }

  const title = degree.name + ' · ' + degree.label;
  if (compact) return <section className="mt-4 border-t border-gray-200 pt-3" aria-label="Üyelik derecesi">
    <p className="text-xs text-gray-600">Derece {degree.id}</p>
    <p className="mt-1 text-sm font-semibold text-gray-900">{title}</p>
    <MembershipTrainingContribution contribution={trainingContribution} className="mt-3" />
    <MembershipBadges badges={badges} className="mt-3" />
  </section>;

  return <section className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6" aria-label="Üyelik derecesi">
    <div className="flex items-center gap-4">
      <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-md border border-gray-300 bg-gray-100 font-serif text-xl font-semibold text-gray-900">{degree.id}</span>
      <div>
        <p className="text-sm text-gray-600">Derece {degree.id}</p>
        <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        {groupName && <p className="text-sm text-gray-700">{groupName}</p>}
      </div>
    </div>
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
      <Link to="/is-profili" className="underline">İş Profilini aç</Link>
      {hasOrientationReceipt && <Link to="/lms#orientation-training" className="underline">Giriş eğitimi kaydını aç</Link>}
    </div>
    <MembershipTrainingContribution contribution={trainingContribution} className="mt-4" />
    <MembershipBadges badges={badges} className="mt-4" />
    <details className="mt-5 border-t border-gray-200 pt-4">
      <summary className="w-fit cursor-pointer rounded font-semibold text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600">Üyelik dereceleri ve eşikler</summary>
      <ol className="mt-3 divide-y divide-gray-200">
        {membershipDegrees.map(entry => <li key={entry.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[1fr_auto]">
          <div>
            <p className="font-semibold text-gray-900">{entry.id}. {entry.name}</p>
            <p className="text-sm text-gray-600">{entry.label}</p>
          </div>
          <p className="text-sm text-gray-700 sm:text-right">{entry.points === null
            ? 'Başlangıç derecesi'
            : pointFormat.format(entry.points) + ' başarı puanı ve en az ' + entry.months + ' ay'}</p>
        </li>)}
      </ol>
    </details>
  </section>;
}
