import { groupError, isUuid } from './group-capacity.js';
import { cancelIntroAppointment, scheduleIntroAppointment } from './membership-intro-scheduling.js';
import { createIntroCalendar } from './membership-intro-calendar.js';
import { deliverIntroAppointmentEmail } from './membership-intro-email.js';

export function localIntroAppointmentPilot(env, pool) {
  const options = pool.options || {};
  if (env.NODE_ENV !== 'development' || env.E4N_LOCAL_INTRO_APPOINTMENTS !== 'fixture' ||
      options.host !== '127.0.0.1' || options.database !== 'e4n_intro_local_fixture' ||
      options.connectionString) return null;
  const hostIds = [env.E4N_INTRO_FIXTURE_HOST_A, env.E4N_INTRO_FIXTURE_HOST_B].map(id => id?.toLowerCase());
  if (!hostIds.every(isUuid) || new Set(hostIds).size !== 2) return null;
  return {
    hostCalendars: Object.fromEntries(hostIds.map((id, i) => [id, 'fixture-' + i + '@example.invalid'])),
    calendar: {
      async freeHosts({ hostCalendars }) { return Object.keys(hostCalendars); },
      async create({ appointmentId }) { return { eventId: 'local-fixture-' + appointmentId, meetUrl: null }; },
    },
  };
}

export async function bookLocalIntroAppointment(pilot, pool, req, cutover) {
  if (!pilot) throw groupError('INTRO_APPOINTMENT_PILOT_DISABLED', 'Yerel randevu denemesi açık değil.', 404);
  const appointment = await scheduleIntroAppointment({ ...pilot, pool, cutover }, {
    actorId: req.user.id, requestId: req.params.requestId, start: req.body?.start, end: req.body?.end,
  });
  return { id: appointment.id, startsAt: appointment.startsAt, endsAt: appointment.endsAt, testOnly: true };
}

export function googleIntroAppointmentPilot(env, sendEmail, fetchImpl = globalThis.fetch) {
  if (env.E4N_INTRO_APPOINTMENTS !== 'google' || typeof sendEmail !== 'function') return null;
  try {
    const hosts = JSON.parse(env.E4N_INTRO_GOOGLE_HOST_CALENDARS || '{}');
    const entries = Object.entries(hosts ?? {});
    if (!entries.length || entries.length > 50 || entries.some(([id, calendar]) =>
      !isUuid(id) || typeof calendar !== 'string' || !calendar.trim() || calendar !== calendar.trim()
      || calendar === env.E4N_INTRO_GOOGLE_CALENDAR_ID)) return null;
    if (new Set(entries.map(([, calendar]) => calendar)).size !== entries.length
      || new Set(entries.map(([id]) => id.toLowerCase())).size !== entries.length) return null;
    const calendar = createIntroCalendar({
      calendarId: env.E4N_INTRO_GOOGLE_CALENDAR_ID, fetchImpl,
      oauth: {
        clientId: env.E4N_INTRO_GOOGLE_CLIENT_ID,
        clientSecret: env.E4N_INTRO_GOOGLE_CLIENT_SECRET,
        refreshToken: env.E4N_INTRO_GOOGLE_REFRESH_TOKEN,
      },
    });
    return { calendar, hostCalendars: Object.fromEntries(entries.map(([id, value]) => [id.toLowerCase(), value])), sendEmail };
  } catch {
    return null;
  }
}

export async function bookGoogleIntroAppointment(pilot, pool, req, cutover, groupId = null) {
  const actorId = req.user.id;
  const hostCalendar = pilot.hostCalendars[actorId];
  if (!hostCalendar) throw groupError('INTRO_CALENDAR_HOSTS_NOT_CONFIGURED', 'Bu hesabın tanışma takvimi tanımlı değil.', 409);
  const { id, startsAt, endsAt, state } = await scheduleIntroAppointment({
    ...pilot, hostCalendars: { [actorId]: hostCalendar }, pool, cutover,
  }, {
    actorId, requestId: req.params.requestId, groupId, start: req.body?.start, end: req.body?.end,
  });
  const emailDelivery = await deliverIntroAppointmentEmail(pool, id, pilot.sendEmail);
  return { id, startsAt, endsAt, state, emailDelivery };
}

export async function cancelGoogleIntroAppointment(pilot, pool, req, cutover, groupId = null) {
  const { appointmentId } = req.body ?? {};
  await cancelIntroAppointment({ ...pilot, pool, cutover }, {
    actorId: req.user.id, requestId: req.params.requestId, appointmentId, groupId,
  });
  const emailDelivery = await deliverIntroAppointmentEmail(pool, appointmentId, pilot.sendEmail, true);
  return { id: appointmentId, cancelled: true, emailDelivery };
}
