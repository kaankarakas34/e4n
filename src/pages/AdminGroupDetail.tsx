import { useEffect, useRef, useState } from 'react';
import { UserSelect } from '../components/UserSelect';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { Card, CardContent, CardHeader, CardTitle } from '../shared/Card';
import { Button } from '../shared/Button';
import { api } from '../api/api';
import { applicationError } from '../api/groupApplications';
import {useGroupMemberActions} from '../hooks/useGroupMemberActions';
import { useMembershipPilotMode } from '../hooks/useMembershipPilotMode';
import { adminGroupDetailApi, groupMoney, groupRecordStatus } from '../api/adminGroupDetail';
import type { AdminGroupDetailSnapshot, GroupDetailMember } from '../api/adminGroupDetail';
import { GroupMembershipPanel } from '../components/GroupMembershipPanel';
import { CoordinatorAssignment } from '../components/CoordinatorAssignment';
import { Layers, Users, ArrowLeft, BarChart3, DollarSign, Calendar, UserPlus, Trash2, Send, FileCheck } from 'lucide-react';

export function AdminGroupDetail() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, token } = useAuthStore();
    const legacyInvite = useMembershipPilotMode(user?.id, user?.role === 'ADMIN') === 'legacy';
    const visitCandidate = location.state?.introVisit;
    const initialVisitEmail = user?.role === 'ADMIN' && visitCandidate?.ownerId === user.id
        && typeof visitCandidate.email === 'string' ? visitCandidate.email : undefined;
    const [isSaving, setIsSaving] = useState(false);
    const [data, setData] = useState<any>(null);
    const [members, setMembers] = useState<any[]>([]); // Use 'members' to match rendering usage
    const [meetings, setMeetings] = useState<any[]>([]);
    const [visitors, setVisitors] = useState<any[]>([]);
    const [referrals, setReferrals] = useState<any[]>([]);
    const [snapshot, setSnapshot] = useState<AdminGroupDetailSnapshot | null>(null);
    const useSnapshot = user?.role === 'ADMIN' && true;
    const [synergy, setSynergy] = useState<any[]>([]);

    const [showEditModal, setShowEditModal] = useState(false);
    const [editForm, setEditForm] = useState({ 
        name: '', 
        meeting_day: '', 
        meeting_time: '', 
        meeting_link: '', 
        description: '', 
        meeting_dates: [] as string[],
        visitor_email_subject: '',
        visitor_email_template: ''
    });

    // Assignment Modal State
    const [assignModalOpen, setAssignModalOpen] = useState(false);
    const [targetRoleDef, setTargetRoleDef] = useState<any>(null);
    const [currentAssignee, setCurrentAssignee] = useState<any>(null);

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadedFor, setLoadedFor] = useState<string | null>(null);
    const [retryCount, setRetryCount] = useState(0);

    const typeLabel = 'Grup';
    const allowedRoles = ['ADMIN', 'PRESIDENT', 'VICE_PRESIDENT', 'SECRETARY_TREASURER'];
    const canRead = !!user && allowedRoles.includes(user.role);
    const readContext = `${user?.id}:${user?.role}:${token}:${id}`;

    const memberActions=useGroupMemberActions({scope:readContext,kind:'group',groupId:id,onMembers:setMembers,onRefresh:()=>setRetryCount(count=>count+1)});
    const [presidentBusy,setPresidentBusy]=useState(false);
    const [presidentNotice,setPresidentNotice]=useState({groupTitle:'',text:''});
    const presidentContext=useRef(readContext);presidentContext.current=readContext;
    const presidentLock=useRef(false);
    async function assignPresident(member: GroupDetailMember, expectedUserId: string | null) {
        if (presidentLock.current || !id || user?.role !== 'ADMIN') return;
        if (!confirm(`${member.full_name} bu grubun başkanı olarak atansın mı?`)) return;
        const context = readContext;
        presidentLock.current = true;
        setPresidentBusy(true);
        setPresidentNotice({groupTitle:'PRESIDENT',text:''});
        try {
            await api.assignGroupPresident(id, member.id, expectedUserId);
            if (presidentContext.current !== context) return;
            setAssignModalOpen(false);
            setPresidentNotice({groupTitle:'PRESIDENT',text:'Grup başkanı atandı.'});
            setRetryCount(count => count + 1);
        } catch (error) {
            if (presidentContext.current === context) {
                setAssignModalOpen(false);
                setPresidentNotice({groupTitle:'PRESIDENT',text:applicationError(error)});
                setRetryCount(count => count + 1);
            }
        } finally {
            presidentLock.current = false;
            setPresidentBusy(false);
        }
    }
    const restoreLock=useRef(false);
    const [restoring, setRestoring] = useState(false);
    const [restoreNotice, setRestoreNotice] = useState('');
    async function restoreMembership(member: GroupDetailMember) {
        if (restoreLock.current || !id || user?.role !== 'ADMIN' || !member.can_restore_membership) return;
        if (!confirm(`${member.full_name} için eksik üyelik kaydı tamamlansın mı? Abonelik süresi ve grup görevi korunur.`)) return;
        const context = readContext;
        restoreLock.current = true;
        setRestoring(true);
        setRestoreNotice('');
        try {
            await api.restoreGroupMembership(member.id, id, user.id);
            if (presidentContext.current === context) {
                setRestoreNotice(`${member.full_name} için üyelik kaydı tamamlandı.`);
                setRetryCount(count => count + 1);
            }
        } catch (error) {
            if (presidentContext.current === context) {
                setRestoreNotice(applicationError(error));
                setRetryCount(count => count + 1);
            }
        } finally {
            restoreLock.current = false;
            setRestoring(false);
        }
    }
    async function removePresident(userId:string,groupTitle:string,title:string){
        if(presidentLock.current||!id||user?.role!=='ADMIN')return;
        if(!confirm(`${title} atamasını kaldırmak istiyor musunuz? Üye grupta kalır.`))return;
        const context=readContext;presidentLock.current=true;setPresidentBusy(true);setPresidentNotice({groupTitle,text:''});
        try{await api.clearGroupLeadership(id,userId,groupTitle);if(presidentContext.current!==context)return;setPresidentNotice({groupTitle,text:'Görev ataması kaldırıldı.'});setRetryCount(count=>count+1);}
        catch{if(presidentContext.current===context){setPresidentNotice({groupTitle,text:'Görevden alma sonucu doğrulanamadı. Güncel listeyi kontrol edin.'});setRetryCount(count=>count+1);}}
        finally{presidentLock.current=false;setPresidentBusy(false);}
    }
    const currentContext = useRef(readContext); currentContext.current = readContext;
    useEffect(() => { setShowEditModal(false); setAssignModalOpen(false); setIsSaving(false); setPresidentNotice({groupTitle:'',text:''}); setRestoreNotice(''); }, [readContext]);

    // Dynamic Stats
    const stats = {
        totalTurnover: referrals.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0),
        totalReferrals: referrals.length,
        activeMembers: members.filter(m => m.status === 'ACTIVE').length,
    };

    const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'ATTENDANCE' | 'VISITORS' | 'APPLICATIONS' | 'REFERRALS' | 'MEETINGS'>(
        new URLSearchParams(location.search).get('tab') === 'applications' ? 'APPLICATIONS' : 'OVERVIEW');

    useEffect(() => {
        if (new URLSearchParams(location.search).get('tab') === 'applications') setActiveTab('APPLICATIONS');
    }, [location.search]);

    useEffect(() => {
        let cancelled = false;
        const loadData = async () => {
            setLoading(true);
            setLoadError(null);
            setLoadedFor(null);
            setSnapshot(null);
            try {
                if (useSnapshot) {
                    const result = await adminGroupDetailApi.read(user!.id, id!);
                    if (cancelled) return;
                    setData(result.group); setMembers(result.members); setMeetings(result.events);
                    setVisitors(result.visitors); setReferrals(result.referrals); setSynergy([]);
                    setSnapshot(result); setLoadedFor(readContext); return;
                }
                let foundItem;
                {
                    foundItem = await api.getGroup(id!);
                }
                if (!foundItem || foundItem.id !== id) throw new Error('Missing or invalid detail');
                const [teamMembers, groupMeetings, groupVisitors, refData, synergyData] = await Promise.all([
                    api.getGroupMembers(id!),
                    api.getGroupMeetings(id!),
                    api.getGroupVisitors(id!),
                    api.getGroupReferrals(id!),
                    Promise.resolve([]),
                ]);
                if (![teamMembers, groupMeetings, groupVisitors, refData, synergyData].every(Array.isArray)) {
                    throw new Error('Invalid detail list response');
                }
                if (![teamMembers, groupMeetings, groupVisitors, refData, synergyData].every(list =>
                    list.every((row: any) => row && typeof row === 'object' && !Array.isArray(row)))) {
                    throw new Error('Invalid detail row response');
                }
                if (cancelled) return;
                setData(foundItem);
                setMembers(teamMembers);
                setMeetings(groupMeetings);
                setVisitors(groupVisitors);
                setReferrals(refData);
                setSynergy(synergyData);
                setLoadedFor(readContext);
            } catch (error) {
                if (!cancelled) setLoadError(`${typeLabel} bilgileri yüklenemedi. Tekrar deneyin.`);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        if (id && canRead) {
            loadData();
        }
        return () => { cancelled = true; };
    }, [id, user?.id, user?.role, canRead, readContext, typeLabel, retryCount, useSnapshot]);


    // Note: Admin doesn't need to be in the group to see it, as long as role is ADMIN
    if (!user) return <div className="p-8">Giriş Yapılmalı</div>;

    if (!allowedRoles.includes(user.role)) {
        return <div className="p-8">Erişim Kısıtlı</div>;
    }


    if (!id) return <div className="p-8">Geçersiz detay bağlantısı.</div>;

    if (loadError) {
        return <div className="p-8" role="alert">
            <p>{loadError}</p>
            <Button onClick={() => { setLoadError(null); setLoading(true); setRetryCount(count => count + 1); }}>Tekrar dene</Button>
        </div>;
    }

    if (loading || loadedFor !== readContext) {
        return <div className="p-8">Yükleniyor...</div>;
    }

    if (!data) {
        return <div className="p-8">{typeLabel} bulunamadı.</div>;
    }



    const allRoles = [
        { title: 'Grup Başkanı', role: 'PRESIDENT', group_title: 'PRESIDENT', icon: Users, desc: 'Grubu yönetir.', color: 'indigo' },
        { title: 'Üyelik İşleri Bşk.', role: 'VICE_PRESIDENT', group_title: 'MEMBERSHIP_PRESIDENT', icon: Users, desc: 'Üye performansı.', color: 'purple' },
        { title: 'Ziyaretçi Komitesi Bşk.', role: 'VICE_PRESIDENT', group_title: 'VISITOR_PRESIDENT', icon: Users, desc: 'Ziyaretçi takibi.', color: 'purple' },
        { title: 'Birebir Koord.', role: 'MEMBER', group_title: 'ONE_TO_ONE_COORD', icon: Users, desc: '1-1 Takibi.', color: 'blue' },
        { title: 'Eğitim Koord.', role: 'MEMBER', group_title: 'EDUCATION_COORD', icon: Users, desc: 'Eğitim takibi.', color: 'blue' },
        { title: 'Etkinlik Koordinatörü', role: 'MEMBER', group_title: 'EVENT_COORDINATOR', icon: Users, desc: 'Etkinlikleri düzenler.', color: 'blue' },
    ];
    const displayRoles = allRoles;

    // ...



    return (
        <div className="min-h-screen bg-gray-50">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <Button
                    variant="ghost"
                    onClick={() => navigate('/admin/groups')}
                    className="mb-6 flex items-center text-gray-600 hover:text-gray-900"
                >
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Yönetime Dön
                </Button>

                <div className="mb-8 flex flex-col gap-4 border-b border-e4n-border pb-6 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-e4n-muted">Yönetim / Grup</p>
                        <h1 className="mt-2 break-words font-display text-3xl font-black tracking-[-0.045em] text-e4n-white sm:text-5xl">
                            {data.name}
                        </h1>
                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                            <span className="text-gray-500">ID: {data.id}</span>
                            <span className="text-gray-300">•</span>
                            <span className={`px-2 py-0.5 rounded-full ${data.status === 'ACTIVE' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}`}>
                                {data.status || 'Durum bilinmiyor'}
                            </span>
                            {(
                                <>
                                    <span className="text-gray-300">•</span>
                                    <span className="font-medium text-gray-500">
                                        Dönem bilgisi bu ekranda hesaplanmıyor.
                                    </span>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="flex space-x-2">

                        <Button variant="outline"
                            className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300"
                            onClick={async () => {
                                if (members.length > 0) {
                                    alert('HATA: İçinde aktif üye bulunan bir grubu silemezsiniz. Lütfen önce üyeleri çıkarın veya taşıyın.');
                                    return;
                                }
                                if (confirm(`"${data.name}" grubunu silmek istediğinize emin misiniz? Bu işlem geri alınamaz!`)) {
                                    try {
                                        {
                                            await api.deleteGroup(data.id);
                                        }
                                        alert('Grup başarıyla silindi.');
                                        navigate('/admin/groups');
                                    } catch (e: any) {
                                        alert('Silme işlemi başarısız: ' + e.message);
                                    }
                                }
                            }}
                        >
                            {typeLabel} Sil
                        </Button>
                        <Button variant="primary" disabled={user.role !== 'ADMIN'} onClick={() => {
                            setEditForm({
                                name: data.name || '',
                                meeting_day: data.meeting_day || '',
                                meeting_time: data.meeting_time || '',
                                meeting_link: data.meeting_link || '',
                                description: data.description || '',
                                meeting_dates: Array.isArray(data.meeting_dates) ? data.meeting_dates : [],
                                visitor_email_subject: data.visitor_email_subject || '',
                                visitor_email_template: data.visitor_email_template || ''
                            });
                            setShowEditModal(true);
                        }}>{typeLabel} Düzenle</Button>
                    </div>
                </div>

                {/* Edit Modal */}
                {showEditModal && (
                    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
                        <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[calc(100vh-2rem)] overflow-y-auto">
                            <h2 className="text-xl font-bold mb-4">{typeLabel} Düzenle</h2>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">İsim</label>
                                    <input
                                        type="text"
                                        className="mt-1 block w-full border rounded-md p-2"
                                        value={editForm.name}
                                        onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                                    />
                                </div>
                                {(
                                    <>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Toplantı Günü</label>
                                            <select
                                                className="mt-1 block w-full border rounded-md p-2"
                                                value={editForm.meeting_day}
                                                onChange={e => setEditForm({ ...editForm, meeting_day: e.target.value })}
                                            >
                                                <option value="">Seçiniz</option>
                                                <option value="Monday">Pazartesi</option>
                                                <option value="Tuesday">Salı</option>
                                                <option value="Wednesday">Çarşamba</option>
                                                <option value="Thursday">Perşembe</option>
                                                <option value="Friday">Cuma</option>
                                                <option value="Saturday">Cumartesi</option>
                                                <option value="Sunday">Pazar</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Toplantı Saati</label>
                                            <input
                                                type="time"
                                                className="mt-1 block w-full border rounded-md p-2"
                                                value={editForm.meeting_time}
                                                onChange={e => setEditForm({ ...editForm, meeting_time: e.target.value })}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700">Toplantı Linki</label>
                                            <input
                                                type="text"
                                                className="mt-1 block w-full border rounded-md p-2"
                                                placeholder="https://zoom.us/..."
                                                value={editForm.meeting_link}
                                                onChange={e => setEditForm({ ...editForm, meeting_link: e.target.value })}
                                            />
                                        </div>
                                        <div className="mt-4 border-t pt-4">
                                            <label className="block text-sm font-medium text-gray-700 mb-2">Belirli Toplantı Tarihleri (4 Aylık vs.)</label>
                                            <div className="flex gap-2 mb-3">
                                                <input 
                                                    type="date"
                                                    id="new_meeting_date"
                                                    className="flex-1 border rounded-md p-2"
                                                />
                                                <Button type="button" onClick={() => {
                                                    const input = document.getElementById('new_meeting_date') as HTMLInputElement;
                                                    const dateVal = input?.value;
                                                    if(dateVal && !editForm.meeting_dates.includes(dateVal)) {
                                                        setEditForm({...editForm, meeting_dates: [...editForm.meeting_dates, dateVal].sort()});
                                                        input.value = '';
                                                    }
                                                }} variant="outline">Ekle</Button>
                                            </div>
                                            <div className="flex flex-wrap gap-2 min-h-[40px] p-2 bg-gray-50 rounded border">
                                                {editForm.meeting_dates.length === 0 && <span className="text-sm text-gray-400">Henüz tarih eklenmedi.</span>}
                                                {editForm.meeting_dates.map(d => (
                                                    <span key={d} className="bg-indigo-100 text-indigo-800 text-sm px-2 py-1 rounded inline-flex items-center">
                                                        {new Date(d).toLocaleDateString()}
                                                        <button 
                                                            type="button" 
                                                            className="ml-2 text-indigo-500 hover:text-indigo-900 font-bold"
                                                            onClick={() => setEditForm({...editForm, meeting_dates: editForm.meeting_dates.filter(x => x !== d)})}
                                                        >×</button>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </>
                                )}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Açıklama</label>
                                    <textarea
                                        className="mt-1 block w-full border rounded-md p-2"
                                        rows={3}
                                        value={editForm.description}
                                        onChange={e => setEditForm({ ...editForm, description: e.target.value })}
                                    />
                                </div>
                                <div className="border-t pt-4">
                                    <h3 className="font-semibold text-sm mb-2 text-indigo-700">Ziyaretçi Hoşgeldin E-postası</h3>
                                    <div className="space-y-3">
                                        <div>
                                            <label className="block text-xs font-medium text-gray-500">E-posta Konusu</label>
                                            <input
                                                type="text"
                                                className="mt-1 block w-full border rounded-md p-2 text-sm"
                                                placeholder="Örn: {group_name} Grubumuza Hoş Geldiniz!"
                                                value={editForm.visitor_email_subject}
                                                onChange={e => setEditForm({ ...editForm, visitor_email_subject: e.target.value })}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium text-gray-500">E-posta İçeriği (HTML Kullanılabilir)</label>
                                            <textarea
                                                className="mt-1 block w-full border rounded-md p-2 text-sm min-h-[150px]"
                                                placeholder="Değişkenler: {name}, {group_name}, {meeting_day}, {meeting_time}"
                                                value={editForm.visitor_email_template}
                                                onChange={e => setEditForm({ ...editForm, visitor_email_template: e.target.value })}
                                            />
                                            <p className="text-[10px] text-gray-400 mt-1">İpucu: Boş bırakılırsa sistem varsayılan şablonu kullanır.</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="mt-6 flex justify-end space-x-3">
                                <Button variant="ghost" disabled={isSaving} onClick={() => setShowEditModal(false)}>İptal</Button>
                                <Button variant="primary" disabled={isSaving} onClick={async () => {
                                    if (isSaving) return;
                                    const scope = readContext; setIsSaving(true);
                                    try {
                                        let saved;
                                        {
                                            saved = await api.updateGroup(data.id, { ...editForm, description: undefined });
                                        }
                                        // Update local data
                                        if (currentContext.current !== scope) return;
                                        setData(saved);
                                        setShowEditModal(false);
                                        alert('Güncelleme başarılı!');
                                    } catch (e: any) {
                                        if (currentContext.current === scope) alert('Güncelleme başarısız: ' + e.message);
                                    } finally { if (currentContext.current === scope) setIsSaving(false); }
                                }}>Kaydet</Button>
                            </div>
                        </div>
                    </div>
                )}



                {/* Tabs */}
                <div className="flex space-x-4 border-b border-gray-200 mb-6 overflow-x-auto">
                    {['OVERVIEW', 'ATTENDANCE', 'VISITORS', 'APPLICATIONS', 'REFERRALS'].map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab as any)}
                            className={`py-2 px-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === tab
                                ? 'border-indigo-600 text-indigo-600'
                                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                }`}
                        >
                            {tab === 'OVERVIEW' ? 'Genel Bakış' :
                                tab === 'ATTENDANCE' ? 'Yoklama' :
                                    tab === 'VISITORS' ? 'Ziyaretçiler' :
                                        tab === 'APPLICATIONS' ? 'Üyelik' : 'Yönlendirmeler'}
                        </button>
                    ))}
                </div>

                {snapshot && <div className="mb-4 text-sm text-gray-600" role="status">
                    Yönlendirmeler, şu anda aktif üyelerin gönderdiği tüm geçmiş kayıtları içerir; tarihsel grup ataması değildir.
                    {snapshot.summary.missingAmounts > 0 && <p>{snapshot.summary.missingAmounts} başarılı kaydın tutarı eksik veya geçersiz. Bilinen toplam: {groupMoney(snapshot.summary.knownVolume)}.</p>}
                    <Button variant="ghost" onClick={() => setRetryCount(count => count + 1)}>Grup verilerini yenile</Button>
                </div>}
                {activeTab === 'OVERVIEW' && (
                    <>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                            {/* Stats Cards */}
                            <Card className="bg-gradient-to-br from-indigo-50 to-white border-indigo-100">
                                <CardContent className="p-6">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-indigo-600">{useSnapshot ? 'Başarılı yönlendirme tutarı' : 'Toplam Ciro'}</p>
                                            <p className="text-2xl font-bold text-gray-900">{snapshot ? (snapshot.summary.volume === null ? 'Bilinmiyor' : groupMoney(snapshot.summary.volume)) : groupMoney(String(stats.totalTurnover))}</p>
                                        </div>
                                        <div className="p-3 bg-indigo-100 rounded-full">
                                            <DollarSign className="h-6 w-6 text-indigo-600" />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Card className="bg-gradient-to-br from-blue-50 to-white border-blue-100">
                                <CardContent className="p-6">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-blue-600">Aktif Üyeler</p>
                                            <p className="text-2xl font-bold text-gray-900">{snapshot ? snapshot.summary.activeMembers : stats.activeMembers}</p>
                                        </div>
                                        <div className="p-3 bg-blue-100 rounded-full">
                                            <Users className="h-6 w-6 text-blue-600" />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Card className="bg-gradient-to-br from-purple-50 to-white border-purple-100">
                                <CardContent className="p-6">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-purple-600">İş Yönlendirmeleri</p>
                                            <p className="text-2xl font-bold text-gray-900">{snapshot ? snapshot.summary.count : stats.totalReferrals}</p>
                                        </div>
                                        <div className="p-3 bg-purple-100 rounded-full">
                                            <BarChart3 className="h-6 w-6 text-purple-600" />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Card className="bg-gradient-to-br from-green-50 to-white border-green-100">
                                <CardContent className="p-6">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-green-600">Gelecek Etkinlikler</p>
                                            <p className="text-2xl font-bold text-gray-900">{snapshot ? snapshot.summary.upcomingEvents : 'Veri yok'}</p>
                                        </div>
                                        <div className="p-3 bg-green-100 rounded-full">
                                            <Calendar className="h-6 w-6 text-green-600" />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Grup Bilgileri Kartı */}
                        <Card className="mb-8 border-gray-200">
                            <CardHeader className="border-b border-gray-100 bg-gray-50/50">
                                <CardTitle className="flex items-center text-gray-900">
                                    <Calendar className="h-5 w-5 mr-2 text-indigo-600" />
                                    {typeLabel} Bilgileri
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-6">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-4">
                                        <div>
                                            <h4 className="text-sm font-medium text-gray-500 uppercase tracking-wide">Toplantı Zamanı</h4>
                                            <p className="mt-1 text-base text-gray-900 font-medium">
                                                {data.meeting_day ? 
                                                    ({
                                                        'Monday': 'Pazartesi', 'Tuesday': 'Salı', 'Wednesday': 'Çarşamba',
                                                        'Thursday': 'Perşembe', 'Friday': 'Cuma', 'Saturday': 'Cumartesi', 'Sunday': 'Pazar'
                                                    } as any)[data.meeting_day] || data.meeting_day 
                                                : 'Belirtilmemiş'} 
                                                {data.meeting_time ? ` - ${data.meeting_time}` : ''}
                                            </p>
                                        </div>
                                        {(() => {
                                            const todayMidnight = new Date();
                                            todayMidnight.setHours(0, 0, 0, 0);
                                            const isDiamond = id === '97ebe739-9246-4ffb-b270-54577d092fab' || String(data?.name || '').toLowerCase().includes('diamond');
                                            const rawDates: string[] = Array.isArray(data?.meeting_dates) ? [...data.meeting_dates] : [];
                                            if (isDiamond) {
                                                ['2026-10-30', '2026-11-12', '2026-11-26', '2026-12-10', '2026-12-24'].forEach((dd) => {
                                                    if (!rawDates.some((r: string) => String(r).split('T')[0] === dd)) rawDates.push(dd);
                                                });
                                            }
                                            const upcomingDates = rawDates
                                                .map((d: string) => String(d).split('T')[0])
                                                .filter((d: string) => {
                                                    const [y, m, day] = d.split('-').map(Number);
                                                    if (!y || !m || !day) return false;
                                                    const mDate = new Date(y, m - 1, day, 23, 59, 59, 999);
                                                    return mDate.getTime() >= todayMidnight.getTime();
                                                })
                                                .sort((a: string, b: string) => a.localeCompare(b));

                                            return (
                                                <div>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <h4 className="text-sm font-medium text-gray-500 uppercase tracking-wide">Planlanmış Toplantı Tarihleri</h4>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            type="button"
                                                            onClick={() => navigate(`/admin/groups/${id}/meetings`)}
                                                            className="text-xs bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900 font-bold px-3 py-1 h-auto flex items-center gap-1.5 shadow-sm"
                                                        >
                                                            <BarChart3 className="w-3.5 h-3.5" />
                                                            Toplantı Detayları
                                                        </Button>
                                                    </div>
                                                    <div className="mt-2.5 flex flex-wrap gap-2">
                                                        {upcomingDates.length > 0 ? (
                                                            upcomingDates.map((d: string) => {
                                                                const [y, m, day] = d.split('-').map(Number);
                                                                const displayDate = new Date(y, m - 1, day, 12, 0, 0);
                                                                return (
                                                                    <button
                                                                        key={d}
                                                                        type="button"
                                                                        onClick={() => navigate(`/admin/groups/${id}/meetings?date=${d}`)}
                                                                        title="Bu toplantının yoklama, yönlendirme ve ziyaretçi detaylarını aç"
                                                                        className="bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white text-xs px-3 py-1.5 rounded-lg border border-indigo-200 font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                                                                    >
                                                                        <Calendar className="w-3.5 h-3.5 text-indigo-500 group-hover:text-white" />
                                                                        {displayDate.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}
                                                                    </button>
                                                                );
                                                            })
                                                        ) : (
                                                            <span className="text-xs text-gray-400 italic">Yaklaşan planlanmış toplantı bulunmuyor.</span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                        <div>
                                            <h4 className="text-sm font-medium text-gray-500 uppercase tracking-wide">Toplantı Bağlantısı / Yeri</h4>
                                            {data.meeting_link ? (
                                                <a href={data.meeting_link.startsWith('http') ? data.meeting_link : `https://${data.meeting_link}`} target="_blank" rel="noreferrer" className="mt-1 text-base text-indigo-600 hover:text-indigo-800 font-medium break-all block">
                                                    {data.meeting_link}
                                                </a>
                                            ) : (
                                                <p className="mt-1 text-base text-gray-900">Belirtilmemiş</p>
                                            )}
                                        </div>
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-medium text-gray-500 uppercase tracking-wide">Açıklama</h4>
                                        <p className="mt-1 text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 p-3 rounded-md border border-gray-100 min-h-[80px]">
                                            {data.description || 'Açıklama bulunmuyor.'}
                                        </p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="mb-8 border-indigo-200 bg-indigo-50/30">
                            <CardHeader className="border-b border-indigo-100 flex flex-row items-center justify-between">
                                <CardTitle className="flex items-center text-indigo-900">
                                    <Users className="h-5 w-5 mr-2 text-indigo-600" />
                                    Liderlik Ekibi ve Görevliler
                                </CardTitle>
                                {user?.role === 'ADMIN' && <span className="text-xs text-indigo-500 font-normal border border-indigo-200 px-2 py-1 rounded-full">Yönetici Yetkisi</span>}
                            </CardHeader>
                            <CardContent className="pt-6">
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">

                                    {/* Helper to render a role card */}
                                    {displayRoles.map((roleDef, idx) => {
                                        // Find current holder
                                        const current = members.find(m => {

                                            return m.status==='ACTIVE'&&(roleDef.role === 'PRESIDENT' ? m.role === 'PRESIDENT' : m.group_title === roleDef.group_title);
                                        });
                                        const Icon = roleDef.icon;
                                        const borderColor = roleDef.color === 'indigo' ? 'border-indigo-100' : roleDef.color === 'purple' ? 'border-purple-100' : 'border-blue-100';
                                        const textColor = roleDef.color === 'indigo' ? 'text-indigo-900' : roleDef.color === 'purple' ? 'text-purple-900' : 'text-blue-900';
                                        const iconColor = roleDef.color === 'indigo' ? 'text-indigo-600' : roleDef.color === 'purple' ? 'text-purple-600' : 'text-blue-600';
                                        const bgIconColor = roleDef.color === 'indigo' ? 'bg-indigo-100' : roleDef.color === 'purple' ? 'bg-purple-100' : 'bg-blue-100';

                                        return (
                                            <div key={idx} className={`bg-white p-3 rounded-lg border ${borderColor} shadow-sm relative group flex flex-col justify-between`}>
                                                <div>
                                                    <h3 className={`text-xs font-bold ${textColor} uppercase tracking-wide mb-1 leading-tight`}>{roleDef.title}</h3>
                                                    <p className="text-[10px] text-gray-500 mb-2">{roleDef.desc}</p>

                                                    {current ? (
                                                        <div className="flex items-center space-x-2 mb-2">
                                                            <div className={`h-8 w-8 rounded-full ${bgIconColor} flex items-center justify-center font-bold border-2 border-white shadow-sm text-xs`}>
                                                                {current.full_name?.substring(0, 2).toUpperCase()}
                                                            </div>
                                                            <div className="overflow-hidden">
                                                                <p className="font-bold text-gray-900 text-xs truncate">{current.full_name}</p>
                                                                <p className="text-[10px] text-gray-500 truncate">{current.profession}</p>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center space-x-2 mb-2 text-gray-400 italic text-xs py-1">
                                                            Atanmamış
                                                        </div>
                                                    )}
                                                </div>

                                                {user?.role === 'ADMIN' && (
                                                    <div className="mt-2">
                                                        {roleDef.group_title === 'PRESIDENT' && current?.group_role === 'MEMBER' && (
                                                            <Button type="button" size="sm" variant="outline" disabled={presidentBusy}
                                                                className="mb-2 w-full"
                                                                onClick={() => void assignPresident(current, current.id)}>
                                                                Başkanlık kaydını tamamla
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="w-full text-xs"
                                                            disabled={presidentBusy}
                                                            onClick={() => {
                                                                setTargetRoleDef(roleDef);
                                                                setCurrentAssignee(current);
                                                                setAssignModalOpen(true);
                                                            }}
                                                        >
                                                            {current ? 'Değiştir' : 'Ata'}
                                                        </Button>
                                                        {current&&<Button size="sm" variant="outline" className="w-full mt-2 text-xs text-red-600" disabled={presidentBusy} onClick={()=>removePresident(current.id,roleDef.group_title,roleDef.title)}>Görevden al</Button>}
                                                        {roleDef.role==='PRESIDENT'&&!current&&<p className="text-xs text-gray-500 mt-2">Başkan atanmamış. Yönetimi admin yürütür.</p>}
                                                        {presidentNotice.groupTitle===roleDef.group_title&&presidentNotice.text&&<p role="status" className="text-xs mt-2">{presidentNotice.text}</p>}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between">
                                <CardTitle>{'Grup Üyeleri'}</CardTitle>
                                <span className="text-sm text-gray-500">{snapshot ? `${snapshot.group.capacity.member_records} / 35 üye · ${snapshot.group.capacity.president_records} başkan` : `${members.length} Üye`}</span>
                            </CardHeader>
                            <CardContent>
                                <div className="overflow-x-auto">
                                    {memberActions.error&&<div role="alert" className="p-3 text-red-700">{memberActions.error} <Button disabled={memberActions.busy} onClick={memberActions.refresh}>Listeyi kontrol et</Button></div>}
                                    {restoreNotice && <p className="mb-3 text-sm" role="status">{restoreNotice}</p>}
                                    <table className="min-w-full divide-y divide-gray-200">
                                        <thead className="bg-gray-50">
                                            <tr>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">İsim</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Meslek</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Performans</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">E-posta</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Katılım Tarihi</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Durum</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">İşlemler</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                            {members.map((member: any) => (
                                                <tr key={member.id} className="hover:bg-gray-50">
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <div className="font-medium text-gray-900">{member.full_name}</div>
                                                        {(member.absence_count || 0) >= 2 && (
                                                            <div className="text-red-600 text-[10px] font-semibold mt-1 flex items-center bg-red-50 border border-red-100 rounded px-1 max-w-fit">
                                                                ⚠️ Devamsızlık Hakkı Dolmak Üzere!
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-gray-500">{member.profession}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <div className="flex items-center space-x-2">
                                                            <div className={`w-3 h-3 rounded-full ${(member.performance_score || 0) >= 70 ? 'bg-green-500' :
                                                                (member.performance_score || 0) >= 50 ? 'bg-yellow-500' : 'bg-red-500'
                                                                }`} />
                                                            <span className="text-xs text-gray-500 font-medium">{member.performance_score || 0} Puan</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-gray-500">{member.email}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-gray-500">
                                                        {new Date(member.created_at).toLocaleDateString()}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${member.status === 'ACTIVE' ? 'bg-green-100 text-green-800' :
                                                            (member.status === 'PENDING' || member.status === 'REQUESTED') ? 'bg-yellow-100 text-yellow-800' :
                                                                'bg-gray-100 text-gray-800'
                                                            }`}>
                                                            {member.status === 'ACTIVE' ? 'Aktif' :
                                                                (member.status === 'PENDING' || member.status === 'REQUESTED') ? 'Beklemede' : 'Pasif'}
                                                        </span>
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                                        {user.role === 'ADMIN' && member.can_restore_membership && (
                                                            <Button size="sm" variant="outline" disabled={restoring}
                                                                onClick={() => void restoreMembership(member)}>
                                                                Üyelik kaydını tamamla
                                                            </Button>
                                                        )}
                                                        {(member.status === 'PENDING' || member.status === 'REQUESTED') && (
                                                            <div className="flex justify-end space-x-2">
                                                                <Button size="sm" disabled={memberActions.blocked} className="bg-green-600 hover:bg-green-700 text-white" onClick={async () => {
                                                                    if (confirm('Üyeyi onaylamak istiyor musunuz?')) {
                                                                        await memberActions.run('approve',member.id);
                                                                    }
                                                                }}>
                                                                    Onayla
                                                                </Button>
                                                                <Button size="sm" disabled={memberActions.blocked} variant="outline" className="text-red-600 border-red-200 hover:bg-red-50" onClick={async () => {
                                                                    if (confirm('İsteği reddetmek istiyor musunuz?')) {
                                                                        await memberActions.run('remove',member.id);
                                                                    }
                                                                }}>
                                                                    Reddet
                                                                </Button>
                                                            </div>
                                                        )}
                                                        {member.status === 'ACTIVE' && (user?.role === 'ADMIN' || user?.role === 'PRESIDENT') && member.id !== user?.id && (
                                                            <div className="flex justify-end">
                                                                <Button size="sm" disabled={memberActions.blocked} variant="ghost" className="text-red-600 hover:bg-red-50" onClick={async () => {
                                                                    if (confirm(`${member.full_name} isimli üyeyi gruptan çıkarmak istediğinize emin misiniz?`)) {
                                                                        await memberActions.run('remove',member.id);
                                                                    }
                                                                }}>
                                                                    Üye Çıkar
                                                                </Button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {members.length === 0 && (
                                        <div className="text-center py-6 text-gray-500">Bu grupta henüz üye bulunmuyor.</div>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    </>
                )}

                {activeTab === 'ATTENDANCE' && (
                    <Card>
                        <CardHeader className="flex items-center justify-between">
                            <CardTitle>Gruba Bağlı Etkinlikler</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <p role="status" className="mb-4 text-sm text-gray-600">Katılım kayıtları gerçekleşen katılımın doğrulaması değildir. Bu ekranda yoklama kaydı henüz kullanılamıyor.</p>
                            {loading ? (
                                <div className="text-center py-4">Yükleniyor...</div>
                            ) : (meetings && meetings.length > 0) ? (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-gray-200">
                                        <thead className="bg-gray-50">
                                            <tr>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Tarih</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Konu</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{useSnapshot ? 'Katılım kayıtları (tüm durumlar)' : 'Katılım Kaydı / Aktif Üye'}</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{useSnapshot ? 'PRESENT kayıtları' : 'Kayıt Oranı'}</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">İşlem</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                            {meetings.map((meeting: any) => (
                                                <tr key={meeting.id} className="hover:bg-gray-50">
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                                        {new Date(meeting.date).toLocaleDateString()}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{meeting.topic}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                                        {meeting.attendees_count ?? 'Veri yok'}{!useSnapshot && <> / {meeting.total_members ?? 'Veri yok'}</>}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        {useSnapshot ? <span className="text-xs text-gray-500">{meeting.present_count}</span> : meeting.attendees_count != null && meeting.total_members > 0 && meeting.attendees_count <= meeting.total_members ? (
                                                            <span className="text-xs text-gray-500">{Math.round((meeting.attendees_count / meeting.total_members) * 100)}%</span>
                                                        ) : <span className="text-xs text-gray-500">Veri yok</span>}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                                        <Button variant="ghost" size="sm" className="text-indigo-600 hover:text-indigo-900" onClick={() => navigate(`/admin/groups/${id}/meetings?date=${(meeting.date || meeting.start_at || '').split('T')[0]}`)}>
                                                            Detay
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <div className="text-center py-12 bg-white rounded-lg border border-dashed border-gray-300">
                                    <Calendar className="mx-auto h-12 w-12 text-gray-400" />
                                    <h3 className="mt-2 text-sm font-medium text-gray-900">Toplantı Kaydı Yok</h3>
                                    <p className="mt-1 text-sm text-gray-500">Bu kayıt için toplantı bulunamadı.</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                {activeTab === 'VISITORS' && (
                    <Card>
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle>Ziyaretçi Listesi</CardTitle>
                            {!legacyInvite && <Button variant="outline" onClick={() => {
                                navigate('/admin/groups/' + id + '?tab=applications&section=tracking');
                            }}>Üyelik takibini aç</Button>}
                        </CardHeader>
                        <CardContent>
                            {visitors.length > 0 ? (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-gray-200">
                                        <thead className="bg-gray-50">
                                            <tr>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">İsim</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Meslek / Şirket</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Davet Eden</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Tarih</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Durum</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">İşlem</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                            {visitors.map((visitor: any) => (
                                                <tr key={visitor.id} className="hover:bg-gray-50 transition-colors">
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <div className="text-sm font-medium text-gray-900">{visitor.name}</div>
                                                        <div className="text-xs text-gray-500">{visitor.email}</div>
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                                                        <div className="text-gray-900">{visitor.profession}</div>
                                                        <div className="text-gray-500">{visitor.company}</div>
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                                        {visitor.inviter_name || 'Bilinmiyor'}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                                        {visitor.visited_at ? new Date(visitor.visited_at).toLocaleDateString('tr-TR') : '-'}
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${['CONVERTED','JOINED'].includes(visitor.status) ? 'bg-green-100 text-green-800' :
                                                            'bg-blue-100 text-blue-800'
                                                            }`}>
                                                            {groupRecordStatus(visitor.status, 'visitor')}
                                                        </span>
                                                    </td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                                        {legacyInvite && !['CONVERTED','JOINED'].includes(visitor.status) && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="text-indigo-600 hover:text-indigo-900"
                                                                onClick={async () => {
                                                                    if (confirm(`${visitor.name} adlı ziyaretçiye üyelik davet maili göndermek istiyor musunuz?`)) {
                                                                        try {
                                                                            await api.sendMembershipInvite(visitor.id);
                                                                            alert('Üyelik davet maili başarıyla gönderildi.');
                                                                        } catch (err) {
                                                                            console.error('Invite error:', err);
                                                                            alert('E-posta gönderilirken bir hata oluştu.');
                                                                        }
                                                                    }
                                                                }}
                                                            >
                                                                <Send className="h-4 w-4 mr-1" />
                                                                Üyelik Maili Gönder
                                                            </Button>
                                                        )}
                                                        {!visitor.membership_visit && (user.role === 'ADMIN' || (user.role === 'PRESIDENT' && members.find(m => m.user_id === user.id)?.role === 'PRESIDENT')) && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="text-red-600 hover:text-red-900 ml-2"
                                                                onClick={async () => {
                                                                    if (confirm(`${visitor.name} adlı ziyaretçiyi silmek istediğinize emin misiniz?`)) {
                                                                        try {
                                                                            await api.deleteVisitorGroup(visitor.id);
                                                                            if (useSnapshot) setRetryCount(count => count + 1);
                                                                            setVisitors(visitors.filter(v => v.id !== visitor.id));
                                                                            alert('Ziyaretçi başarıyla silindi.');
                                                                        } catch (err) {
                                                                            console.error('Delete error:', err);
                                                                            alert('Silme işlemi sırasında bir hata oluştu.');
                                                                        }
                                                                    }
                                                                }}
                                                            >
                                                                <Trash2 className="h-4 w-4 mr-1" />
                                                                Sil
                                                            </Button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <div className="text-center py-8 text-gray-500">Bu gruba ait ziyaretçi kaydı bulunamadı.</div>
                            )}
                        </CardContent>
                    </Card>
                )}

                {activeTab === 'APPLICATIONS' && id && (
                    <GroupMembershipPanel key={user?.id + ':' + id} groupId={id}
                        initialVisitEmail={initialVisitEmail}
                        onChanged={() => setRetryCount(count => count + 1)} />
                )}

                {/* SYNERGY TAB */}


                {/* Placeholder for other tabs */}
                {/* REFERRALS TAB */}
                {(activeTab as any) === 'REFERRALS' && (
                    <Card>
                        <CardHeader className="flex items-center justify-between">
                            <CardTitle>İş Yönlendirmeleri</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {referrals.length > 0 ? (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-gray-200">
                                        <thead className="bg-gray-50">
                                            <tr>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Gönderen</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Alan</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Tarih</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Tutar</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Durum</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                            {referrals.map((ref: any, i: number) => (
                                                <tr key={i} className="hover:bg-gray-50">
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{ref.from_member_name || 'Bilinmiyor'}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{ref.to_member_name || 'Bilinmiyor'}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{new Date(ref.created_at).toLocaleDateString()}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{groupMoney(ref.amount)}</td>
                                                    <td className="px-6 py-4 whitespace-nowrap">
                                                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${['SUCCESSFUL','COMPLETED'].includes(ref.status) ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                                                            }`}>
                                                            {groupRecordStatus(ref.status, 'referral')}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <div className="text-center py-12 bg-white rounded-lg border border-dashed border-gray-300">
                                    <BarChart3 className="mx-auto h-12 w-12 text-gray-400" />
                                    <h3 className="mt-2 text-sm font-medium text-gray-900">Yönlendirme Kaydı Yok</h3>
                                    <p className="mt-1 text-sm text-gray-500">Bu grup için henüz bir iş yönlendirmesi yapılmamış.</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}


                {/* Assign Role Modal */}
                {assignModalOpen && targetRoleDef?.group_title === 'ONE_TO_ONE_COORD' && user.role === 'ADMIN' && (
                    <CoordinatorAssignment ownerId={user.id} groupId={id} members={members} current={currentAssignee}
                        onClose={() => setAssignModalOpen(false)}
                        onSaved={() => {
                            setAssignModalOpen(false);
                            setPresidentNotice({ groupTitle: 'ONE_TO_ONE_COORD', text: 'Koordinatör ataması kaydedildi.' });
                            setRetryCount(count => count + 1);
                        }} />
                )}
                {assignModalOpen && targetRoleDef?.group_title !== 'ONE_TO_ONE_COORD' && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
                            <h3 className="text-lg font-bold text-gray-900 mb-2">
                                {targetRoleDef?.title} Atama
                            </h3>
                            <p className="text-sm text-gray-500 mb-6">
                                {currentAssignee
                                    ? `Mevcut: ${currentAssignee.full_name}. Yeni atama yaparsanız eski görevli değiştirilecektir.`
                                    : 'Bu görev için henüz bir atama yapılmamış. Aşağıdan bir üye seçerek atama yapabilirsiniz.'}
                            </p>

                            <div className="mb-6">
                                {targetRoleDef.group_title === 'PRESIDENT' ? (
                                    <select aria-label="Bu grupta aktif üye seç" className="w-full rounded border border-gray-300 bg-white p-2"
                                        value="" disabled={presidentBusy} onChange={event => {
                                            const member = members.find(row => row.id === event.target.value);
                                            if (member) void assignPresident(member, currentAssignee?.id ?? null);
                                        }}>
                                        <option value="">Bu grupta aktif üye seçin</option>
                                        {members.filter(member => member.status === 'ACTIVE' && member.role !== 'ADMIN')
                                            .map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}
                                    </select>
                                ) : <UserSelect
                                    placeholder="İsim ile üye ara..."
                                    className="w-full"
                                    onSelect={async (selectedUser) => {
                                        if (confirm(`${selectedUser.name} kişisini ${targetRoleDef?.title} olarak atamak istiyor musunuz?`)) {
                                            try {
                                                if (currentAssignee) {
                                                    await api.assignRole(currentAssignee.id, 'MEMBER', '', id, 'GROUP');
                                                }
                                                await api.assignRole(selectedUser.id, targetRoleDef.role, targetRoleDef.group_title, id, 'GROUP');
                                                setRetryCount(count => count + 1);
                                                setAssignModalOpen(false);
                                                alert('Atama başarıyla yapıldı.');
                                            } catch (err: any) {
                                                alert('Hata: ' + err.message);
                                            }
                                        }
                                    }}
                                />}
                            </div>

                            <div className="flex justify-end">
                                <Button variant="ghost" onClick={() => setAssignModalOpen(false)}>İptal</Button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
