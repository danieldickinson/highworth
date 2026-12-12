-- Run only via import_media.php in the same transaction as the photo import.
CREATE TABLE media_asset (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL CHECK (length(trim(title))>0),
    alt text NOT NULL CHECK (length(trim(alt))>0),
    caption text NOT NULL DEFAULT '',
    credit text NOT NULL CHECK (length(trim(credit))>0),
    source text NOT NULL DEFAULT '',
    external_url text UNIQUE,
    fingerprint text UNIQUE CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    width integer NOT NULL CHECK (width>0),
    height integer NOT NULL CHECK (height>0),
    archived boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((external_url IS NULL) <> (fingerprint IS NULL))
);
CREATE TABLE media_image (
    asset_id bigint PRIMARY KEY REFERENCES media_asset,
    thumb bytea NOT NULL, small bytea NOT NULL, large bytea NOT NULL
);
CREATE TABLE media_revision (
    asset_id bigint NOT NULL REFERENCES media_asset,
    version integer NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(),
    previous_record jsonb NOT NULL,
    PRIMARY KEY(asset_id,version)
);
CREATE TABLE section_photo (
    section_id bigint NOT NULL REFERENCES content_section ON DELETE CASCADE,
    slot integer NOT NULL CHECK (slot>=0),
    asset_id bigint NOT NULL REFERENCES media_asset,
    alt text NOT NULL DEFAULT '',
    caption text NOT NULL DEFAULT '',
    PRIMARY KEY (section_id,slot)
);
ALTER TABLE venue ADD COLUMN photo_id bigint REFERENCES media_asset;
CREATE VIEW media_usage AS
    SELECT sp.asset_id,s.page,s.title AS label, true AS visible
    FROM section_photo sp JOIN content_section s ON s.id=sp.section_id
    UNION ALL
    SELECT v.photo_id,NULL,v.name,v.published FROM venue v WHERE v.photo_id IS NOT NULL;
CREATE VIEW public_photo AS
    SELECT id,alt,caption,credit,source,external_url,fingerprint,width,height
    FROM media_asset a WHERE NOT archived AND EXISTS (
        SELECT 1 FROM media_usage u WHERE u.asset_id=a.id AND u.visible
    );
CREATE VIEW public_photo_image AS
    SELECT a.fingerprint,i.small,i.large FROM media_image i JOIN public_photo a ON i.asset_id=a.id;
CREATE INDEX section_photo_asset ON section_photo(asset_id);
CREATE INDEX venue_photo ON venue(photo_id);
GRANT SELECT ON public_photo,public_photo_image,section_photo TO highworth_web;
GRANT SELECT,INSERT,UPDATE ON media_asset TO highworth_editor;
GRANT SELECT,INSERT ON media_image TO highworth_editor;
GRANT SELECT,INSERT,DELETE ON section_photo TO highworth_editor;
GRANT SELECT ON media_usage,public_photo TO highworth_editor;
GRANT INSERT ON media_revision TO highworth_editor;
GRANT USAGE ON SEQUENCE media_asset_id_seq TO highworth_editor;
