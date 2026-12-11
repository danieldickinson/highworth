-- Run once, as the database owner, after creating the schema.
-- Supply a JSON object as a psql variable named schedules.
INSERT INTO opening_schedule
SELECT entry.key, r.name, r.weekly_open_days, r.summary, r.source_urls,
       r.checked_on, r.review_due, r.source_date_note, r.exceptions, r.exceptions_ranges
FROM jsonb_each(:'schedules'::jsonb) AS entry
CROSS JOIN LATERAL jsonb_to_record(entry.value) AS r(
    name text, weekly_open_days smallint[], summary text, source_urls text[],
    checked_on date, review_due date, source_date_note text, exceptions jsonb, exceptions_ranges jsonb
);
