INSERT INTO venue
SELECT v.* FROM listing_import, jsonb_populate_recordset(NULL::venue,payload->'venues') v;
INSERT INTO venue_placement
SELECT p.* FROM listing_import, jsonb_populate_recordset(NULL::venue_placement,payload->'placements') p;
INSERT INTO venue_evidence (venue_id,origin_page,kind,scope,source_urls,checked_on,status,source_date_note)
SELECT e.venue_id,e.origin_page,e.kind,e.scope,e.source_urls,e.checked_on,e.status,e.source_date_note
FROM listing_import, jsonb_populate_recordset(NULL::venue_evidence,payload->'evidence') e;
-- Keep existing public schedule keys, including the shop-specific timetable.
ALTER TABLE opening_schedule ADD COLUMN venue_id text REFERENCES venue(id);
UPDATE opening_schedule s SET venue_id=p.venue_id FROM venue_placement p WHERE p.slot=s.listing_id;
ALTER TABLE opening_schedule ALTER COLUMN venue_id SET NOT NULL;
GRANT SELECT ON venue,venue_placement,venue_evidence TO highworth_web;
COMMIT;
