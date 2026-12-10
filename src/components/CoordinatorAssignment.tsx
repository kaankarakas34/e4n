import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { api } from '../api/api';
import { Button } from '../shared/Button';

type Member = { id: string; full_name: string; role?: string; status?: string; group_title?: string | null };

export function CoordinatorAssignment({ ownerId, groupId, members, current, onClose, onSaved }: {
  ownerId: string;
  groupId: string;
  members: Member[];
  current?: Member;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const choices = members.filter(member => member.status === 'ACTIVE' && member.role === 'MEMBER'
    && member.id !== current?.id && !member.group_title);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected) return;
    setBusy(true);
    setError('');
    try {
      await api.assignGroupCoordinator(ownerId, groupId, selected, current?.id ?? null);
      if (mounted.current) onSaved();
    } catch (failure) {
      if (!mounted.current) return;
      let message = 'Atama kaydedilemedi. Güncel görev kaydını kontrol edin.';
      if (failure instanceof Error) {
        try {
          const body = JSON.parse(failure.message);
          if (typeof body.error === 'string') message = body.error;
        } catch { /* Keep the short fallback. */ }
      }
      setError(message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-5 shadow-xl">
        <Dialog.Title className="text-lg font-bold">Birebir Koordinatörü ataması</Dialog.Title>
        <Dialog.Description className="mt-2 text-sm text-slate-700">
          {current ? <>Mevcut koordinatör {current.full_name}. Yeni birebir görevleri yeni sorumluya açılır.</>
            : 'Gruptan aktif bir üye seçin.'}
        </Dialog.Description>
        <form onSubmit={save} className="mt-4 space-y-4">
          {choices.length ? <label className="block font-medium">
            Grup üyesi
            <select className="mt-1 block w-full rounded border p-2" value={selected} required disabled={busy}
              onChange={event => setSelected(event.target.value)}>
              <option value="">Üye seçin</option>
              {choices.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}
            </select>
          </label> : <p>Atamaya uygun grup üyesi bulunamadı.</p>}
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>İptal</Button>
            <Button type="submit" disabled={!selected || busy}>{busy ? 'Kaydediliyor…' : 'Atamayı kaydet'}</Button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
