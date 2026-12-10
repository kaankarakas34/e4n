import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {useAuthStore} from '../stores/authStore';
import {accountMembershipScopes, membershipRecordsApi, expiryRecord, type AccountDirectoryPage,
  type AccountMembershipScope, type MembershipRecords as Records} from '../api/membershipRecords';
import {invoicesApi} from '../api/invoices';
import {Button} from '../shared/Button';
const value=(v:string|null)=>v===null?'Kayıt yok':v;
const date=(v:string|null)=>v?new Date(v).toLocaleString('tr-TR'):'Kayıt yok';

function PaymentReviewQueue({ owner, invoiceId, busy, onSelect }: {
  owner: string; invoiceId: string | null; busy: boolean; onSelect: (id: string) => void;
}) {
  const location = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  const addedReview = useRef<HTMLLIElement>(null);
  const [page, setPage] = useState<Awaited<ReturnType<typeof membershipRecordsApi.paymentReviews>> | null>(null);
  const [query, setQuery] = useState<{ after: string | null }>({ after: null });
  const [error, setError] = useState<'retry' | 'restart' | null>(null);
  const [loading, setLoading] = useState(true);
  const [addedId, setAddedId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const { after } = query;
    membershipRecordsApi.paymentReviews(owner, invoiceId, after).then(result => {
      if (!current) return;
      setPage(previous => after && previous
        ? { ...result, reviews: [...previous.reviews, ...result.reviews] } : result);
      if (after) setAddedId(result.reviews[0]?.id ?? null);
    }).catch((failure: unknown) => {
      if (!current) return;
      const status = failure instanceof Error && 'status' in failure ? failure.status : null;
      if (status === 401 || status === 403) setPage(null);
      setError(status === 400 && after ? 'restart' : 'retry');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [owner, invoiceId, query]);

  useEffect(() => {
    if (invoiceId !== null || location.hash === '#payment-reviews') {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    }
  }, [invoiceId, location.hash, location.key]);
  useEffect(() => { if (addedId) addedReview.current?.focus(); }, [addedId]);

  function load(after: string | null) {
    if (loading) return;
    setAddedId(null);
    setError(null);
    setLoading(true);
    setQuery({ after });
  }

  return <section aria-labelledby="payment-reviews" className="space-y-3 rounded border border-amber-300 bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h2 id="payment-reviews" ref={heading} tabIndex={-1} className="scroll-mt-24 text-xl font-bold">
        {invoiceId === null ? 'Üyelik incelemesi bekleyen ödemeler' : 'Ödeme incelemesi'}
      </h2>
      {invoiceId !== null && <Link to="/admin/membership-records#payment-reviews" className="font-medium underline">
        Tüm bekleyen ödemeleri göster
      </Link>}
    </div>
    {loading && <p role="status">Ödeme incelemeleri yükleniyor…</p>}
    {error && <div className="space-y-2 text-red-800" role="alert">
      <p>{error === 'restart' ? 'İnceleme listesi değişti. Listeyi baştan yükleyin.' : 'Ödeme incelemeleri yüklenemedi.'}</p>
      <Button variant="outline" onClick={() => load(error === 'restart' ? null : query.after)}>
        {error === 'restart' ? 'Listeyi baştan yükle' : 'Tekrar dene'}
      </Button>
    </div>}
    {page && !loading && !error && !page.reviews.length &&
      <p>{invoiceId === null ? 'İnceleme bekleyen ödeme yok.' : 'Bu ödeme için açık inceleme kaydı yok.'}</p>}
    {page && page.reviews.length > 0 && <ul className="divide-y divide-gray-200" aria-busy={loading}>
      {page.reviews.map(payment => <li key={payment.id} tabIndex={-1}
        ref={payment.id === addedId ? addedReview : undefined} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="break-words font-semibold">{payment.account_name ?? 'Hesap kaydı bulunamadı'}</p>
          {payment.kind === 'ACTIVATION_BLOCKED' || payment.kind === 'EXPIRED_OFFER_PAYMENT' ? <>
            <p className="break-words text-sm font-medium">{payment.group_name} · {payment.kind === 'ACTIVATION_BLOCKED'
              ? 'Aktivasyon bekliyor' : 'Ödeme sonucu bekleniyor'}</p>
            <p className="break-words text-sm text-gray-700">{payment.reason}</p>
          </> : <p className="text-sm font-medium">Önceki üyelik akışından gelen ödeme</p>}
          <p className="break-all text-sm text-gray-700">{payment.id}</p>
          <p className="text-sm text-gray-700">{value(payment.amount)} TL · <time dateTime={payment.review_at}>{date(payment.review_at)}</time></p>
        </div>
        {payment.user_id && payment.account_name !== null &&
          <Button variant="outline" disabled={busy} onClick={() => payment.user_id && onSelect(payment.user_id)}>Hesap kayıtlarını aç</Button>}
      </li>)}
    </ul>}
    {page?.next && !error && <Button variant="outline" disabled={loading} onClick={() => load(page.next)}>
      Daha fazla inceleme göster
    </Button>}
  </section>;
}

function AccountDirectory({ owner, revision, busy, onSelect }: {
  owner: string; revision: number; busy: boolean; onSelect: (id: string) => void;
}) {
  const scopeId = useId();
  const [input, setInput] = useState('');
  const [page, setPage] = useState<AccountDirectoryPage | null>(null);
  const [canClassify, setCanClassify] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'reload' | 'retry' | 'forbidden' | null>(null);
  const [query, setQuery] = useState<{ search: string; scope: AccountMembershipScope | null; cursors: (string | null)[] }>({
    search: '', scope: null, cursors: [null],
  });

  useEffect(() => {
    let current = true;
    const { search, scope, cursors } = query;
    setPage(null);
    setError(null);
    setLoading(true);
    membershipRecordsApi.directory(owner, search, scope, cursors.at(-1) ?? null).then(result => {
      if (!current) return;
      setCanClassify(result.canClassify);
      setPage(result);
    }).catch((failure: unknown) => {
      if (!current) return;
      const status = failure instanceof Error && 'status' in failure ? failure.status : null;
      if (status === 401 || status === 403) {
        setCanClassify(false);
        setError('forbidden');
      } else setError(status === 400 ? 'reload' : 'retry');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [owner, query, revision]);

  function load(next: typeof query) {
    setError(null);
    setPage(null);
    setLoading(true);
    setQuery(next);
  }

  return <section aria-label="Hesap kayıtları" className="space-y-3">
    <h2 className="text-xl font-bold">Hesap kayıtları</h2>
    {error !== 'forbidden' && <div className="flex flex-wrap items-end gap-3">
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        load({ ...query, search: input.trim(), cursors: [null] });
      }}>
        <label className="block text-sm font-medium">Hesap ara
          <input className="mt-1 block rounded border p-2" maxLength={160} placeholder="Ad veya e-posta"
            value={input} onChange={event => setInput(event.target.value)} />
        </label>
        <Button type="submit" variant="outline" disabled={loading}>Ara</Button>
      </form>
      {canClassify && <div>
        <label htmlFor={scopeId} className="block text-sm font-medium">Üyelik kaydı türü</label>
        <select id={scopeId} className="mt-1 rounded border bg-white p-2" value={query.scope ?? ''} onChange={event => {
          const selected = event.currentTarget.value as AccountMembershipScope | '';
          load({ ...query, scope: selected || null, cursors: [null] });
        }}>
          <option value="">Tüm hesaplar</option>
          {Object.entries(accountMembershipScopes).map(([scope, label]) => <option key={scope} value={scope}>{label}</option>)}
        </select>
      </div>}
    </div>}
    {loading && <p role="status">Hesaplar yükleniyor…</p>}
    {error && <div role="alert" className="space-y-2">
      <p>{error === 'forbidden' ? 'Hesap kayıtlarına erişim yetkisi bulunamadı.'
        : error === 'reload' ? 'Hesap listesi değişti. İlk sayfadan başlayın.' : 'Hesaplar yüklenemedi.'}</p>
      {error !== 'forbidden' && <Button variant="outline" onClick={() => load(error === 'reload'
        ? { ...query, scope: null, cursors: [null] } : { ...query })}>
        {error === 'reload' ? 'Listeyi baştan aç' : 'Tekrar dene'}
      </Button>}
    </div>}
    {page && <>
      <p>{page.total} eşleşen hesap · Hesaba bağlanmamış ödeme kaydı {page.unownedPayments}</p>
      {page.accounts.length ? <div className="overflow-x-auto">
        <table className="w-full bg-white text-sm">
          <thead><tr>
            {['Hesap', ...(page.canClassify ? ['Üyelik kaydı'] : []), 'Hesap durumu', 'Kayıtlı plan', 'Bitiş zamanı', 'İşlem']
              .map(label => <th key={label} className="p-3 text-left">{label}</th>)}
          </tr></thead>
          <tbody>{page.accounts.map(account => <tr key={account.id} className="border-t">
            <td className="p-3">{account.name}<p>{account.email}</p></td>
            {page.canClassify && <td className="p-3">{account.membershipScope && accountMembershipScopes[account.membershipScope]}</td>}
            <td className="p-3">{value(account.account_status)}</td>
            <td className="p-3">{value(account.subscription_plan)}</td>
            <td className="p-3">{date(account.subscription_end_date)}<p>{expiryRecord(account,page.asOf)}</p></td>
            <td className="p-3"><Button disabled={busy} aria-label={'Hesap kayıtlarını göster: '+account.name}
              onClick={() => onSelect(account.id)}>Kayıtları Göster</Button></td>
          </tr>)}</tbody>
        </table>
      </div> : <p>Eşleşen hesap yok.</p>}
      <div className="flex flex-wrap gap-2">
        {query.cursors.length > 1 && <Button variant="outline" onClick={() => load({ ...query, cursors: query.cursors.slice(0, -1) })}>Önceki hesap sayfası</Button>}
        {page.next && <Button variant="outline" onClick={() => load({ ...query, cursors: [...query.cursors, page.next] })}>Sonraki hesap sayfası</Button>}
      </div>
    </>}
  </section>;
}

export function MembershipRecords({admin=false}:{admin?:boolean}){
 const location=useLocation();
 const actor=useAuthStore(s=>s.user),token=useAuthStore(s=>s.token),navigate=useNavigate(),epoch=useRef(0);
 const paymentReviewId=admin?new URLSearchParams(location.search).get('paymentReview'):null;
 const sessionKey=actor?.id+'|'+actor?.role+'|'+token+'|'+admin;
 const key=JSON.stringify([sessionKey,paymentReviewId]);
 const [state,setState]=useState<{key:string;detail:Records}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [reviewRevision,setReviewRevision]=useState(0);
 const data=state?.key===key?state:null;
 const owner = actor?.id;
 const current=useCallback(()=>{const s=useAuthStore.getState();return s.user?.id+'|'+s.user?.role+'|'+s.token+'|'+admin===sessionKey;},
  [admin,sessionKey]);
 const load=useCallback(async()=>{
  const n=++epoch.current;setState(null);setError('');
  if (!owner || admin) {setBusy(false);return;}
  setBusy(true);
  try{
   const detail=await membershipRecordsApi.read(owner);
   if(n===epoch.current&&current())setState({key,detail});
  }catch{if(n===epoch.current&&current())setError('Üyelik ve ödeme kayıtları yüklenemedi. Tekrar deneyin.');}
  finally{if(n===epoch.current&&current())setBusy(false);}
 },[admin,current,key,owner]);
 useEffect(()=>{void load();return()=>{epoch.current+=1;};},[load]);
 async function select(id:string){
  if(busy||!actor||!current())return;
  const n=++epoch.current;
  setState(null);setBusy(true);setError('');
  try{
   const detail=await membershipRecordsApi.read(actor.id,id,true);
   if(n===epoch.current&&current())setState({key,detail});
  }catch{
   if(n===epoch.current&&current())setError('Hesap kayıtları yüklenemedi. Hesabı tekrar seçin.');
  }finally{if(n===epoch.current&&current())setBusy(false);}
 }
 async function download(i:Records['invoices'][number]){if(!data?.detail||busy||!current())return;const n=epoch.current;setBusy(true);setError('');try{const blob=await invoicesApi.download('/api/invoices/'+i.id);if(n!==epoch.current||!current())return;if(blob.size!==i.size_bytes)throw Error('Invoice size differs');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=i.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{if(n===epoch.current&&current())setError('Fatura dosyası doğrulanamadı veya indirilemedi.');}finally{if(n===epoch.current&&current())setBusy(false);}}
 const selectedPanel=useRef<HTMLElement>(null);
 const selected=data?.detail;
 useEffect(()=>{if(admin&&selected)selectedPanel.current?.scrollIntoView({block:'start'});},[admin,selected]);
 if(admin&&actor?.role!=='ADMIN')return <p className="p-8">Bu ekran için yönetici yetkisi gerekir.</p>;
 return <main className="max-w-7xl mx-auto p-8 space-y-5"><div className="flex flex-wrap justify-between gap-3"><h1 className="text-2xl font-bold">{admin?'Üyelik ve Ödeme Kayıtları':'Üyelik ve Ödeme Kayıtlarım'}</h1><div className="flex gap-3"><Button onClick={()=>navigate(admin?'/admin/subscriptions':'/membership')}>{admin?'Üyelik Yönetimine Dön':'Üyelik Sayfasına Dön'}</Button><Button disabled={busy} onClick={()=>{setReviewRevision(value=>value+1);void load();}}>Kayıtları Yenile</Button></div></div>
 <p>Hesap durumu, üyelik bitişi ve ödeme kayıtları ayrı gösterilir. Bitiş tarihinin geçmesi, hesabın kısıtlandığı veya ödemenin eksik olduğu anlamına gelmez. Bu ekran hak değiştirmez ve ödeme başlatmaz.</p>
 {busy&&<p role="status">Kayıtlar yükleniyor…</p>}{error&&<p role="alert" className="p-3 bg-red-50 text-red-800">{error}</p>}
 {admin&&actor&&<PaymentReviewQueue key={key+':'+reviewRevision} owner={actor.id} invoiceId={paymentReviewId} busy={busy} onSelect={id=>void select(id)} />}
 {admin&&actor&&paymentReviewId===null&&<AccountDirectory key={key}
   owner={actor.id} revision={reviewRevision} busy={busy} onSelect={id=>void select(id)} />}
 {selected&&<><section ref={selectedPanel} className="scroll-mt-24 bg-white border rounded p-5 space-y-2"><h2 className="text-xl font-bold">Kayıtlı Hesap ve Üyelik</h2><p>{selected.account.name}</p><Button onClick={()=>navigate(admin?'/admin/membership-history/'+selected.account.id:'/membership-history')}>Grup Üyelik Geçmişini Gör</Button><p>Hesap durumu: {value(selected.account.account_status)} · Plan: {value(selected.account.subscription_plan)}</p><p>Bitiş: {date(selected.account.subscription_end_date)} · {expiryRecord(selected.account,selected.asOf)}</p><p className="text-sm">Veri zamanı: {date(selected.asOf)}</p></section>
 <section className="space-y-3"><h2 className="text-xl font-bold">Hesaba Bağlı Ödeme İşlemleri</h2><p>Gösterilen: {selected.payments.length} / Toplam: {selected.totals.payments}. İşlem türü ve durumu kayıtlı değerlerdir; fatura veya üyelik hakkıyla otomatik eşleştirilmez.</p>{!selected.payments.length?<p>Hesaba bağlı ödeme kaydı yok.</p>:<div className="overflow-x-auto"><table className="w-full bg-white text-sm"><thead><tr>{['İşlem','Tür','Plan','Kayıtlı tutar','Durum','Oluşturulma'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{selected.payments.map(p=><tr key={p.id} className="border-t"><td className="p-3 break-all">{p.id}</td><td className="p-3">{value(p.action_type)}</td><td className="p-3">{value(p.plan_id)}</td><td className="p-3">{value(p.amount)}</td><td className="p-3">{value(p.status)}{p.membership_review_at&&<p className="mt-1 text-sm font-semibold text-amber-900">Üyelik incelemesi bekliyor</p>}</td><td className="p-3">{date(p.created_at)}</td></tr>)}</tbody></table></div>}</section>
 <section className="space-y-3"><h2 className="text-xl font-bold">Hesaba Bağlı Faturalar</h2><p>Gösterilen: {selected.invoices.length} / Toplam: {selected.totals.invoices}. E-posta durumu gönderim kaydıdır; alıcının okuduğunu kanıtlamaz.</p>{!selected.invoices.length?<p>Kalıcı fatura kaydı yok.</p>:<ul className="space-y-2">{selected.invoices.map(i=><li key={i.id} className="border rounded bg-white p-3 flex flex-wrap justify-between gap-3"><span>{i.filename} · {i.size_bytes} bayt · {i.email_state} · {date(i.created_at)}</span><Button disabled={busy} onClick={()=>void download(i)} aria-label={'Faturayı indir: '+i.filename}>Faturayı İndir</Button></li>)}</ul>}</section>
 <section className="space-y-3"><h2 className="text-xl font-bold">Üyelik Hatırlatma Kayıtları</h2><p>Gösterilen: {selected.reminders.length} / Toplam: {selected.totals.reminders}. Mevcut hatırlatma işinin gönderim sonuçlarıdır.</p>{!selected.reminders.length?<p>Hatırlatma kaydı yok.</p>:<div className="overflow-x-auto"><table className="w-full bg-white text-sm"><thead><tr>{['Üyelik bitişi','Tetik günü','Gönderim kaydı','Başlangıç','Bitiş'].map(h=><th key={h} className="p-3 text-left">{h}</th>)}</tr></thead><tbody>{selected.reminders.map(r=><tr key={r.id} className="border-t"><td className="p-3">{date(r.subscription_end_date)}</td><td className="p-3">{r.trigger_days}</td><td className="p-3">{r.delivery_state}</td><td className="p-3">{date(r.claimed_at)}</td><td className="p-3">{date(r.completed_at)}</td></tr>)}</tbody></table></div>}</section></>}
 </main>;
}
