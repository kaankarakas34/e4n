import { Link } from 'react-router-dom';
import { OrientationProgramAdmin } from '../components/OrientationProgramAdmin';
import { useAuthStore } from '../stores/authStore';

export function AdminMembershipOrientation() {
  const user = useAuthStore(state => state.user);
  if (user?.role !== 'ADMIN') {
    return <main className="mx-auto max-w-4xl px-4 py-8"><p>Bu ekran için yönetici yetkisi gerekir.</p></main>;
  }

  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6">
    <Link to="/admin/subscriptions" className="inline-flex min-h-10 items-center font-medium text-indigo-700 underline">
      Üyelik yönetimine dön
    </Link>
    <h1 className="text-2xl font-bold text-slate-950 sm:text-3xl">Yeni Üye giriş programı</h1>
    <OrientationProgramAdmin key={user.id} ownerId={user.id} standalone />
  </main>;
}
