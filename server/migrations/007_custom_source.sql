INSERT INTO sources (code, name, category, homepage, license, reliability) VALUES
  ('custom', 'Custom dataset', 'community', NULL, 'Provided by the user', 2)
ON CONFLICT (code) DO NOTHING;
