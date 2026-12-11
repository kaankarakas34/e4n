import { useCallback, useEffect, useState } from 'react';
import { memberFormError, memberFormsApi, type AdminMemberForm, type MemberFormDefinition, type MemberFormQuestion, type MemberFormResponse } from '../api/api';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';

const field = 'w-full min-h-11 rounded-md border border-e4n-border bg-e4n-surface px-3 py-2 text-e4n-white';
const typeLabels: Record<MemberFormQuestion['type'], string> = {
  SHORT: 'Kısa yazı', LONG: 'Uzun yazı', SINGLE: 'Tek seçim', MULTI: 'Çok seçim', SCALE: '1–5 puan',
};
const newQuestion = (): MemberFormQuestion => ({ id: crypto.randomUUID(), type: 'SHORT', label: '', required: false });
const emptyForm = (): MemberFormDefinition => ({ title: '', description: '', questions: [newQuestion()], openAfterDays: 0, published: false });

export function AdminMemberForms() {
  const isAdmin = useAuthStore(state => state.user?.role === 'ADMIN');
  const [forms, setForms] = useState<AdminMemberForm[] | null>(null);
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<MemberFormDefinition>(emptyForm);
  const [responses, setResponses] = useState<MemberFormResponse[] | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => memberFormsApi.adminList()
    .then(result => setForms(result.forms))
    .catch(error => setMessage({ text: memberFormError(error, 'Formlar yüklenemedi.'), error: true })), []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  if (!isAdmin) return <p className="p-6" role="alert">Bu alan yalnızca admin içindir.</p>;

  const edit = (form: AdminMemberForm | null) => {
    setSelected(form?.id ?? 'new');
    setDraft(form ? {
      title: form.title, description: form.description, questions: form.questions,
      openAfterDays: form.openAfterDays, published: form.published,
    } : emptyForm());
    setResponses(null);
    setMessage(null);
  };
  const setQuestion = (index: number, change: Partial<MemberFormQuestion>) =>
    setDraft(current => ({ ...current, questions: current.questions.map((question, i) => i === index ? { ...question, ...change } : question) }));

  const run = async (work: () => Promise<unknown>, success: string, fallback: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage({ text: success, error: false });
    } catch (error) {
      setMessage({ text: memberFormError(error, fallback), error: true });
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    const { form } = await memberFormsApi.adminSave({
      ...draft,
      questions: draft.questions.map(question => ({
        ...question,
        options: question.options?.map(option => option.trim()).filter(Boolean),
      })),
    }, selected === 'new' ? undefined : selected!);
    setSelected(form.id);
    await load();
  }, draft.published ? 'Kaydedildi. Form üyelere açık.' : 'Taslak kaydedildi. Üyeler henüz görmüyor.', 'Kaydedilemedi.');

  const remove = () => {
    if (!window.confirm('Bu form silinsin mi?')) return;
    run(async () => {
      await memberFormsApi.adminDelete(selected!);
      setSelected(null);
      await load();
    }, 'Form silindi.', 'Silinemedi.');
  };

  const showResponses = () => run(async () => {
    setResponses((await memberFormsApi.adminResponses(selected!)).responses);
  }, '', 'Yanıtlar yüklenemedi.');

  const current = forms?.find(form => form.id === selected);

  return (
    <main className="px-4 py-8 text-e4n-white sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black tracking-[-0.045em]">Üye formları</h1>
          <p className="mt-1 max-w-xl text-sm text-e4n-muted">Üyeliği başlayan kişiler görür. Kısa formlar hazırlayıp farklı günlerde açarsanız üye sıkılmadan doldurur.</p>
        </div>
        <Button variant="brand" onClick={() => edit(null)}>Yeni form</Button>
      </header>
      {message?.text && <p role={message.error ? 'alert' : 'status'} className="mt-4 rounded-md border border-e4n-border p-3 text-sm">{message.text}</p>}

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(240px,320px)_1fr]">
        <nav className="e4n-card space-y-1 bg-e4n-surface p-3" aria-label="Formlar">
          {!forms && <p role="status" className="p-2 text-sm text-e4n-muted">Yükleniyor…</p>}
          {forms && !forms.length && <p className="p-2 text-sm text-e4n-muted">Henüz form yok.</p>}
          {forms?.map(form => (
            <button key={form.id} type="button" onClick={() => edit(form)} aria-current={form.id === selected}
              className={`block w-full rounded-md p-3 text-left hover:bg-e4n-elevated ${form.id === selected ? 'bg-e4n-elevated' : ''}`}>
              <span className="block font-medium">{form.title}</span>
              <span className="block text-xs text-e4n-muted">
                {form.published ? 'Yayında' : 'Taslak'} · {form.openAfterDays ? `${form.openAfterDays}. günde` : 'hemen'} · {form.completed} tamamladı
              </span>
            </button>
          ))}
        </nav>

        {selected && (
          <section className="e4n-card min-w-0 space-y-4 bg-e4n-surface p-4">
            <label className="block space-y-1"><span className="text-sm font-medium">Form adı</span>
              <input className={field} maxLength={120} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
            <label className="block space-y-1"><span className="text-sm font-medium">Kısa açıklama</span>
              <textarea className={field} rows={2} maxLength={1000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
            <label className="block space-y-1"><span className="text-sm font-medium">Üyelik başladıktan kaç gün sonra açılsın?</span>
              <input className={field} type="number" min={0} max={730} value={draft.openAfterDays}
                onChange={event => setDraft({ ...draft, openAfterDays: Math.trunc(Number(event.target.value)) })} /></label>

            <ol className="space-y-3">
              {draft.questions.map((question, index) => (
                <li key={question.id} className="space-y-2 rounded-md border border-e4n-border p-3">
                  <label className="block space-y-1"><span className="text-sm font-medium">{index + 1}. soru</span>
                    <input className={field} maxLength={300} value={question.label} onChange={event => setQuestion(index, { label: event.target.value })} /></label>
                  <div className="flex flex-wrap items-center gap-3">
                    <select aria-label={`${index + 1}. soru türü`} className={field.replace('w-full', 'w-auto')} value={question.type}
                      onChange={event => setQuestion(index, { type: event.target.value as MemberFormQuestion['type'] })}>
                      {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" checked={question.required} onChange={event => setQuestion(index, { required: event.target.checked })} />Zorunlu
                    </label>
                    {draft.questions.length > 1 && (
                      <Button variant="quiet" onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })}>Soruyu kaldır</Button>
                    )}
                  </div>
                  {(question.type === 'SINGLE' || question.type === 'MULTI') && (
                    <label className="block space-y-1"><span className="text-sm text-e4n-muted">Seçenekler (her satıra bir tane)</span>
                      <textarea className={field} rows={3} value={(question.options ?? []).join('\n')}
                        onChange={event => setQuestion(index, { options: event.target.value.split('\n') })} /></label>
                  )}
                </li>
              ))}
            </ol>
            <Button variant="quiet" onClick={() => setDraft({ ...draft, questions: [...draft.questions, newQuestion()] })}>Soru ekle</Button>

            <label className="flex min-h-11 items-center gap-2 border-t border-e4n-border pt-3">
              <input type="checkbox" checked={draft.published} onChange={event => setDraft({ ...draft, published: event.target.checked })} />Üyelere açık (yayında)
            </label>
            <div className="flex flex-wrap gap-3">
              <Button variant="brand" disabled={busy} onClick={save}>Kaydet</Button>
              {current && <Button variant="quiet" disabled={busy} onClick={showResponses}>Yanıtları göster ({current.started})</Button>}
              {current && !current.started && <Button variant="quiet" disabled={busy} onClick={remove}>Formu sil</Button>}
            </div>

            {responses && (
              <div className="space-y-3 border-t border-e4n-border pt-4">
                <h2 className="font-bold">Yanıtlar</h2>
                {!responses.length && <p className="text-sm text-e4n-muted">Henüz yanıt yok.</p>}
                {responses.map(response => (
                  <details key={response.userId} className="rounded-md border border-e4n-border p-3">
                    <summary className="cursor-pointer">{response.name} · {response.completedAt ? 'tamamladı' : 'devam ediyor'}</summary>
                    <p className="mt-1 text-xs text-e4n-muted">{response.email} · {new Date(response.updatedAt).toLocaleDateString('tr-TR')}</p>
                    <dl className="mt-3 space-y-2">
                      {current?.questions.map(question => {
                        const value = response.answers[question.id];
                        return (
                          <div key={question.id}>
                            <dt className="text-sm text-e4n-muted">{question.label}</dt>
                            <dd className="whitespace-pre-wrap break-words">{value === undefined ? 'Boş' : Array.isArray(value) ? value.join(', ') : value}</dd>
                          </div>
                        );
                      })}
                    </dl>
                  </details>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
