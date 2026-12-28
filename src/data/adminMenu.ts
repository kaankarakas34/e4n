// Yönetici işlemleri: sol menü ve admin ana sayfası aynı listeyi kullanır.
import { ClipboardList, Inbox, BarChart2, BarChart3, BookOpen, Briefcase, Calendar, Clock, FolderKanban, Landmark, Layers, Mail, Settings, UserPlus, Users } from 'lucide-react';

export const adminMenu = [
  { title: 'Üyeler ve süreç', items: [
    { title: 'Bekleyen İşler', icon: Inbox, to: '/admin/inbox', description: 'Cevap bekleyen aday, ödeme ve destek işleri.' },
    { title: 'Üyelik Süreci', icon: UserPlus, to: '/admin/membership-journey', description: 'Adaylar, tanışma, grup ziyareti, teklif, ödeme ve Yeni Üye görevleri.' },
    { title: 'Üye Yönetimi', icon: Users, to: '/admin/members', description: 'Üye profillerini ve rollerini düzenleyin.' },
    { title: 'Ziyaretçi ve Eğitim Kayıtları', icon: UserPlus, to: '/admin/visitors', description: 'Etkinlik katılımları, eğitim ve eski ziyaretçi kayıtları.' },
    { title: 'CRM ve Görüşmeler', icon: FolderKanban, to: '/admin/crm', description: 'Reklam başvuruları, adaylar ve görüşme takvimi.' },
    { title: 'Üye Formları', icon: ClipboardList, to: '/admin/member-forms', description: 'Üyelerin parça parça dolduracağı şirket formları ve yanıtları.' },
    { title: 'Meslek Grupları', icon: Briefcase, to: '/admin/professions', description: 'Meslekleri ve sektörleri düzenleyin.' },
  ] },
  { title: 'Gruplar ve etkinlikler', items: [
    { title: 'Grup Yönetimi', icon: Layers, to: '/admin/groups', description: 'Kapalı iş gruplarını yönetin.' },
    { title: 'Etkinlik Yönetimi', icon: Calendar, to: '/admin/events', description: 'Yeni etkinlikler oluşturun ve düzenleyin.' },
    { title: 'Shuffle Yönetimi', icon: Settings, to: '/admin/shuffle', description: 'Grup üyelerini karıştırın.' },
    { title: 'Toplantı Zamanlayıcı', icon: Clock, to: '/meeting-timer', description: 'Toplantı süresini yönetin.' },
  ] },
  { title: 'Gelir ve raporlar', items: [
    { title: 'Abonelik Takibi', icon: BarChart3, to: '/admin/subscriptions', description: 'Üyelik aidat ve sürelerini takip edin.' },
    { title: 'Muhasebe & Fatura', icon: Landmark, to: '/admin/accounting', description: 'Ödemeleri listeleyin ve faturaları yönetin.' },
    { title: 'Raporlar', icon: BarChart3, to: '/reports', description: 'Sistem raporlarını görüntüleyin.' },
    { title: 'Yönetim Raporları', icon: BarChart2, to: '/admin/reports', description: 'Yönetici raporlarını görüntüleyin.' },
  ] },
  { title: 'İçerik ve sistem', items: [
    { title: 'Eğitim & Sınav', icon: BookOpen, to: '/admin/lms', description: 'LMS ve sınav sistemini yönetin.' },
    { title: 'Blog Yönetimi', icon: BookOpen, to: '/admin/blogs', description: 'Blog içeriklerini ve SEO ayarlarını düzenleyin.' },
    { title: 'E-Posta Ayarları', icon: Mail, to: '/admin/email-settings', description: 'SMTP ve şablon ayarlarını yapın.' },
    { title: 'Destek Talepleri', icon: Mail, to: '/admin/support', description: 'Kullanıcı destek taleplerini yönetin.' },
    { title: 'Web İşlemleri', icon: Clock, to: '/admin/web-jobs', description: 'Zamanlanmış işlerin geçmişini ve sonuçlarını izleyin.' },
  ] },
];
