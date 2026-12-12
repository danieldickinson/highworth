BEGIN;
CREATE TABLE map_location (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    layer text NOT NULL CHECK (layer IN ('aed','bin','story')),
    number integer NOT NULL CHECK (number > 0),
    name text NOT NULL CHECK (length(trim(name)) > 0),
    note text NOT NULL DEFAULT '',
    kind text NOT NULL,
    x integer, y integer,
    latitude double precision, longitude double precision,
    anchor text,
    lines jsonb,
    source text NOT NULL,
    checked_on date NOT NULL,
    words text,
    words_source text,
    words_checked date,
    authority text CHECK (authority IN ('council','guardian')),
    verified boolean NOT NULL DEFAULT false,
    published boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 1,
    updated_at timestamptz,
    UNIQUE (layer,number),
    CHECK ((layer='aed' AND kind IN ('24h','restricted') AND x IS NOT NULL AND y IS NOT NULL
           AND x BETWEEN 0 AND 667 AND y BETWEEN 0 AND 938)
        OR (x IS NULL AND y IS NULL AND ((layer='bin' AND kind='bin')
            OR (layer='story' AND kind IN ('building','area','unlocated'))))),
    CHECK (CASE WHEN layer='aed' OR kind='unlocated' THEN latitude IS NULL AND longitude IS NULL
        ELSE latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 END),
    CHECK (lines IS NULL OR (kind='area' AND jsonb_typeof(lines)='array')),
    CHECK (anchor IS NULL OR (layer='story' AND anchor ~ '^[a-z0-9-]+$')),
    CHECK (words IS NULL OR kind NOT IN ('unlocated','area')),
    CHECK (layer<>'aed' OR NOT verified OR authority IS NOT NULL),
    CHECK (NOT verified OR (words IS NOT NULL AND words_source IS NOT NULL AND length(trim(words_source))>0 AND words_checked IS NOT NULL))
);
CREATE UNIQUE INDEX map_verified_address ON map_location(layer,words) WHERE published AND verified;
CREATE TABLE map_revision (
    location_id bigint NOT NULL REFERENCES map_location,
    version integer NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    previous_record jsonb NOT NULL,
    PRIMARY KEY (location_id,version)
);
-- The website cannot read archived locations, unpublished addresses or private evidence.
CREATE VIEW public_map_location AS
    SELECT layer,number,name,note,kind,x,y,latitude,longitude,anchor,lines,
           CASE WHEN verified THEN words END AS words
    FROM map_location WHERE published;
GRANT SELECT ON public_map_location TO highworth_web,highworth_editor;
GRANT SELECT,INSERT,UPDATE ON map_location TO highworth_editor;
GRANT USAGE ON SEQUENCE map_location_id_seq TO highworth_editor;
GRANT INSERT ON map_revision TO highworth_editor;
