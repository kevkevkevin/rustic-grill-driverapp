-- Preserve branch identities so existing assignments and history stay linked.
alter table public.branches add column if not exists latitude double precision check(latitude between -90 and 90);
alter table public.branches add column if not exists longitude double precision check(longitude between -180 and 180);

update public.branches set name='Madinah', district='Madinah', address='Madinah, Saudi Arabia',
  latitude=24.48851729676658, longitude=39.5838065382131
where id='10000000-0000-4000-8000-000000000001';

update public.branches set name='Makkah', district='Makkah', address='Makkah, Saudi Arabia',
  latitude=21.35951433484116, longitude=39.8759662541971
where id='10000000-0000-4000-8000-000000000002';
