import { useCallback, useEffect, useState } from 'react';
import { memberFormError, memberFormsApi, type MemberFormAnswers, type MemberFormQuestion, type MyMemberForm } from '../api/api';
import { Button } from '../shared/Button';

const field = 'w-full min-h-11 rounded-md border border-e4n-border bg-transparent px-3 py-2 text-e4n-white';

function Question({ question, value, onChange }: {
  question: MemberFormQuestion; value: string | number | string[] | undefined; onChange: (value: string | number | string[]) => void;
}) {
  const label = <>{question.label}{question.required && <span className="text-e4n-muted"> (zorunlu)</span>}</>;
  if (question.type === 'SHORT' || question.type === 'LONG') {
    return (
      <label className="block space-y-2">
        <span className="block font-medium">{label}</span>
        {question.type === 'SHORT'
          ? <input className={field} maxLength={300} value={(value as string) ?? ''} onChange={event => onChange(event.target.value)} />
          : <textarea className={field} rows={4} maxLength={4000} value={(value as string) ?? ''} onChange={event => onChange(event.target.value)} />}
      </label>
    );
  }
  const options = question.type === 'SCALE' ? [1, 2, 3, 4, 5] : question.options ?? [];
  const selected = Array.isArray(value) ? value : [];
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(option => {
          const checked = question.type === 'MULTI' ? selected.includes(option as string) : value === option;
          return (
            <label key={option} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 ${checked ? 'border-e4n-red bg-e4n-elevated' : 'border-e4n-border'}`}>
              <input type={question.type === 'MULTI' ? 'checkbox' : 'radio'} name={question.id} checked={checked}
                onChange={() => onChange(question.type === 'MULTI'
                  ? (checked ? selected.filter(item => item !== option) : [...selected, option as string])
                  : option)} />
              {option}
            </label>
          );
        })}
      </div>
      {question.type === 'SCALE' && <p className="text-xs text-e4n-muted">1 en düşük, 5 en yüksek</p>}
    </fieldset>
  );
}

export function MyForms() {
  const [forms, setForms] = useState<MyMemberForm[] | null>(null);
  const [closed, setClosed] = useState(false);
  const [later, setLater] = useState<{ count: number; at: string | null }>({ count: 0, at: null });
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, MemberFormAnswers>>({});
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    memberFormsApi.mine().then(result => {
      if (!result.enabled) { setClosed(true); return; }
      setForms(result.forms);
      setLater({ count: result.later, at: result.nextOpensAt });
      setOpenId(current => current ?? result.forms.find(form => !form.completedAt)?.id ?? null);
    }).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  if (closed) return <p className="p-6">Formlar üyeliğiniz başladıktan sonra açılır.</p>;
  if (failed) return <div className="p-6" role="alert"><p>Formlar yüklenemedi.</p><Button variant="quiet" onClick={load}>Tekrar dene</Button></div>;
  if (!forms) return <p className="p-6" role="status">Formlar yükleniyor…</p>;

  const open = forms.find(form => form.id === openId);
  const answers = open ? drafts[open.id] ?? open.answers : {};
  const done = forms.filter(form => form.completedAt).length;

  const save = async (complete: boolean) => {
    if (!open) return;
    setBusy(true);
    setMessage(null);
    try {
      const { completedAt } = await memberFormsApi.save(open.id, answers, complete);
      const next = forms.map(form => form.id === open.id ? { ...form, answers, completedAt } : form);
      setForms(next);
      setMessage({ text: complete ? 'Form tamamlandı. Teşekkürler.' : 'Kaydedildi. Dilediğiniz zaman devam edebilirsiniz.', error: false });
      if (complete) setOpenId(null);
    } catch (error) {
      setMessage({ text: memberFormError(error, 'Kaydedilemedi. Tekrar deneyin.'), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-8 text-e4n-white sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-black tracking-[-0.045em]">Formlarım</h1>
        <p className="mt-1 text-sm text-e4n-muted">
          {forms.length ? `${done} / ${forms.length} form tamamlandı. Hepsini bir seferde doldurmanız gerekmiyor.` : 'Şu anda doldurulacak form yok.'}
          {later.count > 0 && later.at && ` Sıradaki form ${new Date(later.at).toLocaleDateString('tr-TR')} tarihinde açılacak.`}
        </p>
      </header>
      {message && <p role={message.error ? 'alert' : 'status'} className="rounded-md border border-e4n-border p-3 text-sm">{message.text}</p>}
      {forms.map(form => (
        <section key={form.id} className="e4n-card bg-e4n-surface p-4">
          <button type="button" aria-expanded={form.id === openId} className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
            onClick={() => { setOpenId(form.id === openId ? null : form.id); setMessage(null); }}>
            <span className="font-bold">{form.title}</span>
            <span className="shrink-0 text-sm text-e4n-muted">
              {form.completedAt ? 'Tamamlandı' : Object.keys(form.answers).length ? 'Yarım kaldı' : `${form.questions.length} soru`}
            </span>
          </button>
          {form.id === openId && (
            <div className="mt-4 space-y-6 border-t border-e4n-border pt-4">
              {form.description && <p className="text-sm text-e4n-muted">{form.description}</p>}
              {form.questions.map(question => (
                <Question key={question.id} question={question} value={answers[question.id]}
                  onChange={value => setDrafts(current => ({ ...current, [form.id]: { ...answers, [question.id]: value } }))} />
              ))}
              <div className="flex flex-wrap gap-3">
                <Button variant="brand" disabled={busy} onClick={() => save(true)}>{form.completedAt ? 'Güncelle' : 'Tamamla'}</Button>
                {!form.completedAt && <Button variant="quiet" disabled={busy} onClick={() => save(false)}>Kaydet, sonra devam et</Button>}
              </div>
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
