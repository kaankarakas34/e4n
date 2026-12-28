import { useRef, useState } from 'react';
import { crmApi, readError, type CrmData, type CrmLead } from '../../api/intro';
import { Button } from '../../shared/Button';
import { cityOf } from './crmShared';

/** Tanıtım mesajı hiç denenmemiş yeni adaylar: hizmet alanında, henüz konuşulmamış, yazmamış, görüşme almamış. */
const awaitsWelcome = (lead: CrmLead) => !lead.legacy && lead.area === 'IN' && lead.status === 'PENDING'
  && !lead.whatsapp_state && !lead.booking_id && !lead.last_reply_at;

const errorCode = (error: unknown) => {
  try { return String(JSON.parse((error as { responseBody?: string }).responseBody ?? '').code ?? ''); } catch { return ''; }
};
const skippable = ['ALREADY_SENT', 'OUT_OF_AREA', 'CLOSED', 'NOT_FOUND'];

export function WelcomeSend({ data, onDone }: { data: CrmData; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  const stop = useRef(false);

  const waiting = data.leads.filter(awaitsWelcome);
  const chosen = waiting.filter(lead => !excluded.includes(lead.id));
  const blocked = data.kapso ? '' : 'Kapso bağlantısı tanımlanınca gönderebilirsiniz.';

  async function send() {
    const queue = chosen;
    const count = { sent: 0, noPhone: 0, skipped: 0, failed: 0 };
    let halted = '', failures = 0, done = 0;
    stop.current = false;
    setMessage('');
    for (const lead of queue) {
      if (stop.current) { halted = 'Gönderim durduruldu.'; break; }
      setProgress({ done, total: queue.length });
      try {
        const { code, reason } = await crmApi.whatsapp(lead.id, true);
        if (code === 'SENT') { count.sent++; failures = 0; }
        else {
          count.failed++;
          // Üst üste iki hata kişiyle değil bağlantı, şablon veya bakiyeyle ilgilidir; listenin kalanı harcanmasın.
          if (++failures === 2) halted = 'Üst üste iki mesaj gönderilemediği için durdu.' + (reason ? ' Kapso yanıtı: ' + reason : '');
        }
      } catch (error) {
        const code = errorCode(error);
        if (code === 'NO_PHONE') count.noPhone++;
        else if (skippable.includes(code)) count.skipped++;
        else {
          halted = readError(error);
          // Sunucu nedenini söylediyse bu kişiye hiç denenmedi; söylemediyse mesaj gitmiş olabilir.
          if (code) break;
          count.failed++;
        }
      }
      done++;
      if (halted) break;
    }
    setProgress(null);
    setMessage([`${count.sent} kişiye tanıtım mesajı gönderildi.`, count.failed && `${count.failed} mesaj gönderilemedi veya sonucu belirsiz.`,
      count.noPhone && `${count.noPhone} kişinin telefonu geçersiz.`, count.skipped && `${count.skipped} kişi atlandı (mesaj almış veya durumu değişmiş).`,
      halted, halted && queue.length > done && `${queue.length - done} kişi sırada kaldı.`].filter(Boolean).join(' '));
    setOpen(false);
    setExcluded([]);
    await onDone();
  }

  if (!waiting.length && !progress && !message) return null;
  return <section aria-label="Tanıtım mesajı" className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
    {message && <p role="status" className="mb-3 font-medium">{message}</p>}
    {progress ? <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="font-medium tabular-nums">Gönderiliyor: {progress.done} / {progress.total}. Bu sayfayı kapatmayın.</p>
      <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}>Durdur</Button>
    </div> : waiting.length > 0 && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p><strong className="tabular-nums">{waiting.length} yeni adaya</strong> tanıtım mesajı gitmedi.{blocked && ' ' + blocked}</p>
        {!open && <Button disabled={Boolean(blocked)} onClick={() => { setOpen(true); setMessage(''); }}>Tanıtım mesajı yolla</Button>}
      </div>
      {open && <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
        <p className="text-slate-600">Seçili kişilere WhatsApp’tan E4N tanıtımı ve takvim linki gider. Göndermek istemediğiniz kişinin işaretini kaldırın.</p>
        <button type="button" className="font-medium underline" onClick={() => setExcluded(chosen.length ? waiting.map(lead => lead.id) : [])}>{chosen.length ? 'Hiçbirini seçme' : 'Hepsini seç'}</button>
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">{waiting.map(lead => <li key={lead.id}>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
            <input type="checkbox" className="h-4 w-4 shrink-0" checked={!excluded.includes(lead.id)}
              onChange={() => setExcluded(old => old.includes(lead.id) ? old.filter(id => id !== lead.id) : [...old, lead.id])} />
            <span className="min-w-0 break-words"><span className="font-medium">{lead.name}</span> <span className="text-slate-600">{[lead.phone, cityOf(lead)].filter(Boolean).join(' · ')}</span></span>
          </label></li>)}</ul>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!chosen.length || Boolean(blocked)} onClick={send}>{chosen.length} kişiye yolla</Button>
          <Button variant="outline" onClick={() => { setOpen(false); setExcluded([]); }}>Vazgeç</Button>
        </div>
      </div>}
    </>}
  </section>;
}
