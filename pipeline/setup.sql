-- One-off setup, run by the database owner (pipeline/setup.mjs). Tasks never run this:
-- they only check that the tables exist. Two copies of the same tables:
--   buildweek         the live data the site reads
--   buildweek_shadow  the copy a pipeline that is not live writes to
CREATE SCHEMA IF NOT EXISTS buildweek;
CREATE SCHEMA IF NOT EXISTS buildweek_shadow;

DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['buildweek', 'buildweek_shadow'] LOOP
    -- One row per data file: the parts of it that are not a list of items, and when it was refreshed.
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I.files (
      file text PRIMARY KEY,
      doc jsonb NOT NULL,
      refreshed_at timestamptz NOT NULL DEFAULT now())', s);
    -- One row per item in a file: an event, a bounty, a job, a startup program.
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I.rows (
      file text NOT NULL,
      section text NOT NULL,
      key text NOT NULL,
      source text NOT NULL,
      position integer NOT NULL,
      data jsonb NOT NULL,
      PRIMARY KEY (file, section, key))', s);
  END LOOP;
END $$;

-- Nobody gets anything by default.
REVOKE ALL ON SCHEMA buildweek, buildweek_shadow FROM PUBLIC;

-- bw_shadow: reads live, writes only the shadow copy.
GRANT USAGE ON SCHEMA buildweek, buildweek_shadow TO bw_shadow;
GRANT SELECT ON ALL TABLES IN SCHEMA buildweek TO bw_shadow;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA buildweek_shadow TO bw_shadow;

-- bw_reader: the website's login. Reads live, writes nothing.
GRANT USAGE ON SCHEMA buildweek TO bw_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA buildweek TO bw_reader;

-- bw_live: the live pipeline. Changes rows in the live copy; owns nothing, so it cannot drop or alter.
-- It reads the shadow copy for the daily compare.
GRANT USAGE ON SCHEMA buildweek, buildweek_shadow TO bw_live;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA buildweek TO bw_live;
GRANT SELECT ON ALL TABLES IN SCHEMA buildweek_shadow TO bw_live;
