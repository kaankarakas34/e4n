import { createHash } from 'node:crypto';

const timeZone = 'Europe/Istanbul';
const api = 'https://www.googleapis.com/calendar/v3';
const oauthTokenEndpoint = 'https://oauth2.googleapis.com/token';
export const validIntroMeetUrl = value => typeof value === 'string' && /^https:\/\/meet\.google\.com\/[a-z-]+$/i.test(value);

function calendarError(code, status = 503) {
  return Object.assign(new Error('E4N Calendar operation could not be confirmed.'), { code, status });
}

function period(start, end) {
  if (![start, end].every((x) => typeof x === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(x))) {
    throw calendarError('INTRO_CALENDAR_INVALID_PERIOD', 400);
  }
  const from = new Date(start);
  const to = new Date(end);
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || from >= to) {
    throw calendarError('INTRO_CALENDAR_INVALID_PERIOD', 400);
  }
  return [from.toISOString(), to.toISOString()];
}

export function introCalendarEventId(appointmentId) {
  if (typeof appointmentId !== 'string' || !appointmentId.trim()) {
    throw calendarError('INTRO_CALENDAR_INVALID_ID', 400);
  }
  // The hex alphabet is a subset of Google's allowed base32hex characters.
  return createHash('sha256').update('e4n-intro:' + appointmentId).digest('hex');
}

function googleAccessToken(oauth, fetchImpl) {
  const { clientId, clientSecret, refreshToken } = oauth ?? {};
  if (![clientId, clientSecret, refreshToken].every(value => typeof value === 'string' && value.length > 0)) return null;
  let cached;
  let refreshing;
  const refresh = async () => {
    const response = await fetchImpl(oauthTokenEndpoint, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw calendarError('INTRO_CALENDAR_AUTH');
    const { access_token: token, expires_in: expiresIn } = await response.json();
    if (typeof token !== 'string' || !token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw calendarError('INTRO_CALENDAR_AUTH');
    }
    cached = { token, expiresAt: Date.now() + expiresIn * 1000 };
    return token;
  };
  return () => {
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    refreshing ??= refresh().finally(() => { refreshing = null; });
    return refreshing;
  };
}

export function createIntroCalendar({ calendarId, getAccessToken, oauth, fetchImpl = globalThis.fetch }) {
  const readAccessToken = getAccessToken ?? googleAccessToken(oauth, fetchImpl);
  if (typeof calendarId !== 'string' || !calendarId.endsWith('@group.calendar.google.com') ||
      typeof readAccessToken !== 'function') {
    throw calendarError('INTRO_CALENDAR_NOT_CONFIGURED');
  }
  const events = '/calendars/' + encodeURIComponent(calendarId) + '/events';
  async function request(method, path, body) {
    let token;
    try { token = await readAccessToken(); } catch { throw calendarError('INTRO_CALENDAR_AUTH'); }
    if (!token) throw calendarError('INTRO_CALENDAR_AUTH');
    try {
      const response = await fetchImpl(api + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) return { status: response.status, value: null };
      return { status: response.status, value: response.status === 204 ? null : await response.json() };
    } catch { throw calendarError('INTRO_CALENDAR_UNREACHABLE'); }
  }
  function requireEvent(result, id, expectedPeriod) {
    const event = result.value;
    if (result.status >= 300 || event?.id !== id || event.status === 'cancelled' ||
        event.extendedProperties?.private?.e4nKind !== 'membership-intro') {
      throw calendarError('INTRO_CALENDAR_EVENT_UNCONFIRMED');
    }
    if (expectedPeriod && (+new Date(event.start?.dateTime) !== +new Date(expectedPeriod[0]) ||
        +new Date(event.end?.dateTime) !== +new Date(expectedPeriod[1]))) {
      throw calendarError('INTRO_CALENDAR_EVENT_CONFLICT', 409);
    }
    const conferenceState = event.conferenceData?.createRequest?.status?.statusCode ?? null;
    const meetUrl = event.hangoutLink ?? event.conferenceData?.entryPoints?.find((x) => x.entryPointType === 'video')?.uri;
    const ready = (conferenceState === null || conferenceState === 'success') && validIntroMeetUrl(meetUrl);
    return { eventId: id, meetUrl: ready ? meetUrl : null, conferenceState };
  }

  return {
    async freeHosts({ hostCalendars, start, end }) {
      const [timeMin, timeMax] = period(start, end);
      const hosts = Object.entries(hostCalendars ?? {});
      if (hosts.length === 0 || hosts.length > 50 ||
          hosts.some(([, id]) => typeof id !== 'string' || !id.trim() || id === calendarId) ||
          new Set(hosts.map(([, id]) => id)).size !== hosts.length) {
        throw calendarError('INTRO_CALENDAR_HOSTS_NOT_CONFIGURED');
      }
      const result = await request('POST', '/freeBusy', {
        timeMin, timeMax, timeZone, items: hosts.map(([, id]) => ({ id })),
      });
      if (result.status !== 200 || !result.value?.calendars) throw calendarError('INTRO_CALENDAR_AVAILABILITY_UNCONFIRMED');
      return hosts.filter(([, id]) => {
        const info = Object.hasOwn(result.value.calendars, id) ? result.value.calendars[id] : null;
        return Array.isArray(info?.busy) && !info.errors?.length && info.busy.length === 0;
      }).map(([hostId]) => hostId);
    },
    async read(appointmentId, slot) {
      const id = introCalendarEventId(appointmentId);
      const expectedPeriod = slot ? period(slot.start, slot.end) : undefined;
      return requireEvent(await request('GET', events + '/' + id), id, expectedPeriod);
    },
    async create({ appointmentId, start, end }) {
      const id = introCalendarEventId(appointmentId);
      const [from, to] = period(start, end);
      const result = await request('POST', events + '?conferenceDataVersion=1&sendUpdates=none', {
        id, summary: 'E4N Tanışma Görüşmesi', visibility: 'private',
        start: { dateTime: from, timeZone }, end: { dateTime: to, timeZone },
        conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
        extendedProperties: { private: { e4nKind: 'membership-intro' } },
      });
      // A previous attempt may have succeeded even if its response never arrived.
      if (result.status === 409) {
        const existing = await request('GET', events + '/' + id);
        return requireEvent(existing, id, [from, to]);
      }
      return requireEvent(result, id);
    },
    async cancel({ appointmentId, start, end }) {
      const id = introCalendarEventId(appointmentId);
      const path = events + '/' + id;
      const existing = await request('GET', path);
      if (existing.status === 410 || (existing.value?.id === id && existing.value?.status === 'cancelled')) return;
      if (existing.status === 404) {
        const readable = await request('GET', events + '?maxResults=1&fields=kind');
        if (readable.status === 200) return;
        throw calendarError('INTRO_CALENDAR_CANCEL_UNCONFIRMED');
      }
      requireEvent(existing, id, period(start, end));
      const result = await request('DELETE', path + '?sendUpdates=none');
      if (![204, 410].includes(result.status)) throw calendarError('INTRO_CALENDAR_CANCEL_UNCONFIRMED');
    },
  };
}
