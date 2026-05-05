-- 0006_seed_accounts.sql
-- Seed the accounts table with the anchor sponsors plus a starter set
-- of public sports/sponsorship brands the heuristic resolver can match
-- against. Idempotent: re-running is safe via ON CONFLICT (canonical_name).
--
-- All entries are public companies/brands; no PII.

insert into accounts (canonical_name, domain, industry, region, is_anchor) values
  -- Anchor sponsors (from CLAUDE.md)
  ('Wells Fargo',     'wellsfargo.com',     'Financial Services', 'US',     true),
  ('Prudential',      'prudential.com',     'Financial Services', 'US',     true),
  ('AAA',             'aaa.com',            'Insurance / Auto',   'US',     true),
  ('AWS',             'aws.amazon.com',     'Technology',         'Global', true),
  ('HSBC',            'hsbc.com',           'Financial Services', 'Global', true),
  ('UnitedHealth',    'unitedhealthgroup.com', 'Healthcare',      'US',     true),

  -- US leagues / properties
  ('NFL',             'nfl.com',            'League',             'US',     false),
  ('NBA',             'nba.com',            'League',             'US',     false),
  ('MLB',             'mlb.com',            'League',             'US',     false),
  ('NHL',             'nhl.com',            'League',             'US',     false),
  ('MLS',             'mlssoccer.com',      'League',             'US',     false),
  ('PGA TOUR',        'pgatour.com',        'League',             'Global', false),
  ('WNBA',            'wnba.com',           'League',             'US',     false),
  ('NASCAR',          'nascar.com',         'League',             'US',     false),
  ('NCAA',            'ncaa.com',           'College Athletics',  'US',     false),
  ('LIV Golf',        'livgolf.com',        'League',             'Global', false),
  ('Formula 1',       'formula1.com',       'League',             'Global', false),
  ('UFC',             'ufc.com',            'League',             'Global', false),

  -- Sports apparel / equipment
  ('Nike',            'nike.com',           'Apparel',            'Global', false),
  ('Adidas',          'adidas.com',         'Apparel',            'Global', false),
  ('Under Armour',    'underarmour.com',    'Apparel',            'US',     false),
  ('Puma',            'puma.com',           'Apparel',            'Global', false),

  -- Media / broadcast
  ('ESPN',            'espn.com',           'Media',              'US',     false),
  ('Fox Sports',      'foxsports.com',      'Media',              'US',     false),
  ('NBC Sports',      'nbcsports.com',      'Media',              'US',     false),
  ('CBS Sports',      'cbssports.com',      'Media',              'US',     false),
  ('Bleacher Report', 'bleacherreport.com', 'Media',              'US',     false),
  ('The Athletic',    'theathletic.com',    'Media',              'US',     false),
  ('Sportico',        'sportico.com',       'Media',              'US',     false),

  -- Sponsorship / sports tech players
  ('DraftKings',      'draftkings.com',     'Gaming / Tech',      'US',     false),
  ('FanDuel',         'fanduel.com',        'Gaming / Tech',      'US',     false),
  ('Genius Sports',   'geniussports.com',   'Sports Tech',        'Global', false),
  ('Sportradar',      'sportradar.com',     'Sports Tech',        'Global', false),
  ('Endeavor',        'endeavorco.com',     'Agency',             'Global', false),
  ('IMG',             'imgworld.com',       'Agency',             'Global', false),
  ('CAA',             'caa.com',            'Agency',             'US',     false)
on conflict (canonical_name) do nothing;
