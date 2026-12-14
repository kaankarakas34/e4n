import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/api';
import { Button } from '../shared/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../shared/Card';

type Account = Awaited<ReturnType<typeof api.getKabumiAccount>>;

const text: Record<string, string> = {
  none: 'Kabumi hesabınız yok. Açıp takviminizi bağlayınca tanışma görüşmeleri size atanır.',
  account: 'Kabumi hesabınız açıldı. Görüşmelerin size atanması için Kabumi’de Google Takvim’inizi bağlayın.',
  calendar: 'Kabumi hesabınız ve takvim bağlantınız hazır. Tanışma görüşmeleri size atanabilir.',
  unknown: 'Kabumi durumu şu an alınamadı. Birkaç dakika sonra yenileyin.',
};

// Başkan ve görüşme sorumluları için. Başka kullanıcıda veya özellik kapalıyken hiçbir şey göstermez.
export function KabumiAccountCard() {
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setAccount(await api.getKabumiAccount());
    } catch {
      setAccount(null);
    }
  }, []);

  useEffect(() => {
    load();
    // Kabumi sekmesinden dönünce durum kendiliğinden yenilenir.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  if (!account?.enabled || !account.eligible) return null;
  const status = account.status ?? 'unknown';

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const { url } = await api.createKabumiLink();
      window.open(url, '_blank', 'noopener');
    } catch {
      setError('Bağlantı oluşturulamadı. Tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader><CardTitle>Kabumi randevu hesabı</CardTitle></CardHeader>
      <CardContent>
        <p className="text-gray-700">{text[status]}</p>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          {status !== 'calendar' && (
            <Button onClick={open} disabled={busy}>
              {status === 'account' ? 'Kabumi’ye git ve takvimi bağla' : 'Kabumi hesabı aç ve bağla'}
            </Button>
          )}
          <Button variant="ghost" onClick={load}>Durumu yenile</Button>
        </div>
      </CardContent>
    </Card>
  );
}
