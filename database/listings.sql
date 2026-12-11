-- One-time additive migration. psql input stream supplies COPY and COMMIT.
-- The caller runs with ON_ERROR_STOP. An interrupted import rolls back.
BEGIN;
CREATE TABLE venue (
    id text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
    name text NOT NULL CHECK (length(trim(name)) > 0),
    address text, telephone text, email text, website text,
    contact jsonb NOT NULL CHECK (jsonb_typeof(contact) = 'array'),
    description jsonb NOT NULL CHECK (jsonb_typeof(description) = 'array'),
    dog jsonb CHECK (jsonb_typeof(dog) = 'object')
);
CREATE TABLE venue_placement (
    page text NOT NULL, slot text NOT NULL,
    venue_id text NOT NULL REFERENCES venue(id),
    layout text NOT NULL CHECK (layout IN ('venue','card')),
    filtered boolean NOT NULL, anchor text, pills jsonb NOT NULL,
    description jsonb, link jsonb, schema_name text, schema_description boolean NOT NULL,
    PRIMARY KEY (page, slot)
);
CREATE INDEX venue_placement_venue ON venue_placement(venue_id);
CREATE TABLE venue_evidence (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venue_id text NOT NULL REFERENCES venue(id),
    origin_page text NOT NULL, kind text NOT NULL, scope text NOT NULL,
    source_urls text[] NOT NULL, checked_on date, status text, source_date_note text
);
CREATE INDEX venue_evidence_venue ON venue_evidence(venue_id);
CREATE TEMP TABLE listing_import (payload jsonb NOT NULL) ON COMMIT DROP;
