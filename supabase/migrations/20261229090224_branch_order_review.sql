begin;
-- A restaurant's message uses the same RLS-protected details as the receipt.
alter table public.order_private_details add column restaurant_message text check(length(restaurant_message) between 1 and 500);

create or replace function private.place_customer_order(input jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare customer public.customer_profiles;destination public.customer_addresses;shop public.shop_settings;item public.menu_items;extra public.menu_items;
 line jsonb;extra_id text;options jsonb;one_option jsonb;rows jsonb:='[]';qty integer;unit integer;total integer:=0;target uuid;branch uuid;rate integer;idx integer:=0;choice jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to place your order.';end if;
 select * into customer from public.customer_profiles where id=auth.uid() for update;
 if customer.id is null then raise exception 'Complete your customer profile first.';end if;
 if input->>'checkout_key' is null then raise exception 'Refresh checkout and try again.';end if;
 select order_id into target from private.customer_orders where customer_id=auth.uid() and checkout_key=(input->>'checkout_key')::uuid;
 if target is not null then return target;end if;
 if (select count(*) from public.orders o join private.customer_orders c on c.order_id=o.id where c.customer_id=auth.uid() and o.created_at>now()-interval '1 hour')>=15 then raise exception 'Too many orders. Please contact your branch.';end if;
 select * into destination from public.customer_addresses where id=(input->>'address_id')::uuid and customer_id=auth.uid();
 if destination.id is null or destination.city is distinct from input->>'city' then raise exception 'Choose a saved address in this city.';end if;
 select * into shop from public.shop_settings where city=destination.city for share;
 if shop.city is null or not shop.accepting_orders or shop.delivery_fee is null then raise exception 'Online ordering is not open for this city yet.';end if;
 if input->>'payment'<>'cash' then raise exception 'Cash on delivery is available for this launch.';end if;
 if jsonb_typeof(input->'lines') is distinct from 'array' or jsonb_array_length(input->'lines') not between 1 and 40 then raise exception 'Choose 1 to 40 cart items.';end if;
 for line in select * from jsonb_array_elements(input->'lines') loop
  select i.* into item from public.menu_items i join public.menu_categories c on c.id=i.category_id join public.menu_availability a on a.item_id=i.id
   where i.id=line->>'item_id' and not i.archived and c.enabled and a.city=destination.city and a.visible and a.available for share of i,c,a;
  if item.id is null then raise exception 'An item is unavailable in this city. Refresh your cart.';end if;
  qty:=(line->>'quantity')::integer;if qty is null or qty not between 1 and 20 then raise exception 'Choose a quantity from 1 to 20.';end if;
  unit:=item.price;options:='[]';
  if jsonb_typeof(item.config->'opts')='array' then
   select value into choice from jsonb_array_elements(item.config->'opts') where value->>'img'=line->>'side';
   if choice is null then raise exception 'Choose a valid option for this dish.';end if;
   options:=options||jsonb_build_array(jsonb_build_object('en',choice->>'en','ar',choice->>'ar','price',0));
  elsif item.config->>'side' is not null then
   if (item.config->>'side'='salad' and line->>'side' is distinct from 'salad') or not exists(select 1 from public.menu_settings where config->'sideNames' ? (line->>'side')) then raise exception 'Choose a valid included side.';end if;
   select config->'sideNames'->(line->>'side') into choice from public.menu_settings;
   options:=options||jsonb_build_array(jsonb_build_object('en',choice->>0,'ar',choice->>1,'price',0));
  end if;
  if jsonb_typeof(item.config->'choose')='array' and jsonb_typeof(item.config->'opts') is distinct from 'array' then
   select value into choice from jsonb_array_elements(item.config->'choose') where value->>0=line->>'choice';
   if choice is null then raise exception 'Choose an option for this dish.';end if;
   options:=options||jsonb_build_array(jsonb_build_object('en',choice->>0,'ar',choice->>1,'price',0));
  end if;
  if jsonb_typeof(coalesce(line->'extras','[]'))<>'array' or jsonb_array_length(coalesce(line->'extras','[]'))>10 then raise exception 'Choose up to 10 extras.';end if;
  if (select count(*)<>count(distinct value) from jsonb_array_elements_text(coalesce(line->'extras','[]'))) then raise exception 'Choose each extra once.';end if;
  for extra_id in select * from jsonb_array_elements_text(coalesce(line->'extras','[]')) loop
   select i.* into extra from public.menu_items i join public.menu_categories c on c.id=i.category_id join public.menu_availability a on a.item_id=i.id
    where i.id=extra_id and i.config->>'kind' in ('sauce','addon') and not i.archived and c.enabled and a.city=destination.city and a.visible and a.available for share of i,c,a;
   if extra.id is null then raise exception 'An extra is unavailable. Refresh your cart.';end if;
   unit:=unit+extra.price;options:=options||jsonb_build_array(jsonb_build_object('en',extra.config->>'en','ar',extra.config->>'ar','price',extra.price));
  end loop;
  total:=total+unit*qty;
  rows:=rows||jsonb_build_array(jsonb_build_object('item_id',item.id,'name',item.config->>'en','name_ar',item.config->>'ar','quantity',qty,'unit_price',unit,'options',options,'image',coalesce(item.config->>'image_url','/customer-menu/img/'||(item.config->>'img')||'.webp')));
 end loop;
 if total is distinct from (input->>'expected_total')::integer or shop.delivery_fee is distinct from (input->>'expected_delivery_fee')::integer then raise exception 'Prices changed. Review the updated cart and place your order again.';end if;
 if total>10000000 or length(coalesce(input->>'notes',''))>1000 then raise exception 'Check your order total and instructions.';end if;
 branch:=case destination.city when 'madinah' then '10000000-0000-4000-8000-000000000001'::uuid else '10000000-0000-4000-8000-000000000002'::uuid end;
 select driver_basis_points into rate from public.commission_rules where branch_id=branch;rate:=coalesce(rate,8000);
 insert into public.orders(branch_id,district,status,delivery_fee,payment,prep_minutes,offer_rate_basis_points,offer_earnings,customer_order)
 values(branch,destination.district,'draft',shop.delivery_fee,'cash',15,rate,round(shop.delivery_fee*rate/10000.0)::integer,true) returning id into target;
 insert into private.customer_orders(order_id,customer_id,checkout_key) values(target,auth.uid(),(input->>'checkout_key')::uuid);
 insert into public.order_private_details(order_id,customer_name,phone,address,notes,latitude,longitude,food_total,external_reference)
 values(target,customer.name,customer.phone,destination.address,concat_ws(E'\n',nullif(destination.notes,''),nullif(input->>'notes','')),destination.latitude,destination.longitude,total,'Website');
 for line in select * from jsonb_array_elements(rows) loop
  insert into public.order_items(order_id,position,snapshot) values(target,idx,line);idx:=idx+1;
 end loop;
 perform private.enqueue_order_push(target,'new_customer_order',gen_random_uuid());
 return target;
end $$;

create or replace function private.customer_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in to continue.';end if;
 return jsonb_build_object('profile',(select to_jsonb(p)-'created_at' from public.customer_profiles p where id=auth.uid()),
 'addresses',coalesce((select jsonb_agg(to_jsonb(a)-'customer_id' order by label) from public.customer_addresses a where customer_id=auth.uid()),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(q.obj order by q.created_at desc) from (select o.created_at,jsonb_build_object(
 'id',o.id,'reference',o.reference,'city',case when o.branch_id='10000000-0000-4000-8000-000000000001' then 'madinah' else 'makkah' end,
 'status',o.status,'kitchen_status',o.kitchen_status,'created_at',o.created_at,'confirmed_at',o.customer_confirmed_at,'arrival_confirmed_at',o.arrival_confirmed_at,'picked_up_at',o.picked_up_at,'completed_at',o.completed_at,
 'restaurant_message',d.restaurant_message,'food_total',d.food_total,'delivery_fee',o.delivery_fee,'details',jsonb_build_object('address',d.address,'notes',d.notes,'latitude',d.latitude,'longitude',d.longitude),
 'items',coalesce((select jsonb_agg(i.snapshot order by i.position) from public.order_items i where i.order_id=o.id),'[]'::jsonb)) obj
 from public.orders o join public.order_private_details d on d.order_id=o.id join private.customer_orders c on c.order_id=o.id where c.customer_id=auth.uid() order by o.created_at desc limit 100) q),'[]'::jsonb));
end $$;

create or replace function private.publish_order(target_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=target_order for update;
  if not found or not private.manages(o.branch_id) or o.status not in ('draft','awaiting_driver') then raise exception 'This order cannot be published.'; end if;
  if o.customer_order and o.customer_confirmed_at is null then raise exception 'Accept this online order before publishing it to drivers.'; end if;
  update public.orders set status='awaiting_driver' where id=o.id;
  delete from public.driver_declines where order_id=o.id;
  perform private.audit(o.id,'Published the offer to available drivers');
end $$;

create or replace function private.confirm_customer_order() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.customer_order and old.status='draft' and new.status='awaiting_driver' and new.customer_confirmed_at is null then new.customer_confirmed_at:=clock_timestamp();end if;return new;
end $$;

create or replace function private.mark_kitchen_ready(target_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=target_order for update;
  if not found or not private.manages(o.branch_id) or o.status in ('delivered','cancelled') then raise exception 'You cannot update this kitchen order.'; end if;
  if o.customer_order and o.status='draft' and o.customer_confirmed_at is null then raise exception 'Accept this online order before preparing the food.'; end if;
  if o.kitchen_status='ready' then return; end if;
  update public.orders set kitchen_status='ready' where id=o.id;
  perform private.audit(o.id,'Marked the kitchen ready');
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
    insert into public.driver_earnings(order_id,driver_id,amount) values(o.id,o.driver_id,o.accepted_earnings)
      on conflict(order_id) do nothing returning id into credit;
    if credit is not null then insert into public.wallet_transactions(earning_id,driver_id,amount) values(credit,o.driver_id,o.accepted_earnings); end if;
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

create or replace function private.push_recipient_allowed(target_order uuid,target_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.customer_push_recipient_allowed(target_order,target_user,event_kind) or exists(select 1 from public.profiles p where p.id=target_user and p.active and (
    (event_kind='test') or
    (event_kind='account' and p.role='driver') or
    exists(select 1 from public.orders o where o.id=target_order and (
      (event_kind in ('staff','new_customer_order') and (event_kind<>'new_customer_order' or (o.customer_order and o.status='draft' and o.customer_confirmed_at is null)) and (p.role='admin' or (p.role='manager' and exists(select 1 from public.manager_branches mb where mb.manager_id=p.id and mb.branch_id=o.branch_id)))) or
      (p.role='driver' and exists(select 1 from public.drivers d where d.id=p.id and d.approval='approved' and (
        (event_kind='offer' and o.status='awaiting_driver' and d.online and not d.busy and o.branch_id=any(d.branch_ids)
          and not exists(select 1 from public.driver_declines x where x.driver_id=d.id and x.order_id=o.id)) or
        (event_kind='ready' and o.driver_id=p.id and o.status in ('assigned','arrived') and o.kitchen_status='ready') or
        (event_kind='driver_update' and (o.driver_id=p.id or o.status in ('awaiting_driver','cancelled')))
      )))
    ))
  ))
$$;

create or replace function private.customer_push_recipient_allowed(target_order uuid,target_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.customer_profiles p where p.id=target_user and (
  event_kind='customer_test' or exists(select 1 from private.customer_orders c join public.orders o on o.id=c.order_id
   where c.customer_id=p.id and o.id=target_order and (
    (event_kind='customer_confirmed' and o.customer_confirmed_at is not null and o.status in ('draft','awaiting_driver','assigned','arrived') and o.picked_up_at is null) or
    (event_kind='customer_ready' and o.kitchen_status='ready' and o.status in ('draft','awaiting_driver','assigned','arrived') and o.picked_up_at is null) or
    (event_kind='customer_pickup' and o.picked_up_at is not null and o.status='arrived') or
    (event_kind='customer_on_way' and o.status='out_for_delivery') or
    (event_kind='customer_delivered' and o.status='delivered') or
    (event_kind='customer_cancelled' and o.status='cancelled') or
    (event_kind='customer_rejected' and o.status='cancelled' and exists(select 1 from public.order_private_details d where d.order_id=o.id and d.restaurant_message is not null))
   ))
 ))
$$;

create or replace function private.queue_customer_order_alert() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text; owner_id uuid;
begin
 select customer_id into owner_id from private.customer_orders where order_id=new.id;
 if owner_id is null then return new; end if;
 if new.status='cancelled' and old.status is distinct from new.status then kind:=case when exists(select 1 from public.order_private_details d where d.order_id=new.id and d.restaurant_message is not null) then 'customer_rejected' else 'customer_cancelled' end;
 elsif new.status='delivered' and old.status is distinct from new.status then kind:='customer_delivered';
 elsif new.status='out_for_delivery' and old.status is distinct from new.status then kind:='customer_on_way';
 elsif old.picked_up_at is null and new.picked_up_at is not null then kind:='customer_pickup';
 elsif new.kitchen_status='ready' and old.kitchen_status is distinct from new.kitchen_status then kind:='customer_ready';
 elsif old.customer_confirmed_at is null and new.customer_confirmed_at is not null then kind:='customer_confirmed';
 end if;
 if kind is not null then perform private.enqueue_order_push(new.id,kind,gen_random_uuid(),owner_id); end if;
 return new;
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
    'attempts',q.attempts,'message',case when q.kind='customer_rejected' then (select d.restaurant_message from public.order_private_details d where d.order_id=q.order_id) else null end,'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_key)))),'[]'::jsonb)
  into result from claimed q join public.push_subscriptions s on s.id=q.subscription_id and s.user_id=q.user_id;
  return result;
end;
$$;

create function private.review_customer_order(target_order uuid,accept_order boolean,customer_message text default '') returns void language plpgsql security definer set search_path='' as $$
declare o public.orders; saved_message text;
begin
 select * into o from public.orders where id=target_order for update;
 if not found or not o.customer_order or not private.manages(o.branch_id) then raise exception 'Only the assigned branch manager or admin can review this online order.'; end if;
 if accept_order is null then raise exception 'Choose accept or reject.'; end if;
 if accept_order then
   if o.status<>'draft' then raise exception 'This online order has already been reviewed or published.'; end if;
   if o.customer_confirmed_at is not null then return; end if;
   update public.orders set customer_confirmed_at=clock_timestamp() where id=o.id;
   perform private.audit(o.id,'Accepted online order');
 else
   if length(trim(coalesce(customer_message,''))) not between 1 and 500 then raise exception 'Write a rejection message for the customer (up to 500 characters).'; end if;
   select restaurant_message into saved_message from public.order_private_details where order_id=o.id;
   if o.status='cancelled' and saved_message=trim(customer_message) then return; end if;
   if o.status<>'draft' then raise exception 'Only an unpublished online order can be rejected here.'; end if;
   perform private.transition_order(o.id,'cancelled',trim(customer_message));
 end if;
end $$;
create function public.review_customer_order(target_order uuid,accept_order boolean,customer_message text default '') returns void language sql security invoker set search_path='' as $$select private.review_customer_order(target_order,accept_order,customer_message)$$;
revoke all on function private.review_customer_order(uuid,boolean,text),public.review_customer_order(uuid,boolean,text) from public,anon,authenticated;
grant execute on function private.review_customer_order(uuid,boolean,text),public.review_customer_order(uuid,boolean,text) to authenticated;


notify pgrst,'reload schema';
commit;
