import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/api';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';
import { GroupApplicationQueue } from './GroupApplicationQueue';
import { MembershipApprovals } from './MembershipApprovals';
import { MembershipIntroTasks } from './MembershipIntroTasks';
import { MembershipJourneyTracker } from './MembershipJourneyTracker';
import { MembershipVisitGrant } from './MembershipVisitGrant';
import { OrientationReviewTasks } from './OrientationReview';

const sections = [
  { id: 'applications', label: 'Başvuru ve ziyaret' },
  { id: 'new-member', label: 'Yeni Üye görevleri' },
  { id: 'tracking', label: 'İlerleme ve geçmiş' },
] as const;

export function GroupMembershipPanel({ groupId, onChanged, initialVisitEmail }: {
  groupId: string;
  onChanged: () => void;
  initialVisitEmail?: string;
}) {
  const userId = useAuthStore(state => state.user?.id);
  const [params, setParams] = useSearchParams();
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof api.getVisitRightPermission>> | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const requestedSection = params.get('section');
  const visitId = params.get('visit') ?? undefined;
  const origin = params.get('from');
  const section = permission?.enabled ? sections.find(item => item.id === requestedSection)?.id ?? 'applications' : 'applications';

  useEffect(() => {
    if (!userId) return;
    let active = true;
    api.getVisitRightPermission(groupId, userId).then(result => {
      if (active) setPermission(result);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [groupId, userId, revision]);

  return <section aria-label="Üyelik paneli" className="space-y-4">
    {permission?.enabled && <nav aria-label="Üyelik işlemleri" className="flex flex-wrap gap-2">
      {sections.map(item => <Button key={item.id} type="button" size="sm" variant={section === item.id ? 'default' : 'outline'}
        aria-pressed={section === item.id} onClick={() => setParams(current => {
          const next = new URLSearchParams(current);
          next.set('tab', 'applications');
          next.set('section', item.id);
          if (item.id !== 'applications') {
            next.delete('visit');
            next.delete('from');
          }
          return next;
        })}>{item.label}</Button>)}
    </nav>}
    {error && <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-red-800">Üyelik yetkileri yüklenemedi.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => {
        setError(false);
        setRevision(value => value + 1);
      }}>Tekrar dene</Button>
    </div>}
    {!permission && !error && <p role="status" className="text-sm">Üyelik paneli yükleniyor…</p>}
    {section === 'applications' && permission && <>
      {!permission.enabled && <GroupApplicationQueue groupId={groupId} onChanged={onChanged} />}
      {permission?.enabled && <MembershipVisitGrant key={initialVisitEmail} groupId={groupId} initialEmail={initialVisitEmail} />}
      {permission?.enabled && <MembershipApprovals key={[userId, groupId, visitId].join(':')} groupId={groupId}
        visitId={visitId} origin={origin} />}
    </>}
    {section === 'new-member' && permission?.enabled && <>
      <MembershipIntroTasks groupId={groupId} showEmpty />
      {permission.canDecide && <OrientationReviewTasks groupId={groupId} />}
    </>}
    {section === 'tracking' && permission?.enabled && <MembershipJourneyTracker groupId={groupId} />}
  </section>;
}
