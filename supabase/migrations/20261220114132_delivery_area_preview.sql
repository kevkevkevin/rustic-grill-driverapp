begin;

-- Offers expose only a fixed ~2 km grid cell center. Exact coordinates stay in
-- order_private_details under its existing manager / assigned-driver RLS.
alter table public.orders
  add column if not exists delivery_area_latitude double precision,
  add column if not exists delivery_area_longitude double precision;
alter table public.orders drop constraint if exists delivery_area_coordinates;
alter table public.orders add constraint delivery_area_coordinates check (
  (delivery_area_latitude is null and delivery_area_longitude is null) or
  (delivery_area_latitude is not null and delivery_area_longitude is not null
   and delivery_area_latitude between -90 and 90
   and delivery_area_longitude between -180 and 180)
);

create or replace function private.refresh_delivery_area() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.orders set
    delivery_area_latitude = case when new.latitude is null or new.longitude is null then null
      else least(89.99, greatest(-89.99, (floor(new.latitude::numeric * 50) + 0.5) / 50)) end,
    delivery_area_longitude = case when new.latitude is null or new.longitude is null then null
      else least(179.99, greatest(-179.99, (floor(new.longitude::numeric * 50) + 0.5) / 50)) end
  where id = new.order_id;
  return new;
end;
$$;
revoke all on function private.refresh_delivery_area() from public, anon, authenticated;

drop trigger if exists refresh_delivery_area on public.order_private_details;
create trigger refresh_delivery_area
after insert or update of latitude, longitude on public.order_private_details
for each row execute function private.refresh_delivery_area();

update public.orders o set
  delivery_area_latitude = case when d.latitude is null or d.longitude is null then null
    else least(89.99, greatest(-89.99, (floor(d.latitude::numeric * 50) + 0.5) / 50)) end,
  delivery_area_longitude = case when d.latitude is null or d.longitude is null then null
    else least(179.99, greatest(-179.99, (floor(d.longitude::numeric * 50) + 0.5) / 50)) end
from public.order_private_details d where d.order_id = o.id;

comment on column public.orders.delivery_area_latitude is 'Approximate 0.02-degree grid cell center; never the customer delivery pin.';
comment on column public.orders.delivery_area_longitude is 'Approximate 0.02-degree grid cell center; never the customer delivery pin.';

commit;
