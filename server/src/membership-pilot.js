export const membershipPaymentsPaused = (env = process.env) => env.MEMBERSHIP_OFFER_CHECKOUT === 'paused';

export const membershipPilotEnabled = (env = process.env) =>
  env.MEMBERSHIP_OFFER_CHECKOUT === 'true' || membershipPaymentsPaused(env);

export const validPilotVisitDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function isOrientationVideoUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const link = new URL(value);
    return ['http:', 'https:'].includes(link.protocol) && !link.username && !link.password;
  } catch {
    return false;
  }
}

export function upcomingPilotVisitDates({ meeting_dates, meeting_time, local_now }) {
  if (!meeting_time || !Array.isArray(meeting_dates)) return [];
  return meeting_dates.filter(day => validPilotVisitDate(day) && (day + ' ' + meeting_time) > local_now);
}
