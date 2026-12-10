import { Link } from 'react-router-dom';

const responsibilities = [
  { key: 'PRESIDENT', title: 'Grup Başkanı', guide: 'grup-baskani' },
  { key: 'ONE_TO_ONE_COORD', title: 'Birebir Koordinatörü', guide: 'birebir-koordinatoru' },
  { key: 'MEMBERSHIP_PRESIDENT', title: 'Üyelik İşleri Başkanı', guide: 'uyelik-isleri' },
  { key: 'VISITOR_PRESIDENT', title: 'Ziyaretçi Komitesi Başkanı', guide: 'ziyaretci-komitesi' },
  { key: 'EDUCATION_COORD', title: 'Eğitim Koordinatörü', guide: 'egitim-koordinatoru' },
  { key: 'EVENT_COORDINATOR', title: 'Etkinlik Koordinatörü', guide: 'etkinlik-koordinatoru' },
];

export function GroupResponsibilities({ members, showVacant = false }: {
  members: Array<{ id: string; name: string; responsibility?: string | null }>;
  showVacant?: boolean;
}) {
  const roles = responsibilities.map(role => ({
    ...role, holders: members.filter(member => member.responsibility === role.key),
  })).filter(role => showVacant || role.holders.length > 0);

  return <section aria-labelledby="group-responsibilities" className="space-y-2">
    <h3 id="group-responsibilities" className="font-semibold text-slate-950">Grup sorumluları</h3>
    {roles.length ? <dl className="divide-y divide-slate-200">
      {roles.map(role => <div key={role.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
        <dt>
          <Link to={'/rehber#' + role.guide} className="font-medium text-indigo-700 underline underline-offset-2">{role.title}</Link>
        </dt>
        <dd className="min-w-0 break-words text-slate-700">
          {role.holders.length ? <ul className="space-y-1">
            {role.holders.map(member => <li key={member.id}>
              <Link to={'/profile/' + member.id} className="underline underline-offset-2">{member.name}</Link>
            </li>)}
          </ul> : 'Atama bilgisi yok'}
        </dd>
      </div>)}
    </dl> : <p className="text-sm text-slate-700">Bu grup için kayıtlı sorumlu görünmüyor.</p>}
  </section>;
}
