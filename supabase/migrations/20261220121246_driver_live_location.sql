begin;

-- One last-known position per active delivery, with a generation ID so that
-- stopped or replaced browser sessions cannot resume sending late updates.
create table public.driver_locations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  driver_id uuid not null references public.drivers(id),
  session_id uuid not null,
  latitude double precision, longitude double precision, accuracy double precision,
  captured_at timestamptz, received_at timestamptz not null default clock_timestamp(),
  constraint location_coordinates check (
    (latitude is null and longitude is null and accuracy is null and captured_at is null) or
    (latitude is not null and longitude is not null and accuracy is not null and captured_at is not null
     and latitude between -90 and 90 and longitude between -180 and 180 and accuracy between 0 and 10000)
  )
);
create index driver_locations_driver on public.driver_locations(driver_id);
alter table public.driver_locations enable row level security;
revoke all on public.driver_locations from public, anon, authenticated;
grant select(order_id,driver_id,latitude,longitude,accuracy,captured_at,received_at) on public.driver_locations to authenticated;
grant all on public.driver_locations to service_role;

create function private.can_read_driver_location(target_order uuid, target_driver uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.active_user() and exists (
    select 1 from public.orders o join public.drivers d on d.id=o.driver_id
    join public.profiles p on p.id=d.id
    where o.id=target_order and o.driver_id=target_driver
      and o.status in ('assigned','arrived','out_for_delivery') and d.approval='approved' and p.active and p.role='driver'
      and (private.manages(o.branch_id) or (auth.uid()=target_driver and private.approved_driver()))
  )
$$;
create policy active_delivery_location_read on public.driver_locations for select to authenticated
using (received_at > now() - interval '5 minutes' and private.can_read_driver_location(order_id,driver_id));

create function private.start_driver_tracking(target_order uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare o public.orders; next_session uuid := gen_random_uuid();
begin
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  select * into o from public.orders where id=target_order for update;
  if o.id is null or o.driver_id is distinct from auth.uid() or o.status not in ('assigned','arrived','out_for_delivery') then
    raise exception 'Location sharing requires your active assigned delivery.';
  end if;
  insert into public.driver_locations(order_id,driver_id,session_id)
    values(target_order,auth.uid(),next_session)
  on conflict(order_id) do update set driver_id=excluded.driver_id, session_id=excluded.session_id,
    latitude=null,longitude=null,accuracy=null,captured_at=null,received_at=clock_timestamp();
  return next_session;
end;
$$;

create function private.report_driver_location(target_order uuid, tracking_session uuid,
  lat double precision, lon double precision, accuracy_metres double precision, captured timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare o public.orders; changed integer;
begin
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  if lat is null or lon is null or accuracy_metres is null or captured is null
    or not (lat between -90 and 90 and lon between -180 and 180 and accuracy_metres between 0 and 10000)
    or captured > clock_timestamp() + interval '30 seconds' or captured < clock_timestamp() - interval '2 minutes' then
    raise exception 'A recent, valid GPS position is required.';
  end if;
  perform 1 from public.drivers where id=auth.uid() for update;
  select * into o from public.orders where id=target_order for update;
  if o.id is null or o.driver_id is distinct from auth.uid() or o.status not in ('assigned','arrived','out_for_delivery') then
    raise exception 'Location sharing requires your active assigned delivery.';
  end if;
  -- UPDATE only: a late GPS callback can never recreate a stopped session.
  update public.driver_locations set latitude=lat,longitude=lon,accuracy=accuracy_metres,
    captured_at=captured,received_at=clock_timestamp()
  where order_id=target_order and driver_id=auth.uid() and session_id=tracking_session
    and (captured_at is null or (captured > captured_at and received_at <= clock_timestamp() - interval '5 seconds'));
  get diagnostics changed = row_count;
  return changed=1;
end;
$$;

create function private.stop_driver_tracking(target_order uuid, tracking_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  delete from public.driver_locations where order_id=target_order and driver_id=auth.uid() and session_id=tracking_session;
end;
$$;

create function private.remove_closed_delivery_location() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.status not in ('assigned','arrived','out_for_delivery') or new.driver_id is distinct from old.driver_id then
    delete from public.driver_locations where order_id=new.id;
  end if;
  return new;
end;
$$;
create trigger remove_closed_delivery_location after update of status,driver_id on public.orders
for each row execute function private.remove_closed_delivery_location();

create function private.remove_inactive_driver_location() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if (tg_table_name='drivers' and to_jsonb(new)->>'approval'<>'approved')
    or (tg_table_name='profiles' and ((to_jsonb(new)->>'active')::boolean=false or to_jsonb(new)->>'role'<>'driver')) then
    delete from public.driver_locations where driver_id=new.id;
  end if;
  return new;
end;
$$;
create trigger remove_suspended_driver_location after update of approval on public.drivers
for each row execute function private.remove_inactive_driver_location();
create trigger remove_disabled_driver_location after update of active,role on public.profiles
for each row execute function private.remove_inactive_driver_location();

create function public.start_driver_tracking(target_order uuid) returns uuid language sql security invoker set search_path='' as $$ select private.start_driver_tracking(target_order) $$;
create function public.report_driver_location(target_order uuid, tracking_session uuid, lat double precision, lon double precision, accuracy_metres double precision, captured timestamptz)
returns boolean language sql security invoker set search_path='' as $$ select private.report_driver_location(target_order,tracking_session,lat,lon,accuracy_metres,captured) $$;
create function public.stop_driver_tracking(target_order uuid, tracking_session uuid) returns void language sql security invoker set search_path='' as $$ select private.stop_driver_tracking(target_order,tracking_session) $$;

revoke all on function private.can_read_driver_location(uuid,uuid),private.start_driver_tracking(uuid),private.report_driver_location(uuid,uuid,double precision,double precision,double precision,timestamptz),private.stop_driver_tracking(uuid,uuid),private.remove_closed_delivery_location(),private.remove_inactive_driver_location() from public,anon,authenticated;
grant execute on function private.can_read_driver_location(uuid,uuid),private.start_driver_tracking(uuid),private.report_driver_location(uuid,uuid,double precision,double precision,double precision,timestamptz),private.stop_driver_tracking(uuid,uuid) to authenticated;
revoke all on function public.start_driver_tracking(uuid),public.report_driver_location(uuid,uuid,double precision,double precision,double precision,timestamptz),public.stop_driver_tracking(uuid,uuid) from public,anon,authenticated;
grant execute on function public.start_driver_tracking(uuid),public.report_driver_location(uuid,uuid,double precision,double precision,double precision,timestamptz),public.stop_driver_tracking(uuid,uuid) to authenticated;

-- Exact driver GPS is intentionally excluded from Realtime publications.
-- Staff poll the protected endpoint only while viewing the delivery map.
commit;
