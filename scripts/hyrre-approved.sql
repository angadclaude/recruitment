WITH st AS (
  SELECT application_id, id, block, result_id, closed_reason, entered_at FROM journey_steps
  WHERE block IN ('node-403-approve-booking', 'node-403-appointment-session')
), l AS (
  SELECT a.application_id id, concat_ws('|', a.application_id, a.date, to_char(a.time, 'HH24:MI'), translate(c.name, '|', ' '), translate(coalesce(c.phone, ''), '|', ' '),
    translate(coalesce(c.source, ''), '|', ' '),
    coalesce((SELECT lower(substring(n.note from '(?i)booked by +([a-z]+)')) FROM step_notes n WHERE n.application_id = a.application_id AND n.note ~* 'booked by +[a-z]' ORDER BY n.written_at DESC LIMIT 1), '')) line
  FROM appointments a JOIN candidates c ON c.id = a.application_id
  WHERE a.pipeline_id = 403 AND a.appointment = 'node-403-appointment-session' AND a.status = 'active' AND NOT c.archived
    AND a.date BETWEEN (now() AT TIME ZONE 'Europe/London')::date AND (now() AT TIME ZONE 'Europe/London')::date + 45
    AND (SELECT s.result_id FROM st s WHERE s.application_id = a.application_id AND s.block = 'node-403-approve-booking' AND coalesce(s.closed_reason, '') = '' ORDER BY s.entered_at DESC, s.id DESC LIMIT 1) = 'approved'
    AND NOT EXISTS (SELECT 1 FROM st e WHERE e.application_id = a.application_id AND e.block = 'node-403-appointment-session' AND e.result_id IN ('attended', 'no-show', 'rescheduled', 'cancelled')
      AND (e.entered_at AT TIME ZONE 'Europe/London')::date < a.date
      AND e.entered_at > (SELECT max(s.entered_at) FROM st s WHERE s.application_id = a.application_id AND s.block = 'node-403-approve-booking' AND s.result_id = 'approved'))
)
SELECT count(*) n, md5(string_agg(line, chr(10) ORDER BY id, line)) md5, string_agg(line, chr(10) ORDER BY id, line) lines FROM l
