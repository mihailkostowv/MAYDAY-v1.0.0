CREATE TABLE sources (
  id           smallserial PRIMARY KEY,
  code         text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  name         text NOT NULL,
  category     text NOT NULL CHECK (category IN ('official', 'curated', 'community', 'synthetic')),
  homepage     text,
  license      text,
  reliability  smallint NOT NULL CHECK (reliability BETWEEN 0 AND 5),
  created_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN sources.reliability IS
  'Field-resolution priority. Official investigation bodies rank highest; synthetic load-test data ranks lowest.';

INSERT INTO sources (code, name, category, homepage, license, reliability) VALUES
  ('ntsb',      'NTSB Aviation Accident Database',        'official',  'https://www.ntsb.gov/Pages/AviationQueryV2.aspx', 'Public domain (US Government work)', 5),
  ('aaib',      'UK Air Accidents Investigation Branch',  'official',  'https://www.gov.uk/aaib-reports',                  'Open Government Licence v3.0',      5),
  ('bea',       'BEA (France)',                           'official',  'https://bea.aero',                                 'Etalab Open Licence 2.0',           5),
  ('tsb',       'Transportation Safety Board of Canada',  'official',  'https://www.tsb.gc.ca',                            'Open Government Licence - Canada',  5),
  ('atsb',      'Australian Transport Safety Bureau',     'official',  'https://www.atsb.gov.au',                          'CC BY 4.0',                         5),
  ('asn',       'Aviation Safety Network',                'curated',   'https://aviation-safety.net',                      'Licensed export',                   4),
  ('wikidata',  'Wikidata',                               'community', 'https://www.wikidata.org',                         'CC0 1.0',                           3),
  ('synthetic', 'Synthetic load-test data',               'synthetic', NULL,                                               NULL,                                0);

CREATE TABLE airports (
  id            serial PRIMARY KEY,
  ident         text NOT NULL UNIQUE,
  icao          text,
  iata          text,
  name          text NOT NULL,
  municipality  text,
  country_code  char(2),
  kind          text,
  geom          geography(Point, 4326) NOT NULL
);

CREATE INDEX airports_icao_idx ON airports (icao) WHERE icao IS NOT NULL;
CREATE INDEX airports_iata_idx ON airports (iata) WHERE iata IS NOT NULL;
CREATE INDEX airports_geom_idx ON airports USING gist (geom);
