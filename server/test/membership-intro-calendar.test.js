import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIntroCalendar, introCalendarEventId } from '../src/membership-intro-calendar.js';

const destination = 'fixture@group.calendar.google.com';
const slot = { start: '2026-12-05T12:00:00+03:00', end: '2026-12-05T12:30:00+03:00' };
const appointment = { ...slot, appointmentId: 'local-fixture-1' };
const hosts = { hostA: 'a@example.test', hostB: 'b@example.test' };

function harness(respond) {
  const calls = [];
  const calendar = createIntroCalendar({
    calendarId: destination,
    getAccessToken: async () => 'fake-token',
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      assert.equal(parsed.origin, 'https://www.googleapis.com');
      assert.equal(options.headers.Authorization, 'Bearer fake-token');
      const call = { url: parsed, method: options.method, body: options.body && JSON.parse(options.body) };
      calls.push(call);
      const [status, body] = respond(call);
      return new Response(status === 204 ? null : JSON.stringify(body), { status });
    },
  });
  return { calls, calendar };
}

test('both hosts can be available at once; only their personal free/busy is queried', async () => {
  const { calendar, calls } = harness(() => [200, { calendars: {
    [hosts.hostA]: { busy: [] }, [hosts.hostB]: { busy: [] },
  } }]);
  assert.deepEqual(await calendar.freeHosts({ hostCalendars: hosts, ...slot }), ['hostA', 'hostB']);
  assert.equal(calls[0].url.pathname, '/calendar/v3/freeBusy');
  assert.deepEqual(calls[0].body.items, Object.values(hosts).map((id) => ({ id })));
  assert.equal(calls[0].body.timeMin, '2026-12-05T09:00:00.000Z');
});

test('an occupied or inaccessible host is not offered', async () => {
  const { calendar } = harness(() => [200, { calendars: {
    [hosts.hostA]: { busy: [{ start: slot.start, end: slot.end }] },
    [hosts.hostB]: { busy: [], errors: [{ reason: 'notFound' }] },
  } }]);
  assert.deepEqual(await calendar.freeHosts({ hostCalendars: hosts, ...slot }), []);
  await assert.rejects(calendar.freeHosts({ hostCalendars: { hostA: destination }, ...slot }), { code: 'INTRO_CALENDAR_HOSTS_NOT_CONFIGURED' });
});

test('event goes only to the E4N calendar with no attendees or invitation emails', async () => {
  const { calendar, calls } = harness(({ body }) => [200, {
    ...body, conferenceData: { createRequest: { status: { statusCode: 'pending' } } },
  }]);
  const result = await calendar.create(appointment);
  assert.equal(calls[0].url.pathname, '/calendar/v3/calendars/' + encodeURIComponent(destination) + '/events');
  assert.equal(calls[0].url.searchParams.get('sendUpdates'), 'none');
  assert.equal(calls[0].url.searchParams.get('conferenceDataVersion'), '1');
  assert.equal(calls[0].body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.equal(calls[0].body.visibility, 'private');
  assert.equal(calls[0].body.attendees, undefined);
  assert.deepEqual(result, { eventId: introCalendarEventId(appointment.appointmentId), meetUrl: null, conferenceState: 'pending' });
});

test('duplicate retry reuses the confirmed event, not an event for a different period', async () => {
  const id = introCalendarEventId(appointment.appointmentId);
  const { calendar, calls } = harness(({ method }) => method === 'POST' ? [409, {}] : [200, {
    id, start: { dateTime: slot.start }, end: { dateTime: slot.end },
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
    extendedProperties: { private: { e4nKind: 'membership-intro' } },
  }]);
  assert.equal((await calendar.create(appointment)).meetUrl, 'https://meet.google.com/abc-defg-hij');
  assert.deepEqual(calls.map(({ method }) => method), ['POST', 'GET']);
  await assert.rejects(calendar.create({ ...appointment, end: '2026-12-05T12:45:00+03:00' }), { code: 'INTRO_CALENDAR_EVENT_CONFLICT' });
});

test('provider error is not reported as a successful event', async () => {
  const { calendar, calls } = harness(() => [403, {}]);
  await assert.rejects(calendar.create(appointment), { code: 'INTRO_CALENDAR_EVENT_UNCONFIRMED' });
  await assert.rejects(calendar.create({ ...appointment, start: '2026-12-05T09:00:00' }), { code: 'INTRO_CALENDAR_INVALID_PERIOD' });
  assert.equal(calls.length, 1);
});

test('parallel requests refresh Google OAuth once and reuse the access token', async () => {
  let refreshes = 0;
  let reads = 0;
  const oauth = { clientId: 'fixture-client', clientSecret: 'fixture-secret', refreshToken: 'fixture-refresh' };
  const calendar = createIntroCalendar({
    calendarId: destination, oauth,
    fetchImpl: async (url, options) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        refreshes += 1;
        assert.equal(options.method, 'POST');
        assert.equal(options.body.get('grant_type'), 'refresh_token');
        assert.equal(options.body.get('refresh_token'), oauth.refreshToken);
        return Response.json({ access_token: 'fixture-access', expires_in: 3600 });
      }
      reads += 1;
      assert.equal(options.headers.Authorization, 'Bearer fixture-access');
      return Response.json({ calendars: { [hosts.hostA]: { busy: [] } } });
    },
  });
  const request = () => calendar.freeHosts({ hostCalendars: { hostA: hosts.hostA }, ...slot });
  assert.deepEqual(await Promise.all([request(), request()]), [['hostA'], ['hostA']]);
  assert.deepEqual(await request(), ['hostA']);
  assert.equal(refreshes, 1);
  assert.equal(reads, 3);
});

test('a failed OAuth refresh is reported without calling Calendar and can be retried', async () => {
  let authorize = false;
  let reads = 0;
  const calendar = createIntroCalendar({
    calendarId: destination,
    oauth: { clientId: 'fixture-client', clientSecret: 'fixture-secret', refreshToken: 'fixture-refresh' },
    fetchImpl: async (url) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return authorize ? Response.json({ access_token: 'fixture-access', expires_in: 3600 })
          : Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      reads += 1;
      return Response.json({ calendars: { [hosts.hostA]: { busy: [] } } });
    },
  });
  const request = () => calendar.freeHosts({ hostCalendars: { hostA: hosts.hostA }, ...slot });
  await assert.rejects(request(), { code: 'INTRO_CALENDAR_AUTH' });
  assert.equal(reads, 0);
  authorize = true;
  assert.deepEqual(await request(), ['hostA']);
  assert.equal(reads, 1);
});

test('conference read checks the same event and slot until a Meet link is ready', async () => {
  const eventId = introCalendarEventId(appointment.appointmentId);
  let statusCode = 'pending';
  const { calendar, calls } = harness(() => [200, {
    id: eventId, start: { dateTime: slot.start }, end: { dateTime: slot.end },
    extendedProperties: { private: { e4nKind: 'membership-intro' } },
    conferenceData: {
      createRequest: { status: { statusCode } },
      entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
    },
  }]);
  assert.equal((await calendar.read(appointment.appointmentId, slot)).meetUrl, null);
  statusCode = 'failure';
  assert.equal((await calendar.read(appointment.appointmentId, slot)).meetUrl, null);
  statusCode = 'success';
  assert.deepEqual(await calendar.read(appointment.appointmentId, slot), {
    eventId, meetUrl: 'https://meet.google.com/abc-defg-hij', conferenceState: 'success',
  });
  await assert.rejects(calendar.read(appointment.appointmentId, {
    ...slot, end: '2026-12-05T12:45:00+03:00',
  }), { code: 'INTRO_CALENDAR_EVENT_CONFLICT' });
  assert.ok(calls.every(call => call.method === 'GET' && call.url.pathname.endsWith('/events/' + eventId)));
});

test('cancellation verifies the exact event and distinguishes missing from inaccessible calendars', async () => {
  const id = introCalendarEventId(appointment.appointmentId);
  let calendarAccess = true;
  let deleted = false;
  const { calendar, calls } = harness(({ method, url }) => {
    if (method === 'DELETE') {
      assert.equal(url.searchParams.get('sendUpdates'), 'none');
      deleted = true;
      return [204, null];
    }
    if (url.pathname.endsWith('/events')) return calendarAccess ? [200, { kind: 'calendar#events' }] : [404, {}];
    if (deleted) return [404, {}];
    return [200, { id, start: { dateTime: slot.start }, end: { dateTime: slot.end },
      extendedProperties: { private: { e4nKind: 'membership-intro' } } }];
  });
  await assert.rejects(calendar.cancel({ ...appointment, end: '2026-12-05T12:45:00+03:00' }), {
    code: 'INTRO_CALENDAR_EVENT_CONFLICT',
  });
  await calendar.cancel(appointment);
  await calendar.cancel(appointment);
  calendarAccess = false;
  await assert.rejects(calendar.cancel(appointment), { code: 'INTRO_CALENDAR_CANCEL_UNCONFIRMED' });
  assert.equal(calls.filter(({ method }) => method === 'DELETE').length, 1);
});
