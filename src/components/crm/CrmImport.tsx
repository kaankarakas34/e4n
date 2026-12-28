import { useState } from 'react';
import * as XLSX from 'xlsx';
import { crmApi, readError, type CrmLead, type ImportResult, type ImportRow } from '../../api/intro';
import { Button } from '../../shared/Button';
import { field } from './crmShared';

// server/src/crm-import.js ile aynı tarih; son kararı sunucu verir.
const newSince = Date.parse('2026-12-07T00:00:00+03:00');
const batchSize = 25;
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

const phoneKey = (value?: string | null) => { const digits = String(value ?? '').replace(/\D/g, ''); return digits.length >= 7 ? digits.slice(-10) : ''; };
const emailKey = (value?: string | null) => String(value ?? '').trim().toLowerCase();

function parse(data: Record<string, unknown>[], source: string, leads: CrmLead[]) {
  // Anahtar: telefon veya e-posta; değer: kayıt Eski lead bölümünde mi.
  const known = new Map<string, { legacy: boolean }>();
  for (const { phone, email, legacy } of leads) for (const key of [phoneKey(phone), emailKey(email)]) if (key && known.get(key)?.legacy !== false) known.set(key, { legacy });
  const rows: ImportRow[] = [], fresh: ImportRow[] = [];
  const count: ImportResult = { added: 0, old: 0, reapplied: 0, duplicates: 0 };
  for (const item of data) {
    const read = (...names: string[]) => { const value = getRowVal(item, names); return value instanceof Date ? value.toISOString() : String(value ?? '').trim(); };
    const name = read('first_name', 'first name', 'firstname', 'name', 'ad', 'adı', 'adsoyad', 'ad soyad', 'ad_soyad');
    const email = read('email', 'e-mail', 'eposta', 'e-posta');
    const phone = read('phone_number', 'phone', 'tel', 'telefon', 'telefon_numarası', 'telefon numarası');
    if (!name && !email && !phone) continue;
    const work = read('çalışma_durumunuz', 'unvan', 'ünvan', 'calisma_durumu', 'calisma_durumunuz_/_unvaniniz');
    const sector = read('faaliyet_gösterdiğiniz_sektör', 'sektör', 'sektor', 'is_kolu', 'iş_kolu', 'faaliyet_gosterilen');
    const row: ImportRow = { name, email, phone, profession: source === 'education_application' ? work || sector : sector || work, form_data: {
      city: read('city', 'sehir', 'şehir', 'il', 'ili', 'sehirler', 'şehirler'), own_business: read('kendi_işinizin_sahibi_misiniz', 'kendi_isiniz', 'sahibi_misiniz', 'is_sahibi'),
      platform: read('platform'), created_time: read('created_time', 'tarih', 'created_at'), work_status: work,
      // Reklam raporu elle eklenen Meta adaylarını da doğru reklamda saysın.
      ...(source === 'meta_import' && Object.fromEntries(['ad_id', 'ad_name', 'campaign_name', 'form_id'].map(name => ['meta_' + name, String(item[name] ?? '').trim()]))) } };
    rows.push(row);
    const applied = Date.parse(row.form_data.created_time), keys = [phoneKey(phone), emailKey(email)].filter(Boolean);
    const matches = keys.flatMap(key => known.get(key) ?? []);
    if (matches.length && !(applied >= newSince && matches.every(match => match.legacy))) { count.duplicates++; continue; }
    const legacy = applied < newSince;
    count[matches.length ? 'reapplied' : legacy ? 'old' : 'added']++;
    if (!legacy) fresh.push(row);
    for (const key of keys) known.set(key, { legacy });
  }
  return { rows, fresh, count };
}

const summary = ({ added, old, reapplied, duplicates }: ImportResult) => [`${added} yeni aday`, reapplied && `${reapplied} yeniden başvuran eski lead`,
  old && `${old} eski başvuru (Eski lead bölümüne)`, `${duplicates} zaten kayıtlı, atlandı`].filter(Boolean).join(' · ') + '.';

/** Excel/CSV aktarımı. Aktarılan adaylara otomatik mesaj gitmez. */
export function CrmImport({ leads, onDone }: { leads: CrmLead[] | null; onDone: () => Promise<void> }) {
  const [source, setSource] = useState<keyof typeof kinds>('meta_import');
  const [result, setResult] = useState<ReturnType<typeof parse> | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('');

  async function read(file?: File) {
    setResult(null);
    setMessage('');
    if (!file || !leads) return;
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
    const total: ImportResult = { added: 0, old: 0, reapplied: 0, duplicates: 0 };
    let failed = '';
    for (let start = 0; start < result.rows.length && !failed; start += batchSize) {
      setProgress(start);
      try {
        const saved = await crmApi.importLeads(source, result.rows.slice(start, start + batchSize));
        for (const key of Object.keys(total) as (keyof ImportResult)[]) total[key] += saved[key];
      } catch (error) { failed = ' Kalan kayıtlar eklenemedi: ' + readError(error) + ' Dosyayı yeniden seçin; eklenenler atlanır.'; }
    }
    setProgress(null);
    setMessage(summary(total) + failed);
    setResult(null);
    await onDone();
  }

  return <section className="max-w-xl space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-sm">
    <h2 className="text-base font-bold">Excel’den aday ekle</h2>
    <p className="text-slate-600">Dosyanın tamamını her seferinde yükleyebilirsiniz: kayıtlı telefon ve e-postalar atlanır, 7 Aralık 2026’dan önceki başvurular Eski lead bölümüne girer. Bu yolla eklenen adaylara mesaj kendiliğinden gitmez; yükledikten sonra yukarıdaki “Tanıtım mesajı yolla” düğmesiyle gönderirsiniz.</p>
    <label className="block font-medium">Kayıt türü<select className={field + ' mt-1 w-full'} value={source} disabled={progress !== null}
      onChange={event => { setSource(event.target.value as keyof typeof kinds); setResult(null); }}>
      {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <input key={source + message} aria-label="Dosya" type="file" accept=".xlsx,.xls,.csv" disabled={!leads || progress !== null} onChange={event => read(event.target.files?.[0])} />
    {!leads && <p>Kayıtlı adaylar yükleniyor. Liste gelince dosya seçebilirsiniz.</p>}
    {result && <div className="space-y-3"><p className="font-medium">{summary(result.count)}</p>
      <ul className="divide-y divide-slate-100">{result.fresh.slice(0, 5).map((row, index) => <li key={index} className="py-1.5">{[row.name, row.phone, row.form_data.city].filter(Boolean).join(' · ')}</li>)}</ul>
      <Button disabled={result.count.duplicates === result.rows.length || progress !== null} onClick={save}>{progress !== null ? `${progress} / ${result.rows.length}` : 'CRM’e ekle'}</Button></div>}
    {message && <p role="status" className="font-medium">{message}</p>}
  </section>;
}
