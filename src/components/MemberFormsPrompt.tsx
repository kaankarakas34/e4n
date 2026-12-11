import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { memberFormsApi } from '../api/api';

// Panoda tek bir hatırlatma: sıradaki doldurulmamış form. Bekleyen yoksa hiçbir şey göstermez.
export function MemberFormsPrompt() {
  const [next, setNext] = useState<{ title: string; waiting: number } | null>(null);

  useEffect(() => {
    let current = true;
    memberFormsApi.mine().then(result => {
      if (!current || !result.enabled) return;
      const waiting = result.forms.filter(form => !form.completedAt);
      if (waiting.length) setNext({ title: waiting[0].title, waiting: waiting.length });
    }).catch(() => {});
    return () => { current = false; };
  }, []);

  if (!next) return null;
  return (
    <section className="e4n-card flex flex-wrap items-center justify-between gap-3 bg-e4n-surface p-4 text-e4n-white">
      <div>
        <h2 className="font-bold">{next.title}</h2>
        <p className="text-sm text-e4n-muted">
          Zamanınız olduğunda doldurun{next.waiting > 1 ? `; sırada ${next.waiting} form var` : ''}.
        </p>
      </div>
      <Link to="/my-forms" className="inline-flex min-h-11 items-center rounded-md bg-e4n-red px-4 text-sm font-medium text-white">
        Formu aç
      </Link>
    </section>
  );
}
