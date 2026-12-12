BEGIN;
CREATE TABLE content_page (
    path text PRIMARY KEY,
    name text NOT NULL,
    version bigint NOT NULL DEFAULT 1,
    updated_at timestamptz
);
CREATE TABLE content_section (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    page text NOT NULL REFERENCES content_page(path),
    position integer NOT NULL,
    kind text NOT NULL CHECK (kind IN ('header','footer','filters','hero','intro','section','credits','custom')),
    title text NOT NULL,
    pattern text NOT NULL,
    fields jsonb NOT NULL CHECK (jsonb_typeof(fields)='array'),
    additions jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(additions)='array'),
    UNIQUE(page,position) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE content_revision (
    page text NOT NULL REFERENCES content_page(path),
    version bigint NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    sections jsonb NOT NULL,
    PRIMARY KEY(page,version)
);
GRANT SELECT ON content_page,content_section TO highworth_editor,highworth_web;
GRANT UPDATE(version,updated_at) ON content_page TO highworth_editor;
GRANT UPDATE(position,fields,additions), INSERT(page,position,kind,title,pattern,fields,additions), DELETE
    ON content_section TO highworth_editor;
GRANT INSERT ON content_revision TO highworth_editor;
GRANT USAGE ON SEQUENCE content_section_id_seq TO highworth_editor;
CREATE TEMP TABLE page_import(payload jsonb) ON COMMIT DROP;
