export const calendarDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const calendarMeetingId = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readCalendarMeetingTarget(params: URLSearchParams) {
  const id = params.get('meeting');
  const startAt = params.get('at');
  if (!id || !calendarMeetingId.test(id) || !startAt) return null;
  const date = new Date(startAt);
  return Number.isFinite(+date) && date.toISOString() === startAt ? { id: id.toLowerCase(), date } : null;
}

export function meetingCalendarPath(id: string, startAt: string) {
  return '/activities?' + new URLSearchParams({ meeting: id, at: new Date(startAt).toISOString() });
}

export const calendarGrid = (month: Date) => {
  const year = month.getFullYear(), index = month.getMonth();
  const leading = (new Date(year, index, 1).getDay() + 6) % 7;
  const days = new Date(year, index + 1, 0).getDate();
  return Array.from({ length: Math.ceil((leading + days) / 7) * 7 }, (_, i) => {
    const date = new Date(year, index, i - leading + 1);
    return { dateStr: calendarDay(date), day: date.getDate(), inMonth: date.getMonth() === index };
  });
};

export const calendarRange = (month: Date) => {
  const grid = calendarGrid(month);
  const [year, index, day] = grid[0].dateStr.split('-').map(Number);
  return { from: new Date(year, index - 1, day).toISOString(), to: new Date(year, index - 1, day + grid.length).toISOString() };
};
