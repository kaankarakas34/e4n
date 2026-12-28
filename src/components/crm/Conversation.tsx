import { useCallback, useEffect, useRef, useState } from 'react';
import { crmApi, readError, type CrmMessage } from '../../api/intro';
import { Button } from '../../shared/Button';
import { dateTime, field, whatsappLabels, whatsappLink, whatsappTone } from './crmShared';

const kinds: Record<string, string> = { WELCOME: 'Otomatik tanıtım', NUDGE: 'Otomatik hatırlatma', MEETING: 'Otomatik hatırlatma', BOOKED: 'Otomatik görüşme onayı', HOST: 'Görüşmeyi yapacak kişiye' };

export function Conversation({ leadId, phone, version, onSent }: { leadId: string; phone?: string | null; version: number; onSent: () => Promise<void> }) {
  const [chat, setChat] = useState<{ messages: CrmMessage[]; replyUntil: string | null } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  // Bağlantı koparsa aynı mesaj aynı kimlikle yinelenir; adaya iki kez gitmez.
  const request = useRef({ text: '', id: '' });

  const load = useCallback(() => crmApi.messages(leadId).then(setChat).catch(reason => setError(readError(reason))), [leadId]);
  useEffect(() => { void load(); }, [load, version]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);
  const count = chat?.messages.length ?? 0;
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [count]);

  async function send() {
    const body = text.trim();
    if (request.current.text !== body) request.current = { text: body, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      const result = await crmApi.reply(leadId, body, request.current.id);
      if (result.state === 'FAILED') setError('Mesaj gönderilemedi. ' + (result.reason ?? ''));
      else {
        setText('');
        if (result.state === 'UNKNOWN') setError('Mesajın gidip gitmediği doğrulanamadı. Yeniden yazmadan önce durumunu kontrol edin.');
      }
      request.current = { text: '', id: '' };
      await Promise.all([load(), onSent()]);
    } catch (reason) { setError(readError(reason)); } finally { setBusy(false); }
  }

  const open = Boolean(chat?.replyUntil && Date.parse(chat.replyUntil) > Date.now());
  const link = whatsappLink(phone);
  return <section className="space-y-2 text-sm">
    <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">WhatsApp konuşması</h3>
      {link && <a className="font-medium underline" href={link} target="_blank" rel="noreferrer">Kendi WhatsApp’ımda aç</a>}</div>
    {chat && !count && <p className="text-slate-600">Henüz mesaj yok.</p>}
    {count > 0 && <ol ref={list} className="max-h-80 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
      {chat!.messages.map(message => <li key={message.id} className={'w-fit max-w-[85%] rounded-lg border border-slate-200 bg-white px-3 py-2 ' + (message.direction === 'OUT' ? 'ml-auto' : '')}>
        <p className="whitespace-pre-wrap break-words">{message.body}</p>
        <p className="mt-1 text-xs text-slate-600">{[message.direction === 'IN' ? 'Aday' : kinds[message.kind] ?? message.actor, dateTime.format(new Date(message.createdAt))].filter(Boolean).join(' · ')}
          {message.direction === 'OUT' && <span className={whatsappTone(message.state)}> · {whatsappLabels[message.state] ?? message.state}</span>}</p>
        {message.error && <p className="text-xs text-red-700">{message.error}</p>}
      </li>)}</ol>}
    {open ? <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); void send(); }}>
      <textarea aria-label="WhatsApp mesajı" rows={2} maxLength={4096} className={field + ' min-w-0 flex-1 py-2'} placeholder="Cevabınızı yazın" value={text} onChange={event => setText(event.target.value)} />
      <Button type="submit" size="sm" className="h-10" disabled={busy || !text.trim()}>{busy ? 'Gönderiliyor…' : 'Gönder'}</Button>
    </form> : chat && <p className="text-slate-600">Buradan serbest mesaj, yalnız aday yazdıktan sonraki 24 saat içinde gönderilebilir. Bu WhatsApp’ın kuralıdır.</p>}
    {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
  </section>;
}
