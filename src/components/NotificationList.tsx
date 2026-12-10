import {useNotificationStore} from '../stores/notificationStore';
import {useAuthStore} from '../stores/authStore';
import {Link} from 'react-router-dom';
import {readCalendarMeetingTarget} from '../utils/calendarDates';

function MembershipNotificationLink({url}:{url?:string|null}) {
 if(url==='/admin#tanisma-istekleri')return <Link to="/admin/membership-journey#tanisma-istekleri" className="block underline">Tanışma isteklerini aç</Link>;
 if(url&&/^\/admin\?introRequest=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}#tanisma-istekleri$/i.test(url))
  return <Link to={url.replace('/admin?', '/admin/membership-journey?')} className="block underline">İlgili tanışma isteğini aç</Link>;
 if(url&&/^\/group-management\?tab=membership-intro-requests&group=[0-9a-f-]{36}&introRequest=[0-9a-f-]{36}#tanisma-istekleri$/i.test(url))
  return <Link to={url} className="block underline">Atanan tanışma isteğini aç</Link>;
 if(url==='/admin/membership-records#payment-reviews')return <Link to={url} className="block underline">Ödeme inceleme kuyruğunu aç</Link>;
 if(url&&/^\/admin\/membership-records\?paymentReview=[a-zA-Z0-9-]{1,255}#payment-reviews$/.test(url))
  return <Link to={url} className="block underline">İlgili ödeme incelemesini aç</Link>;
 if(url?.startsWith('/group-management?tab=applications&group=')){
  const visit=new URLSearchParams(url.slice(url.indexOf('?')+1)).has('visit');
  return <Link to={url} className="block underline">{visit?'Ziyaret kaydını aç':'Gelen grup başvurularını aç'}</Link>;
 }
 if(url?.startsWith('/group-management?tab=intro-tasks&group='))return <Link to={url} className="block underline">İlk birebir görevini aç</Link>;
 if(url?.startsWith('/group-management?tab=orientation-review&group='))return <Link to={url} className="block underline">Yeni Üye değerlendirmesini aç</Link>;
 if(url==='/dashboard')return <Link to={url} className="block underline">Üye ana sayfasını aç</Link>;
 if(url==='/membership')return <Link to={url} className="block underline">Üyelik durumunu aç</Link>;
 if(url==='/activities')return <Link to={url} className="block underline">Takvimi aç</Link>;
 if(url?.startsWith('/activities?')&&readCalendarMeetingTarget(new URLSearchParams(url.slice('/activities?'.length))))
  return <Link to={url} className="block underline">Birebiri takvimde aç</Link>;
 return null;
}
export function NotificationList(){
 const {notifications,total,unreadCount,isLoading,isSaving,error,fetchNotifications,markAsRead,markAllAsRead}=useNotificationStore();const owner=useAuthStore(s=>s.user?.id);
 return <section aria-label="Bildirim listesi" className="p-3 text-sm">
  <div className="flex justify-between gap-2 mb-2"><span>{error?'Sayı doğrulanamadı':isLoading?'Sayı yükleniyor…':`${unreadCount} okunmamış`}</span><button disabled={isLoading||isSaving||!owner} onClick={()=>owner&&fetchNotifications(owner)}>Yenile</button></div>
  {error&&<p role="alert" className="text-red-700 mb-2">{error}</p>}
  {isLoading?<p role="status">Bildirimler yükleniyor…</p>:!error&&!notifications.length?<p>Bildiriminiz yok.</p>:null}
  {unreadCount>0&&<button disabled={isLoading||isSaving} className="mb-3 underline" onClick={()=>markAllAsRead()}>Tümünü okundu işaretle</button>}
  <div className="max-h-80 overflow-auto">{!isLoading&&notifications.map(n=>
    <article key={n.id} className={`p-3 border-b ${n.read?'bg-white':'bg-blue-50'}`}>
      <h3 className="font-semibold">{n.title}</h3>
      <p className="whitespace-pre-wrap break-words">{n.message}</p>
      <time dateTime={n.created_at} className="text-xs text-gray-500">{new Date(n.created_at).toLocaleString('tr-TR')}</time>
      {!n.read&&<button disabled={isSaving} onClick={()=>markAsRead(n.id)} className="block underline">Okundu işaretle</button>}
      <MembershipNotificationLink url={n.action_url} />
      {n.action_url==='/chapter-management'&&<Link to={n.action_url} className="block underline">Başvurularımı aç</Link>}
      {n.action_url?.startsWith('/groups/')&&<Link to={n.action_url} className="block underline">Grubumu görüntüle</Link>}
      {n.type==='MESSAGE'&&<Link to="/messages" className="block underline">Mesajları aç</Link>}
    </article>
  )}</div>
  {!isLoading&&total>notifications.length&&<p className="text-xs mt-2">{total} bildirimin son {notifications.length} kaydı gösteriliyor.</p>}
 </section>;
}
