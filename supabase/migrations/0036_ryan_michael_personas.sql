-- W3: add Ryan and Michael using the existing demo-profile pattern.

insert into profiles (
  user_id,
  name,
  role,
  watchlist,
  source_weights,
  severity_threshold
)
values
  (
    'ryan',
    'Ryan Kooser',
    'Sales Lead',
    array[
      'Carolina Panthers', 'Charlotte Hornets', 'Charlotte Knights',
      'Charlotte Checkers', 'Charlotte FC', 'Charlotte Motor Speedway',
      'Queens University of Charlotte', 'Davidson College', 'UNC Charlotte',
      'Charlotte venues'
    ],
    '{"client":1.0,"deals":1.0,"property":0.95,"athlete":0.75,"news":0.75,"safety":0.7,"competitor":0.65,"capital":0.5,"investment":0.5,"regulatory":0.4,"internal":0.7}'::jsonb,
    'medium'
  ),
  (
    'michael',
    'Michael Robichaud',
    'Sales, Golf and Premium Events',
    array[
      'PGA TOUR', 'LPGA', 'LIV Golf', 'Masters Tournament',
      'U.S. Open', 'The Open Championship', 'PGA Championship',
      'golf hospitality', 'premium events', 'tournament title sponsorship'
    ],
    '{"client":0.95,"deals":1.0,"property":1.0,"athlete":0.75,"news":0.7,"safety":0.7,"competitor":0.6,"capital":0.45,"investment":0.45,"regulatory":0.4,"internal":0.65}'::jsonb,
    'medium'
  )
on conflict (user_id) do update
set
  name = excluded.name,
  role = excluded.role,
  watchlist = excluded.watchlist,
  source_weights = excluded.source_weights,
  severity_threshold = excluded.severity_threshold;
