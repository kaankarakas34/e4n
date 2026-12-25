// Public dates only: meeting links, members and attendance never leave this endpoint.
// Online meetings come from groups.meeting_dates; face-to-face gatherings are 'social' group events.
export function installMeetingCalendar(app, { pool }) {
  app.get('/api/meeting-calendar', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        WITH items AS (
          SELECT g.name AS group_name, 'online' AS kind, 'Online toplantı' AS title,
            (d.day::date + g.meeting_time) AT TIME ZONE 'Europe/Istanbul' AS start_at, NULL::text AS location
          FROM groups g
          CROSS JOIN LATERAL jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(g.meeting_dates)='array' THEN g.meeting_dates ELSE '[]'::jsonb END) AS d(day)
          WHERE g.status='ACTIVE' AND g.meeting_time IS NOT NULL AND d.day ~ '^\\d{4}-\\d{2}-\\d{2}$'
          UNION ALL
          SELECT g.name, 'in_person', e.title::text, e.start_at, NULLIF(btrim(e.location),'')
          FROM events e JOIN groups g ON g.id=e.group_id AND g.status='ACTIVE'
          WHERE e.type='social' AND e.status='PUBLISHED' AND e.is_online IS NOT TRUE
        )
        SELECT * FROM items
        WHERE start_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'
        ORDER BY start_at, group_name LIMIT 500`);
      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (error) {
      console.error('Meeting calendar read failed:', error.code || 'UNKNOWN');
      res.status(500).json({ error: 'Toplantı takvimi yüklenemedi.' });
    }
  });
}
