// Kişinin kendi takviminden yalnız dolu saatleri okur. Etkinlik adı, yeri ve katılımcıları alınmaz, saklanmaz.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import ICAL from 'ical.js';

const env = () => process.env;
const key = () => {
  if (!env().JWT_SECRET) throw new Error('JWT_SECRET missing');
  return Buffer.from(hkdfSync('sha256', env().JWT_SECRET, '', 'e4n-intro-calendar', 32));
};
export function seal(text) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
export function unseal(value) {
  const raw = Buffer.from(value, 'base64url'), decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** revoked: kişi izni kaldırmış veya bağlantı artık geçersiz; yeniden bağlaması gerekir. */
const problem = (code, revoked = false) => Object.assign(new Error(code), { code, revoked });
const testOrigin = () => env().NODE_ENV === 'test' ? env().CALENDAR_TEST_ORIGIN : null;
const at = url => testOrigin() ? testOrigin() + '/' + new URL(url).hostname + new URL(url).pathname + new URL(url).search : url;
const call = (url, options = {}) => fetch(at(url), { signal: AbortSignal.timeout(7000), ...options });

const providers = {
  google: {
    id: () => env().GOOGLE_CALENDAR_CLIENT_ID, secret: () => env().GOOGLE_CALENDAR_CLIENT_SECRET,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    // İkinci izin yalnız E4N'nin açtığı takvimi kapsar; kişinin kendi etkinliklerine erişim vermez.
    scope: 'https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.app.created', extra: { access_type: 'offline', prompt: 'consent' },
    async busy(access, from, to) {
      const response = await call('https://www.googleapis.com/calendar/v3/freeBusy', { method: 'POST',
        headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' },
        body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: 'primary' }] }) });
      const calendar = Object.values((await response.json().catch(() => null))?.calendars ?? {})[0];
      if (!response.ok || !Array.isArray(calendar?.busy) || calendar.errors?.length) throw problem('GOOGLE_READ', response.status === 401);
      return calendar.busy.map(item => [new Date(item.start), new Date(item.end)]);
    },
  },
  outlook: {
    id: () => env().MICROSOFT_CALENDAR_CLIENT_ID, secret: () => env().MICROSOFT_CALENDAR_CLIENT_SECRET,
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'offline_access https://graph.microsoft.com/Calendars.ReadBasic', extra: { prompt: 'select_account' },
    async busy(access, from, to) {
      const list = [];
      let url = 'https://graph.microsoft.com/v1.0/me/calendarView?' + new URLSearchParams({
        startDateTime: from.toISOString(), endDateTime: to.toISOString(), $select: 'start,end,showAs,isCancelled', $top: '500' });
      for (let page = 0; url; page++) {
        if (page === 10 || !url.startsWith('https://graph.microsoft.com/')) throw problem('OUTLOOK_READ');
        const response = await call(url, { headers: { authorization: 'Bearer ' + access, prefer: 'outlook.timezone="UTC"' } });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.value)) throw problem('OUTLOOK_READ', response.status === 401);
        for (const item of data.value) if (!item.isCancelled && !['free', 'workingElsewhere'].includes(item.showAs)) {
          list.push([new Date(item.start.dateTime.slice(0, 19) + 'Z'), new Date(item.end.dateTime.slice(0, 19) + 'Z')]);
        }
        url = data['@odata.nextLink'];
      }
      return list;
    },
  },
};
export const oauthReady = name => Boolean(Object.hasOwn(providers, name) && providers[name].id() && providers[name].secret());

export function authorizeUrl(name, { redirect, state, email }) {
  const provider = providers[name];
  return provider.authorize + '?' + new URLSearchParams({ client_id: provider.id(), redirect_uri: redirect, response_type: 'code',
    scope: provider.scope, state, login_hint: email, ...provider.extra });
}

async function tokens(name, fields) {
  const provider = providers[name];
  const response = await call(provider.token, { method: 'POST', body: new URLSearchParams({ client_id: provider.id(), client_secret: provider.secret(), ...fields }) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) throw problem('OAUTH_' + (data?.error ?? response.status), data?.error === 'invalid_grant');
  return data;
}
/** Onay kodunu kalıcı anahtara çevirir. Takvim izni işaretlenmediyse hata verir. */
export async function exchangeCode(name, code, redirect) {
  const data = await tokens(name, { grant_type: 'authorization_code', code, redirect_uri: redirect });
  if (!data.refresh_token || (name === 'google' && !providers.google.scope.split(' ').every(scope => String(data.scope).split(' ').includes(scope)))) throw problem('SCOPE_MISSING');
  return data.refresh_token;
}

// Yalnız bilinen takvim servislerine istek atılır; adres kişiden geldiği için başka sunucu açılmaz.
const linkHosts = /^(calendar\.google\.com|outlook\.(live|office365|office)\.com|([a-z\d-]+\.)?calendar\.yahoo\.com|calendar\.zoho\.(com|eu)|([a-z\d-]+\.)*icloud\.com)$/;
export function calendarLink(value) {
  try {
    const url = new URL(String(value).trim().replace(/^webcals?:/i, 'https:'));
    return url.protocol === 'https:' && !url.port && !url.username && linkHosts.test(url.hostname) ? url.href : null;
  } catch { return null; }
}

async function download(link) {
  let url = calendarLink(link);
  for (let hop = 0; url && hop < 4; hop++) {
    const response = await call(url, { redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) { url = calendarLink(new URL(response.headers.get('location') ?? '', url)); continue; }
    if (!response.ok) throw problem('LINK_' + response.status, [401, 403, 404, 410].includes(response.status));
    const parts = [];
    let size = 0;
    for await (const part of response.body) {
      if ((size += part.length) > 10_000_000) throw problem('LINK_TOO_BIG');
      parts.push(part);
    }
    return Buffer.concat(parts).toString('utf8');
  }
  throw problem('LINK_INVALID', true);
}

export function busyFromIcs(text, from, to) {
  let root;
  try { root = new ICAL.Component(ICAL.parse(text)); } catch { throw problem('LINK_NOT_CALENDAR'); }
  if (root.name !== 'vcalendar') throw problem('LINK_NOT_CALENDAR');
  const list = [];
  // Tüm gün etkinliği İstanbul günüdür; saat dilimi yazılmamış saat de İstanbul saati sayılır.
  const zoned = time => time.isDate || time.zone === ICAL.Timezone.localTimezone
    ? new Date(Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second) - 3 * 3600000) : time.toJSDate();
  const add = (component, start, end) => {
    const free = component.getFirstPropertyValue('transp') === 'TRANSPARENT' || component.getFirstPropertyValue('status') === 'CANCELLED'
      || ['FREE', 'WORKINGELSEWHERE'].includes(String(component.getFirstPropertyValue('x-microsoft-cdo-busystatus')).toUpperCase());
    const [first, last] = [zoned(start), zoned(end)];
    if (!free && first < last && first < to && last > from) list.push([first, last]);
  };
  const groups = new Map();
  for (const component of root.getAllSubcomponents('vevent')) {
    const uid = component.getFirstPropertyValue('uid') ?? component;
    const group = groups.get(uid) ?? { changed: [] };
    if (component.hasProperty('recurrence-id')) group.changed.push(component); else group.main = component;
    groups.set(uid, group);
  }
  for (const { main, changed } of groups.values()) {
    if (!main) { for (const item of changed) { const event = new ICAL.Event(item); add(item, event.startDate, event.endDate); } continue; }
    const event = new ICAL.Event(main, { exceptions: changed });
    if (!event.isRecurring()) { if (event.startDate) add(main, event.startDate, event.endDate); continue; }
    const series = event.iterator();
    // Başka güne taşınmış tekrarlar da okunsun diye taşınanlar ayrıca eklenir.
    for (const item of changed) { const moved = new ICAL.Event(item); add(item, moved.startDate, moved.endDate); }
    const replaced = new Set(changed.map(item => item.getFirstPropertyValue('recurrence-id').toUnixTime()));
    for (let next = series.next(), count = 0; next; next = series.next()) {
      if (++count > 50000) throw problem('LINK_TOO_BIG');
      if (zoned(next) >= to) break;
      if (replaced.has(next.toUnixTime())) continue;
      const end = next.clone();
      end.addDuration(event.duration);
      add(main, next, end);
    }
  }
  return list;
}

/** Dolu aralıkları döner. secret, sağlayıcı yeni anahtar verdiyse saklanacak yeni değerdir. */
export async function readBusy(name, secret, from, to) {
  if (name === 'link') return { busy: busyFromIcs(await download(secret), from, to), secret };
  const data = await tokens(name, { grant_type: 'refresh_token', refresh_token: secret, ...(name === 'outlook' ? { scope: providers.outlook.scope } : {}) });
  return { busy: await providers[name].busy(data.access_token, from, to), secret: data.refresh_token ?? secret };
}

// Görüşmeler kişinin Google hesabında E4N'nin açtığı ayrı takvime yazılır; her görüşmenin Meet linki ayrıdır.
async function googleCalendar(secret) {
  const { access_token: access } = await tokens('google', { grant_type: 'refresh_token', refresh_token: secret });
  return async (method, path, body) => {
    const response = await call('https://www.googleapis.com/calendar/v3/calendars' + path, { method,
      headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, ok: response.ok, data: await response.json().catch(() => null) };
  };
}
const segment = value => '/' + encodeURIComponent(value);
async function newCalendar(google) {
  const { ok, status, data } = await google('POST', '', { summary: 'E4N Görüşmeleri', timeZone: 'Europe/Istanbul' });
  if (!ok || !data?.id) throw problem('MEET_CALENDAR_' + status);
  return data.id;
}
/** Kayıtlı E4N takvimi duruyorsa onu, yoksa yenisini döner. */
export async function meetCalendar(secret, known) {
  const google = await googleCalendar(secret);
  return known && (await google('GET', segment(known))).ok ? known : newCalendar(google);
}
/** Aynı görüşme için yeniden çağrılırsa ikinci etkinlik açmaz, var olanın linkini döner. */
export async function openMeet(secret, { calendar, id, title, start, end }) {
  const google = await googleCalendar(secret), key = id.replaceAll('-', '');
  const body = { id: key, summary: title, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
    conferenceData: { createRequest: { requestId: key, conferenceSolutionKey: { type: 'hangoutsMeet' } } } };
  const add = () => google('POST', segment(calendar) + '/events?conferenceDataVersion=1&sendUpdates=none', body);
  calendar ||= await newCalendar(google);
  let result = await add();
  // Kişi E4N takvimini silmiş olabilir.
  if (result.status === 404) { calendar = await newCalendar(google); result = await add(); }
  if (!result.ok && result.status !== 409) throw problem('MEET_' + result.status);
  // Google linki bazen birkaç yüz milisaniye sonra hazırlar.
  for (let attempt = 0; !result.data?.hangoutLink && attempt < 4; attempt++) {
    if (attempt) await new Promise(resolve => { setTimeout(resolve, 500); });
    result = await google('GET', segment(calendar) + '/events' + segment(key));
  }
  if (!result.data?.hangoutLink) throw problem('MEET_PENDING');
  return { calendar, url: result.data.hangoutLink };
}
export async function closeMeet(secret, { calendar, id }) {
  const { ok, status } = await (await googleCalendar(secret))('DELETE', segment(calendar) + '/events' + segment(id.replaceAll('-', '')) + '?sendUpdates=none');
  if (!ok && ![404, 410].includes(status)) throw problem('MEET_' + status);
}
