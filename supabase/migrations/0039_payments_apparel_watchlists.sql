-- 0039_payments_apparel_watchlists.sql -- AR-11 payments and apparel competitor gating.
--
-- The exclusion rule mirrors the no-AB-InBev rule in 0035: payments excludes
-- Visa and Visa-owned products, while apparel excludes Adidas and Adidas-owned
-- brands. Small-tier entries are seeds pending verification.

update ambush_categories
set context_terms = array[
  'soccer',
  'football',
  'futbol',
  'World Cup',
  'FIFA',
  'match',
  'official payment',
  'stadium'
]::text[]
where id = 'payments';

update ambush_categories
set context_terms = array[
  'soccer',
  'football',
  'futbol',
  'World Cup',
  'FIFA',
  'match',
  'kit',
  'jersey',
  'boots'
]::text[]
where id = 'apparel';

insert into ambush_watchlist (
  category_id, brand, stratum, weight, aliases, notes
)
values
  ('payments', 'Mastercard', 'super', 8, '{}'::text[], ''),
  ('payments', 'PayPal', 'super', 8, '{}'::text[], ''),
  ('payments', 'American Express', 'super', 8, '{}'::text[], ''),
  ('payments', 'SoFi', 'strong', 5, array['SoFi Stadium']::text[], ''),
  ('payments', 'Cash App', 'strong', 5, '{}'::text[], ''),
  ('payments', 'Chime', 'strong', 5, '{}'::text[], ''),
  ('payments', 'Klarna', 'strong', 5, '{}'::text[], ''),
  ('payments', 'Affirm', 'strong', 5, '{}'::text[], ''),
  ('payments', 'Venmo', 'strong', 5, '{}'::text[], 'PayPal-owned sub-brand, tracked separately like Miller Lite under Molson Coors'),
  ('payments', 'Zelle', 'strong', 5, '{}'::text[], ''),
  ('payments', 'Revolut', 'mid', 2, '{}'::text[], ''),
  ('payments', 'Stripe', 'mid', 2, '{}'::text[], ''),
  ('payments', 'Block', 'mid', 2, array['Square']::text[], ''),
  ('payments', 'Discover', 'mid', 2, '{}'::text[], ''),
  ('payments', 'Capital One', 'mid', 2, '{}'::text[], 'card issuer with heavy US sports spend'),
  ('payments', 'Wise', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('payments', 'Robinhood', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('payments', 'Coinbase', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('payments', 'Crypto.com', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('payments', 'Western Union', 'small', 1, '{}'::text[], 'seed, unverified')
on conflict do nothing;

insert into ambush_watchlist (
  category_id, brand, stratum, weight, aliases, notes
)
values
  ('apparel', 'Nike', 'super', 8, array['Jordan Brand']::text[], ''),
  ('apparel', 'Puma', 'super', 8, '{}'::text[], ''),
  ('apparel', 'New Balance', 'strong', 5, '{}'::text[], ''),
  ('apparel', 'Under Armour', 'strong', 5, '{}'::text[], ''),
  ('apparel', 'Umbro', 'strong', 5, '{}'::text[], ''),
  ('apparel', 'Kappa', 'strong', 5, '{}'::text[], ''),
  ('apparel', 'Hummel', 'strong', 5, '{}'::text[], ''),
  ('apparel', 'Joma', 'mid', 2, '{}'::text[], ''),
  ('apparel', 'Castore', 'mid', 2, '{}'::text[], ''),
  ('apparel', 'Macron', 'mid', 2, '{}'::text[], ''),
  ('apparel', 'Charly', 'mid', 2, '{}'::text[], 'Mexican brand, over-indexes in US Hispanic host markets'),
  ('apparel', 'Pirma', 'mid', 2, '{}'::text[], 'Mexican brand, over-indexes in US Hispanic host markets'),
  ('apparel', 'Reebok', 'mid', 2, '{}'::text[], ''),
  ('apparel', 'Erreà', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('apparel', 'Mizuno', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('apparel', 'Diadora', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('apparel', 'Lotto', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('apparel', 'Fanatics', 'small', 1, '{}'::text[], 'licensed apparel platform; seed, unverified')
on conflict do nothing;
