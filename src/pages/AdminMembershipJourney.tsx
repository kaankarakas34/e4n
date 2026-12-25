import { useState } from 'react';
import { PageHeader } from '../shared/Panel';
import { Link, useSearchParams } from 'react-router-dom';
import { MembershipDegreeReview } from '../components/MembershipDegreeReview';
import { MembershipIntroRequestQueue } from '../components/MembershipIntroRequestQueue';
import { UnlinkedMembers } from '../components/UnlinkedMembers';
import { WaitingIntroCandidates } from '../components/WaitingIntroCandidates';
import { MembershipIntroTasks } from '../components/MembershipIntroTasks';
import { useAuthStore } from '../stores/authStore';

const path = '/admin/membership-journey';
const sections = [
  { id: 'intake', label: 'Aday ve tanışma' },
  { id: 'visits', label: 'Ziyaret ve teklif' },
  { id: 'payment', label: 'Ödeme ve hesaplar' },
  { id: 'orientation', label: 'Yeni Üye görevleri' },
] as const;

export function AdminMembershipJourney() {
  const user = useAuthStore(state => state.user);
  const [params] = useSearchParams();
  const [reload, setReload] = useState(0);
  const section = sections.find(item => item.id === params.get('section'))?.id ?? 'intake';
  if (user?.role !== 'ADMIN') return <p className="p-6" role="alert">Bu alan yalnızca admin içindir.</p>;

  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
    <PageHeader eyebrow="Yönetim / Üyelik" title="Üyelik Süreci" />
    <nav aria-label="Üyelik aşamaları" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {sections.map(item => <Link key={item.id} to={item.id === 'intake' ? path : path + '?section=' + item.id}
        aria-current={section === item.id ? 'page' : undefined}
        className={section === item.id ? 'rounded-md bg-e4n-red px-3 py-2 text-sm font-semibold text-white'
          : 'rounded-md border border-e4n-border bg-e4n-surface px-3 py-2 text-sm font-semibold text-e4n-muted hover:text-e4n-white'}>
        {item.label}
      </Link>)}
    </nav>
    {section === 'intake' && <UnlinkedMembers key={'u' + user.id} />}
    {section === 'intake' && <WaitingIntroCandidates key={'w' + user.id + ':' + reload} onOpened={() => setReload(n => n + 1)} />}
    {section === 'intake' && <MembershipIntroRequestQueue key={user.id + ':' + reload} showUnavailable />}
    {section === 'visits' && <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-xl font-bold">Grup ziyareti ve üyelik teklifi</h2>
      <p className="text-sm text-slate-700">Tanışma sonrası adayın ziyaret hakkını ilgili grupta açın. Grup başkanı katılımı doğrular ve uygun adaya üyelik teklifini gönderir.</p>
      <Link className="font-semibold text-indigo-700 underline" to="/admin/groups?membership=visits">Grup seç ve ziyaret işlemlerini aç</Link>
    </section>}
    {section === 'payment' && <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-xl font-bold">Üyelik ve ödeme kayıtları</h2>
      <div className="flex flex-wrap gap-4">
        <Link className="font-semibold text-indigo-700 underline" to="/admin/membership-records#payment-reviews">Ödeme inceleme kuyruğunu aç</Link>
        <Link className="font-semibold text-indigo-700 underline" to="/admin/membership-records">Hesap kayıtlarını aç</Link>
      </div>
    </section>}
    {section === 'orientation' && <>
      <Link className="inline-block font-semibold text-indigo-700 underline" to="/admin/membership-orientation">Giriş programını yönet</Link>
      <MembershipIntroTasks key={user.id} showEmpty />
      <MembershipDegreeReview key={user.id} />
    </>}
    <nav aria-label="Diğer kayıtlar" className="flex flex-wrap gap-4 border-t border-slate-200 pt-4 text-sm">
      <Link className="text-indigo-700 underline" to="/admin/visitors">Etkinlik, eğitim ve eski ziyaretçi kayıtları</Link>
      <Link className="text-indigo-700 underline" to="/admin/crm">CRM kayıtları</Link>
    </nav>
  </main>;
}
