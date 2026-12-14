import { useEffect, useState } from 'react';
import { api, type MembershipDegreeReviewPage } from '../api/api';
import { membershipDegrees } from '../config/membershipDegrees';
import { Button } from '../shared/Button';

const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

function ReviewDate({ value }: { value: string }) {
  return <time dateTime={value}>{dateLabel.format(new Date(value))}</time>;
}

export function MembershipDegreeReview() {
  const [result, setResult] = useState<MembershipDegreeReviewPage | null>(null);
  const [failure, setFailure] = useState(false);
  const [revision, setRevision] = useState(0);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors.at(-1) ?? null;

  function resetRead() {
    setFailure(false);
    setResult(null);
  }

  useEffect(() => {
    let active = true;
    api.getMembershipDegreeReview(cursor).then(page => {
      if (active) setResult(page);
    }).catch(() => {
      if (active) setFailure(true);
    });
    return () => { active = false; };
  }, [cursor, revision]);

  if (result?.enabled === false) return null;

  return (
    <section aria-labelledby="degree-review-title" className="mb-6 rounded-lg border border-slate-200 bg-white px-5 py-4">
      <details>
        <summary className="w-fit cursor-pointer rounded font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600">
          <h2 id="degree-review-title" className="inline">Üyelik derecesi değerlendirmesi</h2>
        </summary>
        <div className="pt-4">
          {!result && !failure && <p role="status" className="text-sm text-slate-700">Üyeler yükleniyor…</p>}
          {failure && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-red-800">Üyeler yüklenemedi.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => {
                resetRead();
                setRevision(value => value + 1);
              }}>Tekrar dene</Button>
            </div>
          )}
          {result?.enabled && (
            <>
              {!result.members.length && <p className="text-sm text-slate-700">
                {cursor ? 'Bu sayfada üye kalmadı.' : 'Değerlendirme için aktif üye kaydı bulunamadı.'}
              </p>}
              {result.members.length > 0 && (
                <ul className="divide-y divide-slate-200 border-y border-slate-200">
                  {result.members.map(member => {
                    const degree = membershipDegrees.find(entry => entry.id === member.degree);
                    return (
                      <li key={member.offerId} className="grid gap-2 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
                        <div className="min-w-0 break-words">
                          <p className="font-semibold text-slate-900">{member.name}</p>
                          <p className="text-slate-700">{member.groupName}</p>
                        </div>
                        <p className="font-medium text-slate-900">
                          {degree ? `Derece ${degree.id} · ${degree.name}` : 'Yeni Üye'}
                          {member.gift && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Hediye üyelik</span>}
                        </p>
                        <dl className="text-slate-700">
                          <dt className="text-xs">Başkan onayı</dt>
                          <dd>{member.approvedAt ? <ReviewDate value={member.approvedAt} /> : 'Bekliyor'}</dd>
                          <select aria-label={member.name + ' için derece ata'} className="mt-1 rounded border border-slate-300 bg-white p-1.5" value=""
                            onChange={async event => {
                              const next = event.target.value;
                              if (!next || !confirm(member.name + ' için Derece ' + next + ' verilsin mi? Giriş adımları ve başkan onayı atlanır, üyeye bildirim gitmez.')) return;
                              try { await api.approveDegreeAsAdmin(member.offerId, next); setRevision(value => value + 1); }
                              catch (error: any) { alert(error?.message || 'Derece verilemedi. Tekrar deneyin.'); }
                            }}>
                            <option value="">Derece ata…</option>
                            {membershipDegrees.map(entry => <option key={entry.id} value={entry.id}>Derece {entry.id} · {entry.name}</option>)}
                          </select>
                        </dl>
                        <dl className="text-slate-700">
                          <dt className="text-xs">Giriş eğitimi katkısı</dt>
                          <dd>
                            {member.trainingContribution.count} görüşme
                            {member.trainingContribution.lastCompletedAt && (
                              <> · <ReviewDate value={member.trainingContribution.lastCompletedAt} /></>
                            )}
                          </dd>
                        </dl>
                      </li>
                    );
                  })}
                </ul>
              )}
              {(cursors.length > 1 || result.nextCursor) && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {cursors.length > 1 && <Button type="button" variant="outline" size="sm" onClick={() => {
                    resetRead();
                    setCursors(current => current.slice(0, -1));
                  }}>Önceki sayfa</Button>}
                  {result.nextCursor && <Button type="button" variant="outline" size="sm" onClick={() => {
                    resetRead();
                    setCursors(current => [...current, result.nextCursor]);
                  }}>Sonraki sayfa</Button>}
                </div>
              )}
            </>
          )}
        </div>
      </details>
    </section>
  );
}
