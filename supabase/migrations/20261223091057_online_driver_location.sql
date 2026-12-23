begin;

-- Only the latest online position is kept. Generation IDs prevent an old tab
-- from publishing again or taking a newer session offline.
create table public.online_driver_locations (
  driver_id uuid primary key references public.drivers(id) on delete cascade,
  session_id uuid not null,
  latitude double precision not null check(latitude between -90 and 90),
  longitude double precision not null check(longitude between -180 and 180),
  accuracy double precision not null check(accuracy between 0 and 10000),
  captured_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp()
);
alter table public.online_driver_locations enable row level security;
revoke all on public.online_driver_locations from public,anon,authenticated;
grant select(driver_id,latitude,longitude,accuracy,captured_at,received_at) on public.online_driver_locations to authenticated;
grant all on public.online_driver_locations to service_role;

create function private.can_read_online_location(target_driver uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.active_user() and exists(
    select 1 from public.drivers d join public.profiles p on p.id=d.id
    where d.id=target_driver and d.online and d.approval='approved' and p.active and p.role='driver'
      and (private.is_admin() or auth.uid()=d.id or exists(
        select 1 from public.manager_branches mb where mb.manager_id=auth.uid() and mb.branch_id=any(d.branch_ids)
      ))
  )
$$;
create policy online_driver_location_read on public.online_driver_locations for select to authenticated
using(received_at > now()-interval '5 minutes' and captured_at > now()-interval '5 minutes'
  and private.can_read_online_location(driver_id));

create function private.start_online_tracking(lat double precision,lon double precision,accuracy_metres double precision,captured timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare next_session uuid:=gen_random_uuid();
begin
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  if lat is null or lon is null or accuracy_metres is null or captured is null
    or not(lat between -90 and 90 and lon between -180 and 180 and accuracy_metres between 0 and 10000)
    or captured > clock_timestamp()+interval '30 seconds' or captured < clock_timestamp()-interval '2 minutes' then
    raise exception 'Enable location and wait for a recent GPS position before going online.';
  end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  update public.drivers set online=true where id=auth.uid();
  insert into public.online_driver_locations(driver_id,session_id,latitude,longitude,accuracy,captured_at)
    values(auth.uid(),next_session,lat,lon,accuracy_metres,captured)
  on conflict(driver_id) do update set session_id=excluded.session_id,latitude=excluded.latitude,
    longitude=excluded.longitude,accuracy=excluded.accuracy,captured_at=excluded.captured_at,received_at=clock_timestamp();
  return next_session;
end;
$$;

create function private.report_online_location(tracking_session uuid,lat double precision,lon double precision,accuracy_metres double precision,captured timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  if lat is null or lon is null or accuracy_metres is null or captured is null
    or not(lat between -90 and 90 and lon between -180 and 180 and accuracy_metres between 0 and 10000)
    or captured > clock_timestamp()+interval '30 seconds' or captured < clock_timestamp()-interval '2 minutes' then
    raise exception 'A recent, valid GPS position is required.';
  end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  update public.online_driver_locations set latitude=lat,longitude=lon,accuracy=accuracy_metres,
    captured_at=captured,received_at=clock_timestamp()
  where driver_id=auth.uid() and session_id=tracking_session and captured>captured_at
    and received_at<=clock_timestamp()-interval '5 seconds'
    and exists(select 1 from public.drivers where id=auth.uid() and online);
  get diagnostics changed=row_count;
  return changed=1;
end;
$$;

create function private.stop_online_tracking(tracking_session uuid) returns void
language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  delete from public.online_driver_locations where driver_id=auth.uid() and session_id=tracking_session;
  get diagnostics changed=row_count;
  if changed=1 then update public.drivers set online=false where id=auth.uid(); end if;
end;
$$;

create or replace function private.set_availability(is_online boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  if is_online and not exists(select 1 from public.online_driver_locations where driver_id=auth.uid()
    and captured_at>clock_timestamp()-interval '2 minutes' and received_at>clock_timestamp()-interval '2 minutes') then
    raise exception 'Enable location before going online.';
  end if;
  update public.drivers set online=is_online where id=auth.uid();
end;
$$;

create function private.remove_offline_driver_location() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if (tg_table_name='drivers' and ((to_jsonb(new)->>'online')::boolean=false or to_jsonb(new)->>'approval'<>'approved'))
    or (tg_table_name='profiles' and ((to_jsonb(new)->>'active')::boolean=false or to_jsonb(new)->>'role'<>'driver')) then
    delete from public.online_driver_locations where driver_id=new.id;
  end if;
  return new;
end;
$$;
create trigger clear_offline_location after update of online,approval on public.drivers
for each row execute function private.remove_offline_driver_location();
create trigger clear_disabled_online_location after update of active,role on public.profiles
for each row execute function private.remove_offline_driver_location();

create function public.start_online_tracking(lat double precision,lon double precision,accuracy_metres double precision,captured timestamptz)
returns uuid language sql security invoker set search_path='' as $$ select private.start_online_tracking(lat,lon,accuracy_metres,captured) $$;
create function public.report_online_location(tracking_session uuid,lat double precision,lon double precision,accuracy_metres double precision,captured timestamptz)
returns boolean language sql security invoker set search_path='' as $$ select private.report_online_location(tracking_session,lat,lon,accuracy_metres,captured) $$;
create function public.stop_online_tracking(tracking_session uuid) returns void language sql security invoker set search_path='' as $$ select private.stop_online_tracking(tracking_session) $$;
revoke all on function private.can_read_online_location(uuid),private.start_online_tracking(double precision,double precision,double precision,timestamptz),private.report_online_location(uuid,double precision,double precision,double precision,timestamptz),private.stop_online_tracking(uuid),private.remove_offline_driver_location() from public,anon,authenticated;
grant execute on function private.can_read_online_location(uuid),private.start_online_tracking(double precision,double precision,double precision,timestamptz),private.report_online_location(uuid,double precision,double precision,double precision,timestamptz),private.stop_online_tracking(uuid) to authenticated;
revoke all on function public.start_online_tracking(double precision,double precision,double precision,timestamptz),public.report_online_location(uuid,double precision,double precision,double precision,timestamptz),public.stop_online_tracking(uuid) from public,anon,authenticated;
grant execute on function public.start_online_tracking(double precision,double precision,double precision,timestamptz),public.report_online_location(uuid,double precision,double precision,double precision,timestamptz),public.stop_online_tracking(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
