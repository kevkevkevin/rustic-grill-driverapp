-- Fictional branch data only. Auth accounts are created with scripts/seed-users.ts.
insert into public.branches(id,name,district,address,latitude,longitude) values
 ('10000000-0000-4000-8000-000000000001','Madinah','Madinah','Madinah, Saudi Arabia',24.48851729676658,39.5838065382131),
 ('10000000-0000-4000-8000-000000000002','Makkah','Makkah','Makkah, Saudi Arabia',21.35951433484116,39.8759662541971)
on conflict(id) do nothing;
insert into public.commission_rules(branch_id,driver_basis_points)
select id,8000 from public.branches on conflict(branch_id) do nothing;
