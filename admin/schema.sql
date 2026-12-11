BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='highworth_editor') THEN
        CREATE ROLE highworth_editor LOGIN;
    END IF;
END $$;
GRANT CONNECT ON DATABASE discover_highworth TO highworth_editor;
GRANT USAGE ON SCHEMA public TO highworth_editor;
ALTER TABLE venue ADD COLUMN published boolean NOT NULL DEFAULT true;
ALTER TABLE venue_placement ADD COLUMN after_slot text;
ALTER TABLE venue_placement ADD CONSTRAINT placement_target FOREIGN KEY (page,after_slot)
  REFERENCES venue_placement(page,slot);
ALTER TABLE venue ADD COLUMN hours_edited boolean NOT NULL DEFAULT false;
-- Keep redundant legacy credits as historical evidence. Promote the three
-- original citations whose sources are absent from the structured reviews.
UPDATE venue_evidence e SET kind='editorial review',
    scope=regexp_replace(regexp_replace(e.scope, '^.*?: ', ''), ' checked [0-9]+ [A-Za-z]+ [0-9]{4}:.*$', '')
WHERE e.kind='published credit' AND NOT EXISTS (
    SELECT FROM venue_evidence r WHERE r.venue_id=e.venue_id
    AND r.kind IN ('editorial review','directory review','dog access')
    AND r.source_urls @> e.source_urls
);
CREATE TABLE listing_revision (
    revision bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venue_id text NOT NULL REFERENCES venue(id),
    saved_at timestamptz NOT NULL DEFAULT now(),
    previous_record jsonb
);
GRANT SELECT, INSERT, UPDATE ON venue,venue_placement,venue_evidence,opening_schedule TO highworth_editor;
GRANT DELETE ON venue_evidence,opening_schedule TO highworth_editor;
GRANT INSERT ON listing_revision TO highworth_editor;
GRANT USAGE ON SEQUENCE venue_evidence_id_seq,listing_revision_revision_seq TO highworth_editor;
COMMIT;
