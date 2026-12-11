CREATE TABLE opening_schedule (
    listing_id text PRIMARY KEY CHECK (listing_id ~ '^[a-z0-9-]+$'),
    name text NOT NULL,
    weekly_open_days smallint[] NOT NULL CHECK (weekly_open_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
    summary text NOT NULL,
    source_urls text[] NOT NULL CHECK (cardinality(source_urls) > 0),
    checked_on date NOT NULL,
    review_due date NOT NULL CHECK (review_due >= checked_on),
    source_date_note text NOT NULL,
    exceptions jsonb NOT NULL CHECK (jsonb_typeof(exceptions) = 'object'),
    exceptions_ranges jsonb NOT NULL CHECK (jsonb_typeof(exceptions_ranges) = 'array')
);
REVOKE ALL ON DATABASE discover_highworth FROM PUBLIC;
GRANT CONNECT ON DATABASE discover_highworth TO highworth_web;
GRANT USAGE ON SCHEMA public TO highworth_web;
GRANT SELECT ON opening_schedule TO highworth_web;
