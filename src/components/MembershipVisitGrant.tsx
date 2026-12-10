import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/api';
import { Button } from '../shared/Button';

export function MembershipVisitGrant({ groupId, initialEmail }: { groupId: string; initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [introConfirmed, setIntroConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const grant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!introConfirmed || !email.trim() || busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.grantMembershipVisit(groupId, email.trim());
      setSaved(true);
      setEmail('');
      setIntroConfirmed(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ziyaret hakkı açılamadı.');
    } finally {
      setBusy(false);
    }
  };

  return <section className="space-y-3 rounded border bg-white p-5" aria-label="Ziyaret hakkı aç">
    <h2 className="text-lg font-semibold">Ziyaret hakkı aç</h2>
    <form onSubmit={grant} className="space-y-3">
      <label className="block">
        Adayın E4N hesap e-postası
        <input type="email" className="mt-1 block w-full max-w-md rounded border p-2" required maxLength={255}
          value={email} onChange={event => setEmail(event.target.value)} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={introConfirmed} onChange={event => setIntroConfirmed(event.target.checked)} />
        Tanışma görüşmesi tamamlandı.
      </label>
      <Button type="submit" disabled={busy || !introConfirmed || !email.trim()}>Ziyaret hakkı aç</Button>
    </form>
    {saved && <p role="status">Ziyaret hakkı bu grup için açıldı.</p>}
    {error && <p role="alert">{error}</p>}
    {initialEmail && <Link className="inline-block text-sm text-indigo-700 underline"
      to="/admin#tanisma-istekleri">Tanışma isteklerine dön</Link>}
  </section>;
}
