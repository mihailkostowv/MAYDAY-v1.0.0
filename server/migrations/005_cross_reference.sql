ALTER TABLE events
  ADD COLUMN registration_key text GENERATED ALWAYS AS (
    NULLIF(regexp_replace(upper(registration), '[^A-Z0-9]', '', 'g'), '')
  ) STORED;

CREATE INDEX events_registration_key_idx ON events (registration_key) WHERE registration_key IS NOT NULL;
CREATE INDEX events_flight_number_idx ON events (flight_number) WHERE flight_number IS NOT NULL;
DROP INDEX IF EXISTS events_registration_idx;

CREATE TABLE aircraft_registry (
  icao24             text PRIMARY KEY CHECK (icao24 ~ '^[0-9a-f]{6}$'),
  registration       text,
  registration_key   text GENERATED ALWAYS AS (
    NULLIF(regexp_replace(upper(registration), '[^A-Z0-9]', '', 'g'), '')
  ) STORED,
  manufacturer       text,
  model              text,
  typecode           text,
  operator           text,
  operator_icao      text,
  operator_iata      text,
  operator_callsign  text,
  built              date,
  imported_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX aircraft_registry_key_idx ON aircraft_registry (registration_key) WHERE registration_key IS NOT NULL;

CREATE TABLE airlines (
  icao      char(3) PRIMARY KEY,
  iata      char(2),
  callsign  text,
  name      text
);

CREATE INDEX airlines_iata_idx ON airlines (iata) WHERE iata IS NOT NULL;

ALTER TABLE merge_log DROP CONSTRAINT merge_log_event_id_fkey;
ALTER TABLE merge_log ADD COLUMN merged_into bigint;

INSERT INTO sources (code, name, category, homepage, license, reliability) VALUES
  ('opensky', 'OpenSky Network aircraft database', 'community', 'https://opensky-network.org', 'OpenSky Network data terms', 2)
ON CONFLICT (code) DO NOTHING;

CREATE INDEX source_records_registration_key_idx
  ON source_records ((NULLIF(regexp_replace(upper(registration), '[^A-Z0-9]', '', 'g'), '')))
  WHERE registration IS NOT NULL;
