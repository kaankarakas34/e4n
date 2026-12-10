import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../shared/Card';
import { Input } from '../shared/Input';
import { Button } from '../shared/Button';
import { api } from '../api/api';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setState('sending');
    try {
      await api.forgotPassword(email);
      setState('sent');
    } catch (e: any) {
      setState('idle');
      setError(e?.status === 429 ? 'Çok fazla istek yapıldı. Lütfen bir süre sonra tekrar deneyin.'
        : e?.status === 400 ? 'Geçerli bir e-posta adresi girin.' : 'İstek gönderilemedi. Lütfen tekrar deneyin.');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <div className="w-full max-w-md px-4 py-8">
        <Card>
          <CardHeader>
            <CardTitle>Şifre Sıfırlama</CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            {state === 'sent' ? (
              <p role="status" className="text-sm leading-relaxed text-gray-700">
                <strong>{email}</strong> adresine kayıtlı bir hesap varsa şifre sıfırlama bağlantısı gönderdik. Bağlantı 1 saat geçerlidir; gelen kutunuzu ve spam klasörünü kontrol edin.
              </p>
            ) : (
              <form className="space-y-4" onSubmit={submit}>
                <p className="text-sm text-gray-600">Hesabınızın e-posta adresini yazın, yeni şifre belirlemeniz için bir bağlantı gönderelim.</p>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <Input required type="email" aria-label="E-posta" placeholder="E-posta" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
                <Button type="submit" variant="primary" className="w-full" disabled={state === 'sending'}>
                  {state === 'sending' ? 'Gönderiliyor…' : 'Sıfırlama Bağlantısı Gönder'}
                </Button>
              </form>
            )}
            <p className="mt-4 text-center text-sm">
              <Link to="/auth/login" className="font-medium text-red-600 hover:underline">Girişe dön</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
