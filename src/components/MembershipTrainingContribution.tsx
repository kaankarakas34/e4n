import type { MembershipTrainingContribution as TrainingContribution } from '../api/api';

const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long', timeZone: 'Europe/Istanbul',
});
const countLabel = new Intl.NumberFormat('tr-TR');

export function MembershipTrainingContribution({ contribution, className = '' }: {
  contribution?: TrainingContribution;
  className?: string;
}) {
  if (!contribution) return null;

  return <section aria-label="Giriş eğitimi katkısı" className={'border-t border-slate-200 pt-3 text-sm ' + className}>
    <dl>
      <dt className="font-semibold text-slate-950">Giriş eğitimi katkısı</dt>
      <dd className="mt-1 text-slate-700">{contribution.count
        ? countLabel.format(contribution.count) + ' kayıtlı eğitim'
        : 'Henüz kayıtlı katkınız yok.'}</dd>
    </dl>
    {contribution.lastCompletedAt && <p className="mt-1 text-slate-700">
      Son kayıt <time dateTime={contribution.lastCompletedAt}>{dateLabel.format(new Date(contribution.lastCompletedAt))}</time>
    </p>}
  </section>;
}
