import { useState } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../../api/api';
import type { CrmLead } from '../../api/intro';
import { Button } from '../../shared/Button';
import { field } from './crmShared';

type Row = { name: string; email: string; phone: string; profession: string; form_data: Record<string, string> };
const kinds = { meta_import: 'Meta reklam formu', education_application: 'Eğitim başvurusu', legacy_data: 'Eski kayıt' };

const getRowVal = (row: Record<string, unknown>, keywords: string[]) => {
  const keys = Object.keys(row);
  
  // Normalization helper (case & Turkish-character insensitive)
  const norm = (str: string) => {
    return String(str)
      .replace(/İ/g, 'i')
      .replace(/ı/g, 'i')
      .replace(/I/g, 'i')
      .replace(/Ğ/g, 'g')
      .replace(/ğ/g, 'g')
      .replace(/Ü/g, 'u')
      .replace(/ü/g, 'u')
      .replace(/Ş/g, 's')
      .replace(/ş/g, 's')
      .replace(/Ö/g, 'o')
      .replace(/ö/g, 'o')
      .replace(/Ç/g, 'c')
      .replace(/ç/g, 'c')
      .toLowerCase()
      .replace(/[\s_?/\\()-]/g, '');
  };

  // First pass: exact matches (case-insensitive and clean-character-insensitive)
  for (const k of keys) {
    const cleanK = norm(k);
    for (const kw of keywords) {
      const cleanKw = norm(kw);
      if (cleanK === cleanKw) {
        return row[k];
      }
    }
  }

  // Second pass: partial matches (includes) for keywords > 3 chars
  const isSearchingName = keywords.includes('first_name') || keywords.includes('name') || keywords.includes('ad') || keywords.includes('adsoyad') || keywords.includes('isim');
  
  for (const k of keys) {
    const cleanK = norm(k);
    
    // If we are looking for a person's name, skip common marketing campaign/form columns containing "name" or "id"
    if (isSearchingName) {
      if (cleanK.includes('campaign') || cleanK.includes('adset') || cleanK.includes('form') || cleanK.includes('creative') || cleanK.includes('adid') || cleanK.includes('adname') || cleanK === 'id' || cleanK === 'leadid') {
        continue;
      }
    }
    
    for (const kw of keywords) {
      const cleanKw = norm(kw);
      if (cleanKw.length <= 3) continue; // Skip short keywords in partial matching to avoid false positives (like 'il' in 'email' or 'ad' in 'adid')
      
      if (cleanK.includes(cleanKw) || cleanKw.includes(cleanK)) {
        return row[k];
      }
    }
  }
  return undefined;
};

const phoneKey = (value?: string | null) => String(value ?? '').replace(/\D/g, '').slice(-10);
const emailKey = (value?: string | null) => String(value ?? '').trim().toLowerCase();

function parse(data: Record<string, unknown>[], source: string, leads: CrmLead[]) {
  const phones = new Set(leads.map(lead => phoneKey(lead.phone)).filter(Boolean));
  const emails = new Set(leads.map(lead => emailKey(lead.email)).filter(Boolean));
  const rows: Row[] = [];
  let duplicates = 0;
  for (const item of data) {
    const read = (...names: string[]) => { const value = getRowVal(item, names); return value instanceof Date ? value.toISOString() : String(value ?? '').trim(); };
    const name = read('first_name', 'first name', 'firstname', 'name', 'ad', 'adı', 'adsoyad', 'ad soyad', 'ad_soyad');
    if (!name) continue;
    const email = read('email', 'e-mail', 'eposta', 'e-posta');
    const phone = read('phone_number', 'phone', 'tel', 'telefon', 'telefon_numarası', 'telefon numarası');
    const work = read('çalışma_durumunuz', 'unvan', 'ünvan', 'calisma_durumu', 'calisma_durumunuz_/_unvaniniz');
    const sector = read('faaliyet_gösterdiğiniz_sektör', 'sektör', 'sektor', 'is_kolu', 'iş_kolu', 'faaliyet_gosterilen');
    if ((phoneKey(phone) && phones.has(phoneKey(phone))) || (emailKey(email) && emails.has(emailKey(email)))) { duplicates++; continue; }
    if (phoneKey(phone)) phones.add(phoneKey(phone));
    if (emailKey(email)) emails.add(emailKey(email));
    rows.push({ name, email, phone, profession: source === 'education_application' ? work || sector : sector || work, form_data: {
      city: read('city', 'sehir', 'şehir', 'il', 'ili', 'sehirler', 'şehirler'), own_business: read('kendi_işinizin_sahibi_misiniz', 'kendi_isiniz', 'sahibi_misiniz', 'is_sahibi'),
      platform: read('platform'), created_time: read('created_time', 'tarih', 'created_at'), work_status: work,
      // Reklam raporu elle eklenen Meta adaylarını da doğru reklamda saysın.
      ...(source === 'meta_import' && Object.fromEntries(['ad_id', 'ad_name', 'campaign_name', 'form_id'].map(name => ['meta_' + name, String(item[name] ?? '').trim()]))) } });
  }
  return { rows, duplicates };
}

/** Excel/CSV aktarımı. Aktarılan adaylara otomatik mesaj gitmez. */
export function CrmImport({ leads, onDone }: { leads: CrmLead[]; onDone: () => Promise<void> }) {
  const [source, setSource] = useState<keyof typeof kinds>('meta_import');
  const [result, setResult] = useState<ReturnType<typeof parse> | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('');

  async function read(file?: File) {
    setResult(null);
    setMessage('');
    if (!file) return;
    try {
      const bytes = await file.arrayBuffer();
      // Meta'nın CSV dosyaları UTF-8 olabilir; işaretsiz dosyada Türkçe harfler bozulmasın.
      let text: string | null = null;
      if (/\.csv$/i.test(file.name)) try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* Başka kodlama: kitaplık çözer. */ }
      const book = text === null ? XLSX.read(bytes, { cellDates: true }) : XLSX.read(text, { type: 'string', cellDates: true });
      setResult(parse(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]), source, leads));
    } catch { setMessage('Dosya okunamadı. Excel veya CSV dosyası seçin.'); }
  }
  async function save() {
    if (!result) return;
    let failed = 0;
    for (const [index, row] of result.rows.entries()) {
      setProgress(index + 1);
      await api.submitPublicVisitorApplication({ ...row, source, kvkk_accepted: true }).catch(() => { failed++; });
    }
    setProgress(null);
    setMessage(result.rows.length - failed + ' aday eklendi.' + (failed ? ' ' + failed + ' aday eklenemedi.' : ''));
    setResult(null);
    await onDone();
  }

  return <section className="max-w-xl space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-sm">
    <h2 className="text-base font-bold">Excel’den aday ekle</h2>
    <p className="text-slate-600">Kayıtlı telefon ve e-postalar atlanır. Bu yolla eklenen adaylara otomatik WhatsApp mesajı gitmez.</p>
    <label className="block font-medium">Kayıt türü<select className={field + ' mt-1 w-full'} value={source} disabled={progress !== null}
      onChange={event => { setSource(event.target.value as keyof typeof kinds); setResult(null); }}>
      {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <input key={source + message} aria-label="Dosya" type="file" accept=".xlsx,.xls,.csv" disabled={progress !== null} onChange={event => read(event.target.files?.[0])} />
    {result && <div className="space-y-3"><p><strong>{result.rows.length}</strong> yeni aday, {result.duplicates} kayıtlı aday bulundu.</p>
      <ul className="divide-y divide-slate-100">{result.rows.slice(0, 5).map((row, index) => <li key={index} className="py-1.5">{[row.name, row.phone, row.form_data.city].filter(Boolean).join(' · ')}</li>)}</ul>
      <Button disabled={!result.rows.length || progress !== null} onClick={save}>{progress !== null ? `${progress} / ${result.rows.length}` : 'CRM’e ekle'}</Button></div>}
    {message && <p role="status" className="font-medium">{message}</p>}
  </section>;
}
