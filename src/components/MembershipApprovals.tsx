import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, type VisitOfferStatus } from '../api/api';
import { applicationError } from '../api/groupApplications';
import { Button } from '../shared/Button';

type Approvals = Awaited<ReturnType<typeof api.getMembershipApprovals>>;
const visitTime = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});
const offerLabels: Record<VisitOfferStatus, string> = {
  OFFERED: 'Teklif oluşturuldu',
  TERMS_ACCEPTED: 'Teklif koşulları kabul edildi',
  EXPIRED: 'Teklifin süresi doldu',
  WITHDRAWN: 'Teklif geri çekildi',
  PAYMENT_REVIEW: 'Teklif süresi doldu · ödeme incelemesi bekleniyor',
  ACTIVATION_REVIEW: 'Üyelik açılışı inceleniyor',
  ACTIVATED: 'Üyelik başlatıldı',
};
const offerStatusesWithDeadline = new Set<VisitOfferStatus>(['OFFERED', 'TERMS_ACCEPTED', 'EXPIRED']);

export function MembershipApprovals({ groupId, visitId, origin }: {
  groupId: string; visitId?: string; origin?: string | null;
}) {
  const { key } = useLocation();
  const selectedRow = useRef<HTMLLIElement>(null);
  const [result, setResult] = useState<Approvals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [reopening, setReopening] = useState<{ visitId: string; outcome: 'NO_SHOW' | 'CANCELLED'; note: string }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    api.getMembershipApprovals(groupId, visitId).then(data => {
      if (current) setResult(data);
    }).catch(() => {
      if (current) setError('Ziyaret kayıtları yüklenemedi.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [groupId, visitId, retry]);

  const hasSelected = Boolean(visitId && result?.enabled && result.visits.some(visit => visit.id === visitId));
  useEffect(() => {
    if (!hasSelected) return;
    selectedRow.current?.focus({ preventScroll: true });
    selectedRow.current?.scrollIntoView({ block: 'start' });
  }, [hasSelected, key]);

  const reload = () => {
    setError(null);
    setResult(null);
    setReopening(undefined);
    setLoading(true);
    setRetry(value => value + 1);
  };

  const run = async (id: string, action: () => Promise<unknown>) => {
    if (pending || loading) return;
    setPending(id);
    setError(null);
    try {
      await action();
      reload();
    } catch (failure) {
      setResult(null);
      setError(applicationError(failure));
    } finally {
      setPending(null);
    }
  };

  if (result?.enabled === false) return null;
  return <section className="space-y-3 rounded border bg-white p-5" aria-label="Ziyaret sonrası üyelik onayı">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Ziyaret sonrası üyelik onayı</h2>
      <Button size="sm" variant="outline" disabled={loading || pending !== null}
        onClick={reload}>Ziyaretleri yenile</Button>
    </div>
    {origin === 'visit-tasks' && <Link className="inline-block text-sm font-medium text-indigo-700 underline" to="/dashboard">Ziyaret ve teklif görevlerime dön</Link>}
    {origin === 'tracking' && <Link className="inline-block text-sm font-medium text-indigo-700 underline"
      to={'/group-management?' + new URLSearchParams({ tab: 'applications', group: groupId, section: 'tracking' })}>
      Üyelik takibine dön
    </Link>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Ziyaretler yükleniyor…</p>}
    {visitId && !loading && !hasSelected && result?.enabled && !error && <p>Seçilen ziyaret karar listesinde bulunamadı.</p>}
    {result?.enabled && (
      result.visits.length ? <ul className="divide-y">
        {result.visits.map(visit => {
          const selected = visit.id === visitId;
          const canDecide = result.canDecide !== false;
          const closed = visit.visit_status === 'CANCELLED' || (visit.visit_status === 'NO_SHOW' && !visit.can_reopen);
          const disabled = loading || pending !== null;
          return <li key={visit.id} ref={selected ? selectedRow : null} tabIndex={selected ? -1 : undefined}
            className={'flex scroll-mt-24 flex-wrap items-center justify-between gap-3 py-3' + (selected ? ' rounded bg-indigo-50 px-3' : '')}>
            <div className="min-w-0">
              <p className="break-words font-medium">{visit.name}</p>
              <p className="break-words text-sm text-gray-600">
                {visit.profession} · <time dateTime={visit.visited_at}>{visitTime.format(new Date(visit.visited_at))}</time>
              </p>
              {visit.visit_close_note && <p className="break-words text-sm text-gray-600">{visit.visit_close_note}</p>}
            </div>
            {visit.approved ? <div className="space-y-1">
              <p>{visit.offer_status ? offerLabels[visit.offer_status] : offerLabels.OFFERED}</p>
              {visit.offer_expires_at && visit.offer_status && offerStatusesWithDeadline.has(visit.offer_status) &&
                <p className="text-sm text-gray-600">
                  Teklif bitişi <time dateTime={visit.offer_expires_at}>{visitTime.format(new Date(visit.offer_expires_at))}</time>
                </p>}
              {visit.offer_status === 'EXPIRED' && visit.offer_id && canDecide && <Button disabled={disabled}
                onClick={() => run(visit.id, () => api.approveMembershipAfterVisit(groupId, visit.id, visit.offer_id ?? undefined))}>
                Teklifi yenile
              </Button>}
              {result.canDecide === false && visit.offer_status === 'PAYMENT_REVIEW' &&
                <Link className="block text-sm text-indigo-700 underline" to="/admin/membership-records#payment-reviews">
                  Ödeme inceleme kuyruğunu aç
                </Link>}
            </div>
              : closed ? <span>{visit.visit_status === 'CANCELLED' ? 'İptal edildi' : 'Katılmadı'}</span>
                : <div className="flex flex-wrap items-center gap-2">
                  {visit.verification_available === false ? <span>Ziyaret planlandı</span> : canDecide && visit.visit_status !== 'NO_SHOW' &&
                    <Button disabled={disabled} onClick={() => run(visit.id, () => visit.attendance_verified
                      ? api.approveMembershipAfterVisit(groupId, visit.id) : api.verifyMembershipVisit(groupId, visit.id))}>
                      {pending === visit.id ? 'Kaydediliyor…' : visit.attendance_verified ? 'Üye olabilir' : 'Ziyareti doğrula'}
                    </Button>}
                  {!canDecide && visit.verification_available !== false && visit.visit_status !== 'NO_SHOW' &&
                    <span>Grup başkanının işlemi bekleniyor</span>}
                  {visit.can_reopen && visit.verification_available !== false &&
                    <Button variant="outline" disabled={disabled}
                      onClick={() => setReopening({ visitId: visit.id, outcome: 'NO_SHOW', note: '' })}>
                      Katılmadı, yeni tarih aç
                    </Button>}
                  {visit.can_reopen && visit.visit_status !== 'NO_SHOW' &&
                    <Button variant="outline" disabled={disabled}
                      onClick={() => setReopening({ visitId: visit.id, outcome: 'CANCELLED', note: '' })}>
                      İptal et ve yeni tarih aç
                    </Button>}
                </div>}
            {reopening?.visitId === visit.id && <div className="w-full space-y-2 rounded border border-slate-200 p-3">
              <p className="text-sm font-medium">{reopening.outcome === 'NO_SHOW' ? 'Katılmadı olarak kaydet' : 'İptal olarak kaydet'}</p>
              <label className="block text-sm">Açıklama (isteğe bağlı)
                <textarea className="mt-1 block w-full rounded border border-slate-300 p-2" maxLength={500}
                  value={reopening.note} disabled={disabled}
                  onChange={event => setReopening({ ...reopening, note: event.target.value })} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={disabled} onClick={() => run(visit.id,
                  () => api.reopenMembershipVisit(groupId, visit.id, reopening.outcome, reopening.note))}>
                  Sonucu kaydet ve yeni tarih aç
                </Button>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => setReopening(undefined)}>Vazgeç</Button>
              </div>
            </div>}
          </li>;
        })}
      </ul> : <p>Planlanmış veya üyelik kararı için kaydedilmiş ziyaret bulunmuyor.</p>
    )}
  </section>;
}
