-- Keep existing order statuses, histories, assignments and earnings intact.
-- Only future pickup transitions require these explicit confirmations.
begin;
alter table public.orders
  add column arrival_confirmed_at timestamptz,
  add column picked_up_at timestamptz,
  add constraint collection_requires_confirmed_arrival
    check (picked_up_at is null or arrival_confirmed_at is not null);

create function private.confirm_driver_arrival(target_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders; assigned uuid;
begin
  select driver_id into assigned from public.orders where id=target_order;
  if assigned is not null then perform 1 from public.drivers where id=assigned for update; end if;
  select * into o from public.orders where id=target_order for update;
  if not found or not private.manages(o.branch_id) then
    raise exception 'Only this branch''s manager can confirm arrival.';
  end if;
  if o.driver_id is distinct from assigned then raise exception 'Assignment changed. Refresh and retry.'; end if;
  if o.arrival_confirmed_at is not null then return; end if;
  if o.status<>'arrived' or o.driver_id is null then raise exception 'The driver must report arrival first.'; end if;
  update public.orders set arrival_confirmed_at=clock_timestamp() where id=o.id;
  perform private.audit(o.id,'Confirmed driver arrival');
  perform private.enqueue_order_push(o.id,'driver_update',gen_random_uuid(),o.driver_id);
end;
$$;

create function private.collect_order(target_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders; assigned uuid;
begin
  select driver_id into assigned from public.orders where id=target_order;
  if assigned is not null then perform 1 from public.drivers where id=assigned for update; end if;
  select * into o from public.orders where id=target_order for update;
  if not found or not private.approved_driver() or o.driver_id is distinct from auth.uid() then
    raise exception 'Only the assigned driver can confirm food collection.';
  end if;
  if o.driver_id is distinct from assigned then raise exception 'Assignment changed. Refresh and retry.'; end if;
  if o.picked_up_at is not null then return; end if;
  if o.status<>'arrived' or o.arrival_confirmed_at is null or o.kitchen_status<>'ready' then
    raise exception 'Arrival must be confirmed and the kitchen must be ready before collecting food.';
  end if;
  update public.orders set picked_up_at=clock_timestamp() where id=o.id;
  perform private.audit(o.id,'Collected the food');
end;
$$;

create function public.confirm_driver_arrival(target_order uuid) returns void
language sql security invoker set search_path='' as $$ select private.confirm_driver_arrival(target_order) $$;
create function public.collect_order(target_order uuid) returns void
language sql security invoker set search_path='' as $$ select private.collect_order(target_order) $$;

revoke all on function private.confirm_driver_arrival(uuid),private.collect_order(uuid) from public,anon,authenticated;
grant execute on function private.confirm_driver_arrival(uuid),private.collect_order(uuid) to authenticated;
revoke all on function public.confirm_driver_arrival(uuid),public.collect_order(uuid) from public,anon,authenticated;
grant execute on function public.confirm_driver_arrival(uuid),public.collect_order(uuid) to authenticated;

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


notify pgrst, 'reload schema';
commit;
