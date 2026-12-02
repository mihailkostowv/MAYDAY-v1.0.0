CREATE INDEX events_list_idx          ON events (occurred_on DESC, id DESC);
CREATE INDEX events_kind_idx          ON events (kind);
CREATE INDEX events_outcome_idx       ON events (outcome);
CREATE INDEX events_geom_idx          ON events USING gist (geom);
CREATE INDEX events_search_idx        ON events USING gin (search_document);
CREATE INDEX events_title_trgm_idx    ON events USING gin (title gin_trgm_ops);
CREATE INDEX events_registration_idx  ON events (registration) WHERE registration IS NOT NULL;
CREATE INDEX events_updated_idx       ON events (updated_at DESC);

CREATE INDEX source_records_event_idx         ON source_records (event_id);
CREATE INDEX source_records_date_idx          ON source_records (occurred_on);
CREATE INDEX source_records_registration_idx  ON source_records (registration) WHERE registration IS NOT NULL;
CREATE INDEX source_records_geom_idx          ON source_records USING gist (geom);

CREATE INDEX dedupe_reviews_open_idx ON dedupe_reviews (created_at) WHERE status = 'open';
CREATE INDEX merge_log_event_idx     ON merge_log (event_id);
