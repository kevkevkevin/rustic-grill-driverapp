-- All writes cross authenticated, validated transaction boundaries. Public RPCs are
-- invoker wrappers; privileged implementations live outside the exposed API schema.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id), name text not null,
  role text not null check (role in ('admin','manager','driver')), active boolean not null default true
);
create table public.branches (
  id uuid primary key default gen_random_uuid(), name text not null,
  district text not null, address text not null
);
create table public.manager_branches (
  manager_id uuid references public.profiles(id), branch_id uuid references public.branches(id),
  primary key (manager_id,branch_id)
);
create index manager_branches_branch on public.manager_branches(branch_id);
create table public.drivers (
  id uuid primary key references public.profiles(id), name text not null, phone text not null,
  vehicle text not null, approval text not null default 'pending' check (approval in ('pending','approved','rejected','suspended')),
  online boolean not null default false, busy boolean not null default false,
  branch_ids uuid[] not null default '{}'
);
create index drivers_branch_ids on public.drivers using gin(branch_ids);
create table public.commission_rules (
  branch_id uuid primary key references public.branches(id),
  driver_basis_points integer not null default 8000 check(driver_basis_points between 0 and 10000)
);
create sequence public.order_reference_seq start 1001;
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('RG-'||nextval('public.order_reference_seq')),
  branch_id uuid not null references public.branches(id), district text not null,
  status text not null default 'draft' check(status in ('draft','awaiting_driver','assigned','arrived','out_for_delivery','delivered','cancelled')),
  kitchen_status text not null default 'preparing' check(kitchen_status in ('preparing','ready')),
  delivery_fee integer not null check(delivery_fee between 0 and 100000),
  payment text not null check(payment in ('cash','prepaid')),
  prep_minutes integer not null check(prep_minutes between 0 and 180),
  created_at timestamptz not null default now(), driver_id uuid references public.drivers(id),
  offer_rate_basis_points integer not null check(offer_rate_basis_points between 0 and 10000),
  offer_earnings integer not null check(offer_earnings>=0),
  accepted_earnings integer, completed_at timestamptz,
  check(accepted_earnings is null or accepted_earnings>=0)
);
create index orders_branch_status on public.orders(branch_id,status,created_at desc);
create index orders_driver on public.orders(driver_id);
create table public.order_private_details (
  order_id uuid primary key references public.orders(id), customer_name text not null,
  phone text not null, address text not null, notes text not null default '',
  food_total integer not null check(food_total between 0 and 10000000),
  cash_collected integer check(cash_collected>=0), external_reference text not null default '',
  latitude double precision check(latitude between -90 and 90),
  longitude double precision check(longitude between -180 and 180),
  check((latitude is null)=(longitude is null))
);
create table public.order_assignments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
  driver_id uuid not null references public.drivers(id), active boolean not null default true,
  accepted_at timestamptz not null default now(), ended_at timestamptz,
  earnings_amount integer not null check(earnings_amount>=0), rate_basis_points integer not null
);
create unique index one_active_assignment_per_order on public.order_assignments(order_id) where active;
create unique index one_active_assignment_per_driver on public.order_assignments(driver_id) where active;
create index assignments_driver_history on public.order_assignments(driver_id,accepted_at desc);
create table public.order_status_history (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
  reference text not null, actor_id uuid not null references public.profiles(id), actor text not null,
  action text not null, reason text not null default '', created_at timestamptz not null default now()
);
create index history_order on public.order_status_history(order_id,created_at desc);
create index history_actor on public.order_status_history(actor_id);
create table public.driver_earnings (
  id uuid primary key default gen_random_uuid(), order_id uuid not null unique references public.orders(id),
  driver_id uuid not null references public.drivers(id), amount integer not null check(amount>=0),
  created_at timestamptz not null default now()
);
create index earnings_driver on public.driver_earnings(driver_id,created_at desc);
create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(), earning_id uuid not null unique references public.driver_earnings(id),
  driver_id uuid not null references public.drivers(id), amount integer not null,
  kind text not null default 'delivery_credit' check(kind='delivery_credit'), created_at timestamptz not null default now()
);
create index wallet_driver on public.wallet_transactions(driver_id);
create table public.driver_declines (
  driver_id uuid references public.drivers(id), order_id uuid references public.orders(id),
  primary key(driver_id,order_id)
);
create index declines_order on public.driver_declines(order_id);

create function private.active_user() returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.profiles where id=auth.uid() and active)
$$;
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.profiles where id=auth.uid() and active and role='admin')
$$;
create function private.manages(branch uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and (private.is_admin() or exists(
    select 1 from public.manager_branches mb join public.profiles p on p.id=mb.manager_id
    where mb.manager_id=auth.uid() and mb.branch_id=branch and p.active and p.role='manager'))
$$;
create function private.approved_driver() returns boolean language sql stable security definer set search_path='' as $$
  select private.active_user() and exists(select 1 from public.drivers d join public.profiles p on p.id=d.id
  where d.id=auth.uid() and d.approval='approved' and p.role='driver')
$$;
create function private.can_read_order(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.orders o where o.id=target and (
    private.manages(o.branch_id) or (private.approved_driver() and (o.driver_id=auth.uid() or (
      o.status='awaiting_driver' and exists(select 1 from public.drivers d where d.id=auth.uid() and d.online and not d.busy and o.branch_id=any(d.branch_ids))
      and not exists(select 1 from public.driver_declines x where x.driver_id=auth.uid() and x.order_id=o.id))))))
$$;
create function private.can_read_details(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.orders o where o.id=target and (
    private.manages(o.branch_id) or (private.approved_driver() and o.driver_id=auth.uid() and o.status in ('assigned','arrived','out_for_delivery'))))
$$;
create function private.audit(target uuid, message text, change_reason text default '') returns void language sql security definer set search_path='' as $$
  insert into public.order_status_history(order_id,reference,actor_id,actor,action,reason)
  select o.id,o.reference,auth.uid(),p.name,message,change_reason from public.orders o join public.profiles p on p.id=auth.uid()
  where o.id=target and p.active
$$;
revoke all on function private.audit(uuid,text,text) from public,anon,authenticated;

alter table public.profiles enable row level security;
alter table public.branches enable row level security;
alter table public.manager_branches enable row level security;
alter table public.drivers enable row level security;
alter table public.commission_rules enable row level security;
alter table public.orders enable row level security;
alter table public.order_private_details enable row level security;
alter table public.order_assignments enable row level security;
alter table public.order_status_history enable row level security;
alter table public.driver_earnings enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.driver_declines enable row level security;

create policy profile_read on public.profiles for select to authenticated using((select private.active_user()) and (id=(select auth.uid()) or (select private.is_admin())));
create policy branch_read on public.branches for select to authenticated using(private.manages(id) or ((select private.approved_driver()) and exists(select 1 from public.drivers d where d.id=(select auth.uid()) and branches.id=any(d.branch_ids))));
create policy manager_branch_read on public.manager_branches for select to authenticated using((select private.active_user()) and (manager_id=(select auth.uid()) or (select private.is_admin())));
create policy driver_read on public.drivers for select to authenticated using((select private.active_user()) and (id=(select auth.uid()) or (select private.is_admin()) or exists(select 1 from unnest(branch_ids) b where private.manages(b))));
create policy commission_read on public.commission_rules for select to authenticated using(private.manages(branch_id));
create policy order_read on public.orders for select to authenticated using(private.can_read_order(id));
create policy customer_read on public.order_private_details for select to authenticated using(private.can_read_details(order_id));
create policy assignment_read on public.order_assignments for select to authenticated using(((select private.approved_driver()) and driver_id=(select auth.uid())) or exists(select 1 from public.orders o where o.id=order_id and private.manages(o.branch_id)));
create policy history_read on public.order_status_history for select to authenticated using(private.can_read_order(order_id));
create policy earnings_read on public.driver_earnings for select to authenticated using(((select private.approved_driver()) and driver_id=(select auth.uid())) or exists(select 1 from public.orders o where o.id=order_id and private.manages(o.branch_id)));
create policy wallet_read on public.wallet_transactions for select to authenticated using(((select private.approved_driver()) and driver_id=(select auth.uid())) or (select private.is_admin()));
create policy decline_read on public.driver_declines for select to authenticated using((select private.approved_driver()) and driver_id=(select auth.uid()));

-- Explicit grants also protect installations with Data API auto-exposure disabled.
revoke all on public.profiles,public.branches,public.manager_branches,public.drivers,public.commission_rules,public.orders,public.order_private_details,public.order_assignments,public.order_status_history,public.driver_earnings,public.wallet_transactions,public.driver_declines from anon,authenticated;
revoke all on sequence public.order_reference_seq from anon,authenticated;
grant select on public.profiles,public.branches,public.manager_branches,public.drivers,public.commission_rules,public.orders,public.order_private_details,public.order_assignments,public.order_status_history,public.driver_earnings,public.wallet_transactions,public.driver_declines to authenticated;
grant all on public.profiles,public.branches,public.manager_branches,public.drivers,public.commission_rules,public.orders,public.order_private_details,public.order_assignments,public.order_status_history,public.driver_earnings,public.wallet_transactions,public.driver_declines to service_role;

create function private.create_order(input jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid; branch uuid:=(input->>'branch_id')::uuid; d jsonb:=input->'details'; rate integer;
begin
  if not private.manages(branch) then raise exception 'You do not manage this branch.'; end if;
  if length(trim(coalesce(d->>'customer_name',''))) not between 1 and 150
    or length(trim(coalesce(d->>'address',''))) not between 1 and 500
    or coalesce(d->>'phone','') !~ '^\+?[0-9 ()-]{8,20}$'
    or length(trim(coalesce(input->>'district',''))) not between 1 and 100
    or length(coalesce(d->>'notes',''))>1000 or length(coalesce(input->>'external_reference',''))>100
  then raise exception 'Enter valid customer and destination details.'; end if;
  select driver_basis_points into rate from public.commission_rules where branch_id=branch;
  rate:=coalesce(rate,8000);
  insert into public.orders(branch_id,district,status,delivery_fee,payment,prep_minutes,offer_rate_basis_points,offer_earnings)
  values(branch,trim(input->>'district'),case when coalesce((input->>'draft')::boolean,false) then 'draft' else 'awaiting_driver' end,
    (input->>'delivery_fee')::integer,input->>'payment',(input->>'prep_minutes')::integer,rate,round((input->>'delivery_fee')::integer*rate/10000.0)::integer) returning id into target;
  insert into public.order_private_details(order_id,customer_name,phone,address,notes,latitude,longitude,food_total,external_reference)
  values(target,trim(d->>'customer_name'),d->>'phone',trim(d->>'address'),coalesce(d->>'notes',''),(d->>'latitude')::double precision,(d->>'longitude')::double precision,(input->>'food_total')::integer,coalesce(input->>'external_reference',''));
  perform private.audit(target,case when coalesce((input->>'draft')::boolean,false) then 'Saved a draft' else 'Published a new order' end);
  return target;
end $$;

create function private.accept_order(target_order uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare d public.drivers; o public.orders; rate integer;
begin
  -- Every dispatch mutation locks driver first, then order. Never trust a client driver ID.
  select * into d from public.drivers where id=auth.uid() for update;
  if not found or not private.approved_driver() or not d.online then raise exception 'Go online with an approved driver account to accept offers.'; end if;
  select * into o from public.orders where id=target_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.driver_id=auth.uid() and o.status in ('assigned','arrived','out_for_delivery') then return o.id; end if;
  if d.busy or exists(select 1 from public.order_assignments where driver_id=auth.uid() and active) then raise exception 'Complete your current delivery before accepting another.'; end if;
  if o.status<>'awaiting_driver' or not (o.branch_id=any(d.branch_ids)) then raise exception 'This delivery has already been taken or is unavailable.'; end if;
  -- Honor the earnings quoted on this offer; rate edits apply to new offers.
  rate:=o.offer_rate_basis_points;
  insert into public.order_assignments(order_id,driver_id,earnings_amount,rate_basis_points)
    values(o.id,auth.uid(),round(o.delivery_fee*rate/10000.0)::integer,rate);
  update public.orders set status='assigned',driver_id=auth.uid(),accepted_earnings=round(o.delivery_fee*rate/10000.0)::integer where id=o.id;
  update public.drivers set busy=true where id=auth.uid();
  perform private.audit(o.id,'Accepted the delivery');
  return o.id;
end $$;

create function private.transition_order(target_order uuid,next_status text,change_reason text default '',collected integer default null) returns void language plpgsql security definer set search_path='' as $$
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
  if not ((next_status='arrived' and o.status='assigned')
    or (next_status='out_for_delivery' and o.status in ('assigned','arrived') and o.kitchen_status='ready')
    or (next_status='delivered' and o.status='out_for_delivery')
    or (next_status='awaiting_driver' and o.status in ('assigned','arrived'))
    or (next_status='cancelled' and manager and o.status in ('draft','awaiting_driver','assigned','arrived')))
  then raise exception 'Invalid transition. The kitchen must be ready before pickup.'; end if;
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
    accepted_earnings=case when next_status='awaiting_driver' then null else accepted_earnings end where id=o.id;
  perform private.audit(o.id,'Changed delivery to '||replace(next_status,'_',' '),change_reason);
end $$;

create function private.mark_kitchen_ready(target_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=target_order for update;
  if not found or not private.manages(o.branch_id) or o.status in ('delivered','cancelled') then raise exception 'You cannot update this kitchen order.'; end if;
  if o.kitchen_status='ready' then return; end if;
  update public.orders set kitchen_status='ready' where id=o.id;
  perform private.audit(o.id,'Marked the kitchen ready');
end $$;
create function private.publish_order(target_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=target_order for update;
  if not found or not private.manages(o.branch_id) or o.status not in ('draft','awaiting_driver') then raise exception 'This order cannot be published.'; end if;
  update public.orders set status='awaiting_driver' where id=o.id;
  delete from public.driver_declines where order_id=o.id;
  perform private.audit(o.id,'Published the offer to available drivers');
end $$;
create function private.decline_order(target_order uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.approved_driver() or not private.can_read_order(target_order) or not exists(select 1 from public.orders where id=target_order and status='awaiting_driver') then raise exception 'Offer unavailable.'; end if;
  insert into public.driver_declines(driver_id,order_id) values(auth.uid(),target_order) on conflict do nothing;
end $$;
create function private.set_availability(is_online boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.drivers where id=auth.uid() for update;
  if not private.approved_driver() then raise exception 'An approved driver account is required.'; end if;
  update public.drivers set online=is_online where id=auth.uid();
end $$;
create function private.set_driver_approval(target_driver uuid,next_approval text) returns void language plpgsql security definer set search_path='' as $$
declare d public.drivers;
begin
  if not private.is_admin() then raise exception 'Only an admin can approve or suspend drivers.'; end if;
  select * into d from public.drivers where id=target_driver for update;
  if not found then raise exception 'Driver not found.'; end if;
  if d.busy and next_approval<>'approved' then raise exception 'Resolve this driver''s active delivery before suspending them.'; end if;
  update public.drivers set approval=next_approval,online=case when next_approval='approved' then online else false end where id=d.id;
end $$;

create function public.create_order(input jsonb) returns uuid language sql security invoker set search_path='' as $$ select private.create_order(input) $$;
create function public.accept_order(target_order uuid) returns uuid language sql security invoker set search_path='' as $$ select private.accept_order(target_order) $$;
create function public.transition_order(target_order uuid,next_status text,change_reason text default '',collected integer default null) returns void language sql security invoker set search_path='' as $$ select private.transition_order(target_order,next_status,change_reason,collected) $$;
create function public.mark_kitchen_ready(target_order uuid) returns void language sql security invoker set search_path='' as $$ select private.mark_kitchen_ready(target_order) $$;
create function public.publish_order(target_order uuid) returns void language sql security invoker set search_path='' as $$ select private.publish_order(target_order) $$;
create function public.decline_order(target_order uuid) returns void language sql security invoker set search_path='' as $$ select private.decline_order(target_order) $$;
create function public.set_availability(is_online boolean) returns void language sql security invoker set search_path='' as $$ select private.set_availability(is_online) $$;
create function public.set_driver_approval(target_driver uuid,next_approval text) returns void language sql security invoker set search_path='' as $$ select private.set_driver_approval(target_driver,next_approval) $$;

revoke all on function private.active_user(),private.is_admin(),private.manages(uuid),private.approved_driver(),private.can_read_order(uuid),private.can_read_details(uuid),private.create_order(jsonb),private.accept_order(uuid),private.transition_order(uuid,text,text,integer),private.mark_kitchen_ready(uuid),private.publish_order(uuid),private.decline_order(uuid),private.set_availability(boolean),private.set_driver_approval(uuid,text) from public,anon,authenticated;
grant execute on function private.active_user(),private.is_admin(),private.manages(uuid),private.approved_driver(),private.can_read_order(uuid),private.can_read_details(uuid),private.create_order(jsonb),private.accept_order(uuid),private.transition_order(uuid,text,text,integer),private.mark_kitchen_ready(uuid),private.publish_order(uuid),private.decline_order(uuid),private.set_availability(boolean),private.set_driver_approval(uuid,text) to authenticated;
revoke all on function public.create_order(jsonb),public.accept_order(uuid),public.transition_order(uuid,text,text,integer),public.mark_kitchen_ready(uuid),public.publish_order(uuid),public.decline_order(uuid),public.set_availability(boolean),public.set_driver_approval(uuid,text) from public,anon,authenticated;
grant execute on function public.create_order(jsonb),public.accept_order(uuid),public.transition_order(uuid,text,text,integer),public.mark_kitchen_ready(uuid),public.publish_order(uuid),public.decline_order(uuid),public.set_availability(boolean),public.set_driver_approval(uuid,text) to authenticated;

-- Never publish private customer details, assignments, or earnings to shared events.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.orders,public.drivers;
  end if;
end $$;
