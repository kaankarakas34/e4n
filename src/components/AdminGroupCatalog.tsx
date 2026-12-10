import {useEffect,useRef,useState} from 'react';
import gsap from 'gsap';
import {useGSAP} from '@gsap/react';
import {CountUp,Loading,Reveal,Underline,still} from '../shared/motion';
import {Link,useLocation} from 'react-router-dom';
import {useAuthStore} from '../stores/authStore';
import {adminGroupCatalogApi,filterGroupCatalog} from '../api/adminGroupCatalog';
import type {GroupCatalog} from '../api/adminGroupCatalog';
import {directoryStatus} from '../api/adminMemberDirectory';
import {Button} from '../shared/Button';
const groupLink='mt-1 inline-flex min-h-11 items-center font-semibold underline decoration-e4n-red decoration-2 underline-offset-4';
export function AdminGroupCatalog({onCreate,refreshVersion}:{onCreate:()=>void;refreshVersion:number}) {
  const {user,token}=useAuthStore();const context=`${user?.id}:${user?.role}:${token}`;
  const location=useLocation();
  const visitCandidate=location.state?.introVisit;
  const [data,setData]=useState<GroupCatalog|null>(null),[loadedFor,setLoadedFor]=useState(''),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  const [search,setSearch]=useState(''),[status,setStatus]=useState('ALL');
  const seats=useRef<HTMLDivElement>(null);
  // Satırlar sırayla gelir, 35 koltuk tek tek yerine oturur.
  const shownKey=loadedFor===context?filterGroupCatalog(data?.groups??[],search,status).map(g=>g.id).join():'';
  useGSAP(()=>{
    if(!shownKey||still()||!seats.current)return;
    gsap.from(seats.current.querySelectorAll('article'),{opacity:0,y:18,duration:0.45,stagger:0.08,ease:'power3.out',clearProps:'all'});
    seats.current.querySelectorAll('[role="img"]').forEach((row,index)=>gsap.from(row.children,{scale:0,duration:0.4,delay:index*0.08,stagger:0.018,ease:'back.out(2.5)',clearProps:'transform'}));
  },{dependencies:[shownKey],revertOnUpdate:true});
  useEffect(()=>{let cancelled=false;setData(null);setLoadedFor('');setError('');setSearch('');setStatus('ALL');
    if(user?.role==='ADMIN'&&token)adminGroupCatalogApi.read(user.id).then(result=>{if(!cancelled){setData(result);setLoadedFor(context);}}).catch(()=>{if(!cancelled)setError('Grup kataloğu yüklenemedi. Tekrar deneyin.');});
    return()=>{cancelled=true;};
  },[context,user?.id,user?.role,token,refresh,refreshVersion]);
  if(user?.role!=='ADMIN')return <p>Erişim Kısıtlı</p>;
  if(!token)return <p role="alert">Oturum bulunamadı. Yeniden giriş yapın.</p>;
  const choosingGroup=visitCandidate?.ownerId===user.id && typeof visitCandidate.email==='string';
  const visitOperations = new URLSearchParams(location.search).get('membership') === 'visits';
  const allGroups=data?.groups??[];
  const groups=choosingGroup || visitOperations ? allGroups.filter(group=>group.status==='ACTIVE'):allGroups;
  const rows=filterGroupCatalog(groups,search,status);
  const statuses=[...new Set(groups.map(g=>g.status).filter((s):s is string=>s!==null))].sort();
  return <section aria-label="Grup kataloğu" className="space-y-5"><div className="flex flex-wrap justify-between gap-3"><h2 className="text-2xl font-bold">Grup Kataloğu</h2><div className="flex gap-2"><Button variant="outline" onClick={()=>setRefresh(n=>n+1)}>Kataloğu yenile</Button><Button onClick={onCreate}>Grup Oluştur</Button></div></div>
    {choosingGroup && <div className="rounded-lg border bg-white p-4">
      <p className="break-words font-medium">{visitCandidate.email} için ziyaret grubu seçin.</p>
      <Link className="text-sm text-indigo-700 underline" to="/admin/membership-journey#tanisma-istekleri">Tanışma isteklerine dön</Link>
    </div>}
    {visitOperations && <Link className="text-sm text-indigo-700 underline" to="/admin/membership-journey?section=visits">Üyelik Sürecine dön</Link>}
    <p className="text-sm text-gray-600">Sayılar mevcut hesaba bağlı üyelik kayıtlarını gösterir. Aktif kayıt, grup durumu ve kabul hakkı ayrı konulardır; dönem ayı veya yeni hak hesaplanmaz.</p>
    {error?<div role="alert"><p>{error}</p><Button onClick={()=>setRefresh(n=>n+1)}>Grupları tekrar yükle</Button></div>:loadedFor!==context?<Loading/>:<>
      <p>Okuma zamanı: {new Date(data!.asOf).toLocaleString('tr-TR')} · Toplam {groups.length} grup</p>
      <div className="grid sm:grid-cols-2 gap-3"><label>Grup ara<input aria-label="Grup ara" className="border rounded p-2 w-full" value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Grup durumu<select aria-label="Grup durumu filtresi" className="border rounded p-2 w-full" value={status} onChange={e=>setStatus(e.target.value)}><option value="ALL">Tüm durumlar</option><option value="UNKNOWN">Durum bilinmiyor</option>{statuses.map(s=><option key={s} value={`VALUE:${s}`}>{directoryStatus(s)}</option>)}</select></label></div>
      <p>Filtrede {rows.length} grup</p>
      {/* Her grup 35 koltuk: siyah = dolu üye koltuğu, kırmızı = talep kaydı, çember = boş */}
      {rows.length>0&&<div ref={seats} className="rounded-[20px] bg-e4n-white p-5 text-e4n-black sm:p-8">
        <p className="font-display text-4xl font-black leading-[1.05] tracking-[-0.045em] sm:text-5xl"><CountUp value={rows.reduce((n,g)=>n+g.capacity.available_seats,0)}/> boş koltuk.</p>
        <p className="mt-2 text-base"><Reveal blur>Her grupta 35 kişi,</Reveal> <Underline>her meslekten tek temsilci.</Underline></p>
        <div className="mt-7 border-t border-e4n-black">
        {rows.map(g=>{
        const full=Math.min(35,g.capacity.member_records),asked=Math.min(35-full,g.requested_records);
        return <article key={g.id} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-4 border-b border-e4n-black py-6 xl:grid-cols-[minmax(200px,1fr)_auto_110px]">
          <div className="min-w-0">
            <h3 className="break-words text-[22px] font-bold tracking-[-0.03em]">{g.name}</h3>
            <p className="text-sm">Grup durumu: {directoryStatus(g.status)}</p>
            {choosingGroup
              ? <Link className={groupLink} to={`/admin/groups/${g.id}?tab=applications`}
                state={{introVisit:visitCandidate}} aria-label={g.name+' grubunu seç'}>Bu grubu seç</Link>
              : <Link className={groupLink} to={`/admin/groups/${g.id}` + (visitOperations ? '?tab=applications' : '')}>
                {visitOperations ? 'Ziyaret ve teklif işlemlerini aç' : 'Grup detayını aç'}
              </Link>}
          </div>
          <p className="text-right xl:order-last">
            <b className="block text-[44px] font-extrabold leading-none tracking-[-0.05em]"><CountUp value={g.capacity.member_records}/></b>
            <span className="text-sm">/ 35 dolu</span>
          </p>
          <div className="col-span-2 min-w-0 xl:col-span-1 xl:max-w-[290px]">
            <div role="img" aria-label={`35 koltuğun ${full} tanesi dolu`} className="grid w-max grid-cols-12 gap-1.5">
              {Array.from({length:35},(_,i)=><i key={i} className={'h-4 w-4 rounded-full border-[1.5px] '+(i<full?'border-e4n-black bg-e4n-black':i<full+asked?'border-e4n-red bg-e4n-red':'border-e4n-muted')}/>)}
            </div>
            <p className="mt-2 text-xs">Kapasite: {g.capacity.member_records} / 35 üye · Başkan: {g.capacity.president_records}</p>
            {g.capacity.role_ambiguous?<p role="alert" className="text-sm font-semibold">Başkan kayıtları çelişiyor. Kabul öncesi kontrol gerekli.</p>:g.capacity.member_records>35?<p role="alert" className="text-sm font-semibold">Mevcut grup kapasiteyi aşıyor.</p>:<p className="text-xs">Boş üye koltuğu: {g.capacity.available_seats}</p>}
            <p className="mt-1 text-xs">{[['Toplam kayıt',g.total_records],['Aktif kayıt',g.active_records],['Talep kaydı',g.requested_records],['Diğer durum',g.other_records],['Durum bilinmiyor',g.unknown_records]].map(([label,n])=>`${label}: ${n}`).join(' · ')}</p>
          </div>
        </article>;})}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">{[['bg-e4n-black border-e4n-black','Dolu koltuk'],['bg-e4n-red border-e4n-red','Talep var'],['border-e4n-muted','Boş']].map(([dot,label])=><span key={label} className="inline-flex items-center gap-2"><i aria-hidden="true" className={'h-4 w-4 rounded-full border-[1.5px] '+dot}/>{label}</span>)}</p>
      </div>}
      {!groups.length?<p className="p-8 text-center">{choosingGroup?'Ziyaret için aktif grup bulunamadı.':'Henüz hiç grup yok.'}</p>:!rows.length?<p className="p-8 text-center">Bu filtrede grup bulunamadı.</p>:null}
    </>}
  </section>;
}
