begin;
-- Sandbox payments are real workflow tests, never real charges or driver credits.
alter table public.orders add column test_order boolean not null default false;
create table private.online_checkouts (
 id uuid primary key default gen_random_uuid(),customer_id uuid not null references public.customer_profiles(id),
 checkout_key uuid not null,city text not null check(city in ('makkah','madinah')),
 food_total integer not null check(food_total between 0 and 10000000),
 delivery_fee integer not null check(delivery_fee between 0 and 100000),
 items jsonb not null,snapshot jsonb not null,request_payload jsonb not null,
 status text not null default 'pending' check(status in ('pending','paid','failed','refunded')),
 payment_id uuid unique,order_id uuid unique references public.orders(id),
 created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '30 minutes',verified_at timestamptz,
 unique(customer_id,checkout_key)
);
create index online_checkouts_customer on private.online_checkouts(customer_id,created_at desc);
alter table private.online_checkouts enable row level security;
revoke all on private.online_checkouts from public,anon,authenticated;
grant all on private.online_checkouts to service_role;
grant usage on schema private to service_role;

-- Only the application server may submit the canonical cart computed from shop_catalog.
create function private.prepare_test_checkout(target_customer uuid,input jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare customer public.customer_profiles;destination public.customer_addresses;shop public.shop_settings;
 prior private.online_checkouts;target uuid;food integer;fee integer;cart jsonb;
begin
 select * into customer from public.customer_profiles where id=target_customer for update;
 if customer.id is null then raise exception 'Complete your customer profile first.';end if;
 select * into prior from private.online_checkouts c where c.customer_id=target_customer and c.checkout_key=(input->>'checkout_key')::uuid;
 if prior.id is not null then
  if prior.request_payload is distinct from input then raise exception 'The cart changed. Start a new checkout.';end if;
  return prior.id;
 end if;
 if (select count(*) from private.online_checkouts c where c.customer_id=target_customer and c.created_at>now()-interval '1 hour')>=15 then
  raise exception 'Too many payment attempts. Please contact your branch.';end if;
 select * into destination from public.customer_addresses where id=(input->>'address_id')::uuid and customer_id=target_customer;
 if destination.id is null or destination.city is distinct from input->>'city' then raise exception 'Choose a saved address in this city.';end if;
 select * into shop from public.shop_settings where city=destination.city for share;
 if not coalesce(shop.accepting_orders,false) or shop.delivery_fee is null then raise exception 'Online ordering is not open for this city yet.';end if;
 food:=(input->>'food_total')::integer;fee:=(input->>'delivery_fee')::integer;cart:=input->'items';
 if food is null or fee is distinct from shop.delivery_fee or food not between 0 and 10000000 or food+fee<100 or
  jsonb_typeof(cart) is distinct from 'array' or jsonb_array_length(cart) not between 1 and 40 or length(coalesce(input->>'notes',''))>1000 then
  raise exception 'Review your cart and delivery fee.';end if;
 if food is distinct from (select sum((value->>'quantity')::integer*(value->>'unit_price')::integer) from jsonb_array_elements(cart)) then
  raise exception 'Review your order total.';end if;
 insert into private.online_checkouts(customer_id,checkout_key,city,food_total,delivery_fee,items,snapshot,request_payload)
 values(target_customer,(input->>'checkout_key')::uuid,destination.city,food,fee,cart,
  jsonb_build_object('customer_name',customer.name,'phone',customer.phone,'district',destination.district,'address',destination.address,
   'notes',concat_ws(E'\n',nullif(destination.notes,''),nullif(input->>'notes','')),'latitude',destination.latitude,'longitude',destination.longitude),input)
 returning id into target;
 return target;
end $$;

create function private.customer_online_checkout(target_checkout uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare checkout private.online_checkouts;
begin
 select * into checkout from private.online_checkouts c where c.id=target_checkout and c.customer_id=auth.uid();
 if checkout.id is null then raise exception 'Checkout not found for your account.';end if;
 return jsonb_build_object('id',checkout.id,'city',checkout.city,'food_total',checkout.food_total,'delivery_fee',checkout.delivery_fee,
  'items',checkout.items,'status',checkout.status,'payment_id',checkout.payment_id,'order_id',checkout.order_id,
  'created_at',checkout.created_at,'expires_at',checkout.expires_at,'test',true);
end $$;

-- This RPC is service-role only. The server must verify the provider's amount,
-- currency, live=false, checkout metadata and payment status before calling it.
create function private.record_verified_test_payment(target_checkout uuid,provider_payment uuid,paid_amount integer,outcome text,provider_created_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare checkout private.online_checkouts;target uuid;branch uuid;line jsonb;idx integer:=0;
begin
 select * into checkout from private.online_checkouts c where c.id=target_checkout for update;
 if checkout.id is null or provider_payment is null then raise exception 'Checkout not found.';end if;
 if paid_amount is distinct from checkout.food_total+checkout.delivery_fee or provider_created_at is null or
  provider_created_at<checkout.created_at-interval '5 minutes' or provider_created_at>checkout.expires_at or provider_created_at>now()+interval '5 minutes' then
  raise exception 'This test payment does not match the checkout amount or time.';end if;
 if outcome not in ('pending','paid','failed','refunded') or outcome is null then raise exception 'Invalid verified payment status.';end if;
 if exists(select 1 from private.online_checkouts c where c.payment_id=provider_payment and c.id<>checkout.id) then raise exception 'Payment already used.';end if;
 if checkout.order_id is not null then
  if checkout.payment_id is distinct from provider_payment then raise exception 'This checkout has already been paid.';end if;
  if outcome='refunded' then update private.online_checkouts set status='refunded',verified_at=now() where id=checkout.id;end if;
  return checkout.order_id;
 end if;
 if outcome<>'paid' then
  update private.online_checkouts set status=outcome,payment_id=provider_payment,verified_at=now() where id=checkout.id;
  return null;
 end if;
 branch:=case checkout.city when 'madinah' then '10000000-0000-4000-8000-000000000001'::uuid else '10000000-0000-4000-8000-000000000002'::uuid end;
 insert into public.orders(branch_id,district,status,delivery_fee,payment,prep_minutes,offer_rate_basis_points,offer_earnings,customer_order,test_order)
 values(branch,checkout.snapshot->>'district','draft',checkout.delivery_fee,'prepaid',15,0,0,true,true) returning id into target;
 update public.orders set reference='TEST-'||reference where id=target;
 insert into private.customer_orders(order_id,customer_id,checkout_key) values(target,checkout.customer_id,checkout.id);
 insert into public.order_private_details(order_id,customer_name,phone,address,notes,latitude,longitude,food_total,external_reference)
 values(target,checkout.snapshot->>'customer_name',checkout.snapshot->>'phone',checkout.snapshot->>'address',checkout.snapshot->>'notes',
  (checkout.snapshot->>'latitude')::double precision,(checkout.snapshot->>'longitude')::double precision,checkout.food_total,'Moyasar TEST · '||provider_payment);
 for line in select * from jsonb_array_elements(checkout.items) loop
  insert into public.order_items(order_id,position,snapshot) values(target,idx,line);idx:=idx+1;
 end loop;
 update private.online_checkouts set status='paid',payment_id=provider_payment,order_id=target,verified_at=now() where id=checkout.id;
 perform private.enqueue_order_push(target,'new_customer_order',gen_random_uuid());
 return target;
end $$;

create function public.prepare_test_checkout(target_customer uuid,input jsonb) returns uuid language sql security invoker set search_path='' as $$select private.prepare_test_checkout(target_customer,input)$$;
create function public.customer_online_checkout(target_checkout uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.customer_online_checkout(target_checkout)$$;
create function public.record_verified_test_payment(target_checkout uuid,provider_payment uuid,paid_amount integer,outcome text,provider_created_at timestamptz) returns uuid language sql security invoker set search_path='' as $$select private.record_verified_test_payment(target_checkout,provider_payment,paid_amount,outcome,provider_created_at)$$;
revoke all on function private.prepare_test_checkout(uuid,jsonb),public.prepare_test_checkout(uuid,jsonb),private.record_verified_test_payment(uuid,uuid,integer,text,timestamptz),public.record_verified_test_payment(uuid,uuid,integer,text,timestamptz),private.customer_online_checkout(uuid),public.customer_online_checkout(uuid) from public,anon,authenticated;
grant execute on function private.prepare_test_checkout(uuid,jsonb),public.prepare_test_checkout(uuid,jsonb),private.record_verified_test_payment(uuid,uuid,integer,text,timestamptz),public.record_verified_test_payment(uuid,uuid,integer,text,timestamptz) to service_role;
grant execute on function private.customer_online_checkout(uuid),public.customer_online_checkout(uuid) to authenticated;

-- Preserve existing customer receipts, delivery gates and push privacy.
create or replace function private.customer_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in to continue.';end if;
 return jsonb_build_object('profile',(select to_jsonb(p)-'created_at' from public.customer_profiles p where id=auth.uid()),
 'addresses',coalesce((select jsonb_agg(to_jsonb(a)-'customer_id' order by label) from public.customer_addresses a where customer_id=auth.uid()),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(q.obj order by q.created_at desc) from (select o.created_at,jsonb_build_object(
 'id',o.id,'reference',o.reference,'city',case when o.branch_id='10000000-0000-4000-8000-000000000001' then 'madinah' else 'makkah' end,
 'status',o.status,'kitchen_status',o.kitchen_status,'created_at',o.created_at,'confirmed_at',o.customer_confirmed_at,'arrival_confirmed_at',o.arrival_confirmed_at,'picked_up_at',o.picked_up_at,'completed_at',o.completed_at,
 'payment',o.payment,'test_order',o.test_order,'restaurant_message',d.restaurant_message,'food_total',d.food_total,'delivery_fee',o.delivery_fee,'details',jsonb_build_object('address',d.address,'notes',d.notes,'latitude',d.latitude,'longitude',d.longitude),
 'items',coalesce((select jsonb_agg(i.snapshot order by i.position) from public.order_items i where i.order_id=o.id),'[]'::jsonb)) obj
 from public.orders o join public.order_private_details d on d.order_id=o.id join private.customer_orders c on c.order_id=o.id where c.customer_id=auth.uid() order by o.created_at desc limit 100) q),'[]'::jsonb));
end $$;

create or replace function private.transition_order(target_order uuid,next_status text,change_reason text default '',collected integer default null) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders; assigned uuid; manager boolean; credit uuid; food integer;
begin
  -- Serialize against acceptance, suspension and other transitions before taking order locks.
  select driver_id into assigned from public.orders where id=target_order;
  if assigned is not null then perform 1 from public.drivers where id=assigned for update; end if;
  select * into o from public.orders where id=target_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.driver_id is distinct from assigned then raise exception 'Assignment changed. Refresh and retry.'; end if;
  manager:=private.manages(o.branch_id);
  if not manager and not (private.approved_driver() and o.driver_id is not distinct from auth.uid()) then raise exception 'You cannot update this delivery.'; end if;
  if o.status=next_status then return; end if;
  if o.status in ('delivered','cancelled') then raise exception 'This order is already closed.'; end if;
  if not ((next_status='arrived' and o.status='assigned' and o.driver_id=auth.uid())
    or (next_status='out_for_delivery' and o.status='arrived' and o.arrival_confirmed_at is not null and o.picked_up_at is not null and o.kitchen_status='ready')
    or (next_status='delivered' and o.status='out_for_delivery')
    or (next_status='awaiting_driver' and o.status in ('assigned','arrived') and o.picked_up_at is null)
    or (next_status='cancelled' and manager and o.status in ('draft','awaiting_driver','assigned','arrived') and o.picked_up_at is null))
  then raise exception 'Invalid transition. The kitchen must be ready, and arrival and food collection must be confirmed before delivery.'; end if;
  if (manager or next_status in ('cancelled','awaiting_driver')) and length(trim(change_reason))=0 then raise exception 'Add a reason for this status change.'; end if;
  if length(change_reason)>500 then raise exception 'Reason is too long.'; end if;
  if o.customer_order and o.status='draft' and next_status='cancelled' then
    update public.order_private_details set restaurant_message=trim(change_reason) where order_id=o.id;
  end if;
  if next_status='delivered' then
    select food_total into food from public.order_private_details where order_id=o.id;
    if o.payment='cash' and collected is distinct from food+o.delivery_fee then raise exception 'Confirm the full cash amount collected.'; end if;
    update public.order_private_details set cash_collected=case when o.payment='cash' then collected else 0 end where order_id=o.id;
    if not o.test_order then
    insert into public.driver_earnings(order_id,driver_id,amount) values(o.id,o.driver_id,o.accepted_earnings)
      on conflict(order_id) do nothing returning id into credit;
    if credit is not null then insert into public.wallet_transactions(earning_id,driver_id,amount) values(credit,o.driver_id,o.accepted_earnings); end if;
    end if;
  end if;
  if next_status in ('delivered','cancelled','awaiting_driver') and o.driver_id is not null then
    update public.order_assignments set active=false,ended_at=now() where order_id=o.id and active;
    update public.drivers set busy=false where id=o.driver_id;
  end if;
  update public.orders set status=next_status,
    completed_at=case when next_status='delivered' then now() else completed_at end,
    driver_id=case when next_status='awaiting_driver' then null else driver_id end,
    accepted_earnings=case when next_status='awaiting_driver' then null else accepted_earnings end,
    arrival_confirmed_at=case when next_status='awaiting_driver' then null else arrival_confirmed_at end,
    picked_up_at=case when next_status='awaiting_driver' then null else picked_up_at end where id=o.id;
  perform private.audit(o.id,'Changed delivery to '||replace(next_status,'_',' '),change_reason);
end $$;

create or replace function private.claim_push_jobs(dispatch_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform private.check_push_dispatch(dispatch_token);
  delete from private.push_outbox where expires_at<=now();
  update private.push_outbox q set finished_at=now() where q.finished_at is null and
    (q.attempts>=3 or not private.push_recipient_allowed(q.order_id,q.user_id,q.kind) or not exists(select 1 from public.push_subscriptions s where s.id=q.subscription_id and s.user_id=q.user_id and case when left(q.kind,9)='customer_' then s.customer_enabled else s.staff_enabled end));
  with candidates as (
    select q.id from private.push_outbox q where q.finished_at is null and q.available_at<=now()
      and (q.locked_until is null or q.locked_until<now()) order by q.created_at for update skip locked limit 25
  ), claimed as (
    update private.push_outbox q set lease=gen_random_uuid(),locked_until=now()+interval '1 minute',attempts=q.attempts+1
    from candidates c where q.id=c.id returning q.*
  ) select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lease',q.lease,'kind',q.kind,'order_id',q.order_id,'expires_at',q.expires_at,
    'attempts',q.attempts,'test_order',coalesce((select o.test_order from public.orders o where o.id=q.order_id),false),'message',case when q.kind='customer_rejected' then (select d.restaurant_message from public.order_private_details d where d.order_id=q.order_id) else null end,'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_key)))),'[]'::jsonb)
  into result from claimed q join public.push_subscriptions s on s.id=q.subscription_id and s.user_id=q.user_id;
  return result;
end;
$$;

-- A verified webhook must dispatch alerts even when the customer's browser closes.
-- Keep the existing dispatcher token check and permit our server's service role.
create or replace function private.check_push_dispatch(dispatch_token text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not (private.active_user() or exists(select 1 from public.customer_profiles where id=auth.uid()) or
  coalesce(coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role'='service_role',false)) or
  length(coalesce(dispatch_token,''))<>64 or not exists(
   select 1 from private.push_settings where id and dispatch_hash=sha256(convert_to(dispatch_token,'UTF8'))
  ) then raise exception 'Push dispatcher authorization required.';end if;
end $$;
grant execute on function public.claim_push_jobs(text),private.claim_push_jobs(text),public.finish_push_job(text,uuid,uuid,integer),private.finish_push_job(text,uuid,uuid,integer) to service_role;
commit;
