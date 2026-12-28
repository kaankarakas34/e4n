// Meta formlarının yazıldığı Google Sheet'te çalışır: Uzantılar > Apps Script.
// Bir kez "kur" çalıştırılır; günlükte çıkan anahtar Vercel'e SHEET_LEADS_SECRET adıyla girilir.
// Sonra her 5 dakikada bir yeni satırlar E4N CRM'e gider; son 24 saatte başvurana tanıtım mesajı kendiliğinden yollanır. Hata olursa Google, Sheet sahibine e-posta atar.
const ADRES = 'https://www.event4network.com/api/sheet/leads';

function kur() {
  const ayar = PropertiesService.getScriptProperties();
  if (!ayar.getProperty('ANAHTAR')) ayar.setProperty('ANAHTAR', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'gonder').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('gonder').timeBased().everyMinutes(5).create();
  console.log('SHEET_LEADS_SECRET = ' + ayar.getProperty('ANAHTAR'));
}

function gonder() {
  const kilit = LockService.getScriptLock();
  if (!kilit.tryLock(1000)) return;
  try {
    const ayar = PropertiesService.getScriptProperties();
    for (const sayfa of SpreadsheetApp.getActive().getSheets()) {
      const [basliklar, ...satirlar] = sayfa.getDataRange().getValues();
      if (!basliklar.includes('created_time')) continue;
      const anahtar = 'SATIR_' + sayfa.getSheetId();
      let giden = Number(ayar.getProperty(anahtar) || 0);
      if (giden > satirlar.length) giden = 0; // Satır silinmiş: baştan yollanır, CRM kayıtlıları atlar.
      while (giden < satirlar.length) {
        const parca = satirlar.slice(giden, giden + 5);
        const govde = JSON.stringify({ rows: parca.map(satir => Object.fromEntries(basliklar.map((ad, i) => [String(ad), satir[i]]).filter(([ad]) => ad))) });
        const imza = Utilities.computeHmacSha256Signature(govde, ayar.getProperty('ANAHTAR'), Utilities.Charset.UTF_8)
          .map(b => (b & 255).toString(16).padStart(2, '0')).join('');
        const yanit = UrlFetchApp.fetch(ADRES, { method: 'post', contentType: 'application/json; charset=utf-8', payload: govde, headers: { 'X-E4N-Signature': imza }, muteHttpExceptions: true });
        if (yanit.getResponseCode() !== 200) throw new Error('E4N yanıtı: ' + yanit.getResponseCode());
        giden += parca.length;
        ayar.setProperty(anahtar, String(giden));
      }
    }
  } finally { kilit.releaseLock(); }
}
