begin;
-- Existing staff subscriptions and queue entries retain their original owner.
-- Customer IDs are Auth identities, separate from provisioned staff profiles.
alter table public.push_subscriptions drop constraint push_subscriptions_user_id_fkey;
alter table public.push_subscriptions add constraint push_subscriptions_user_id_fkey foreign key(user_id) references auth.users(id);
alter table private.push_outbox drop constraint push_outbox_user_id_fkey;
alter table private.push_outbox add constraint push_outbox_user_id_fkey foreign key(user_id) references auth.users(id);
alter table public.push_subscriptions add column staff_enabled boolean not null default true,add column customer_enabled boolean not null default false;
grant select(staff_enabled,customer_enabled) on public.push_subscriptions to authenticated;
alter policy own_push_devices on public.push_subscriptions using (user_id=(select auth.uid()) and ((select private.active_user()) or exists(select 1 from public.customer_profiles c where c.id=(select auth.uid()))));

create function private.customer_push_recipient_allowed(target_order uuid,target_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.customer_profiles p where p.id=target_user and (
  event_kind='customer_test' or exists(select 1 from private.customer_orders c join public.orders o on o.id=c.order_id
   where c.customer_id=p.id and o.id=target_order and (
    (event_kind='customer_confirmed' and o.customer_confirmed_at is not null and o.status in ('awaiting_driver','assigned','arrived') and o.picked_up_at is null) or
    (event_kind='customer_ready' and o.kitchen_status='ready' and o.status in ('awaiting_driver','assigned','arrived') and o.picked_up_at is null) or
    (event_kind='customer_pickup' and o.picked_up_at is not null and o.status='arrived') or
    (event_kind='customer_on_way' and o.status='out_for_delivery') or
    (event_kind='customer_delivered' and o.status='delivered') or
    (event_kind='customer_cancelled' and o.status='cancelled')
   ))
 ))
$$;
revoke all on function private.customer_push_recipient_allowed(uuid,uuid,text) from public,anon,authenticated;


create or replace function private.save_push_subscription(subscription jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare target uuid; url text:=subscription->>'endpoint'; public_key text:=subscription->'keys'->>'p256dh'; auth_secret text:=subscription->'keys'->>'auth';
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  if length(coalesce(url,'')) not between 20 and 2048
    or url !~ '^https://(fcm\.googleapis\.com|[a-zA-Z0-9-]+\.push\.apple\.com|[a-zA-Z0-9-]+\.push\.services\.mozilla\.com|[a-zA-Z0-9-]+\.notify\.windows\.com)/'
    or url ~ '[[:space:]#]' or coalesce(public_key,'') !~ '^[A-Za-z0-9_-]{87}=?$'
    or coalesce(auth_secret,'') !~ '^[A-Za-z0-9_-]{22}(==)?$' then
    raise exception 'This browser push subscription is not supported.';
  end if;
  perform 1 from public.profiles where id=auth.uid() and active for update;
  if not found then raise exception 'Sign in to continue.'; end if;
  if (select count(*) from public.push_subscriptions where user_id=auth.uid() and endpoint<>url)>=10 then
    raise exception 'Remove notifications from an old device before adding another.';
  end if;
  -- Rebinding a shared browser requires possession of its subscription keys.
  if exists(select 1 from public.push_subscriptions where endpoint=url and user_id<>auth.uid()
    and (p256dh<>public_key or auth_key<>auth_secret)) then raise exception 'Resubscribe from this browser to enable notifications.'; end if;
  delete from private.push_outbox where subscription_id in (select id from public.push_subscriptions where endpoint=url and user_id<>auth.uid());
  insert into public.push_subscriptions(user_id,endpoint,p256dh,auth_key,staff_enabled,customer_enabled) values(auth.uid(),url,public_key,auth_secret,true,false)
  on conflict(endpoint) do update set staff_enabled=true,customer_enabled=case when push_subscriptions.user_id=excluded.user_id then push_subscriptions.customer_enabled else false end,user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
  returning id into target;
  return target;
end;
$$;

create or replace function private.save_customer_push_subscription(subscription jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare target uuid; url text:=subscription->>'endpoint'; public_key text:=subscription->'keys'->>'p256dh'; auth_secret text:=subscription->'keys'->>'auth';
begin
  if auth.uid() is null or not exists(select 1 from public.customer_profiles where id=auth.uid()) then raise exception 'Save your customer profile first.'; end if;
  if length(coalesce(url,'')) not between 20 and 2048
    or url !~ '^https://(fcm\.googleapis\.com|[a-zA-Z0-9-]+\.push\.apple\.com|[a-zA-Z0-9-]+\.push\.services\.mozilla\.com|[a-zA-Z0-9-]+\.notify\.windows\.com)/'
    or url ~ '[[:space:]#]' or coalesce(public_key,'') !~ '^[A-Za-z0-9_-]{87}=?$'
    or coalesce(auth_secret,'') !~ '^[A-Za-z0-9_-]{22}(==)?$' then
    raise exception 'This browser push subscription is not supported.';
  end if;
  perform 1 from public.customer_profiles where id=auth.uid() for update;
  if not found then raise exception 'Sign in to continue.'; end if;
  if (select count(*) from public.push_subscriptions where user_id=auth.uid() and endpoint<>url)>=10 then
    raise exception 'Remove notifications from an old device before adding another.';
  end if;
  -- Rebinding a shared browser requires possession of its subscription keys.
  if exists(select 1 from public.push_subscriptions where endpoint=url and user_id<>auth.uid()
    and (p256dh<>public_key or auth_key<>auth_secret)) then raise exception 'Resubscribe from this browser to enable notifications.'; end if;
  delete from private.push_outbox where subscription_id in (select id from public.push_subscriptions where endpoint=url and user_id<>auth.uid());
  insert into public.push_subscriptions(user_id,endpoint,p256dh,auth_key,staff_enabled,customer_enabled) values(auth.uid(),url,public_key,auth_secret,false,true)
  on conflict(endpoint) do update set customer_enabled=true,staff_enabled=case when push_subscriptions.user_id=excluded.user_id then push_subscriptions.staff_enabled else false end,user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
  returning id into target;
  return target;
end;
$$;

create or replace function private.push_recipient_allowed(target_order uuid,target_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.customer_push_recipient_allowed(target_order,target_user,event_kind) or exists(select 1 from public.profiles p where p.id=target_user and p.active and (
    (event_kind='test') or
    (event_kind='account' and p.role='driver') or
    exists(select 1 from public.orders o where o.id=target_order and (
      (event_kind='staff' and (p.role='admin' or (p.role='manager' and exists(select 1 from public.manager_branches mb where mb.manager_id=p.id and mb.branch_id=o.branch_id)))) or
      (p.role='driver' and exists(select 1 from public.drivers d where d.id=p.id and d.approval='approved' and (
        (event_kind='offer' and o.status='awaiting_driver' and d.online and not d.busy and o.branch_id=any(d.branch_ids)
          and not exists(select 1 from public.driver_declines x where x.driver_id=d.id and x.order_id=o.id)) or
        (event_kind='ready' and o.driver_id=p.id and o.status in ('assigned','arrived') and o.kitchen_status='ready') or
        (event_kind='driver_update' and (o.driver_id=p.id or o.status in ('awaiting_driver','cancelled')))
      )))
    ))
  ))
$$;

create or replace function private.enqueue_order_push(target_order uuid,event_kind text,event_uuid uuid,target_user uuid default null) returns void
language sql security definer set search_path='' as $$
  insert into private.push_outbox(subscription_id,user_id,order_id,kind,event_id,expires_at)
  select s.id,s.user_id,target_order,event_kind,event_uuid,now()+case when event_kind='offer' then interval '2 minutes' else interval '5 minutes' end
  from public.push_subscriptions s
  where (case when left(event_kind,9)='customer_' then s.customer_enabled else s.staff_enabled end) and (target_user is null or s.user_id=target_user)
    and private.push_recipient_allowed(target_order,s.user_id,event_kind)
    and (event_kind not in ('offer','ready') or not exists(select 1 from private.push_outbox q where q.subscription_id=s.id and q.order_id=target_order and q.kind=event_kind and q.created_at>now()-interval '30 seconds'))
  on conflict do nothing
$$;

create or replace function private.check_push_dispatch(dispatch_token text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not (private.active_user() or exists(select 1 from public.customer_profiles where id=auth.uid())) or length(coalesce(dispatch_token,''))<>64 or not exists(
    select 1 from private.push_settings where id and dispatch_hash=sha256(convert_to(dispatch_token,'UTF8'))
  ) then raise exception 'Push dispatcher authorization required.'; end if;
end;
$$;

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
    'attempts',q.attempts,'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_key)))),'[]'::jsonb)
  into result from claimed q join public.push_subscriptions s on s.id=q.subscription_id and s.user_id=q.user_id;
  return result;
end;
$$;

create or replace function private.queue_test_push(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
declare device public.push_subscriptions;
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  select * into device from public.push_subscriptions where user_id=auth.uid() and endpoint=device_endpoint and staff_enabled;
  if device.id is null then raise exception 'Enable notifications on this device first.'; end if;
  if exists(select 1 from private.push_outbox where subscription_id=device.id and kind='test' and created_at>now()-interval '1 minute') then raise exception 'Wait a minute before sending another test.'; end if;
  insert into private.push_outbox(subscription_id,user_id,kind,event_id,expires_at)
  values(device.id,auth.uid(),'test',gen_random_uuid(),now()+interval '2 minutes');
end;
$$;

create or replace function private.queue_customer_test_push(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
declare device public.push_subscriptions;
begin
  if auth.uid() is null or not exists(select 1 from public.customer_profiles where id=auth.uid()) then raise exception 'Save your customer profile first.'; end if;
  select * into device from public.push_subscriptions where user_id=auth.uid() and endpoint=device_endpoint and customer_enabled;
  if device.id is null then raise exception 'Enable notifications on this device first.'; end if;
  if exists(select 1 from private.push_outbox where subscription_id=device.id and kind='customer_test' and created_at>now()-interval '1 minute') then raise exception 'Wait a minute before sending another test.'; end if;
  insert into private.push_outbox(subscription_id,user_id,kind,event_id,expires_at)
  values(device.id,auth.uid(),'customer_test',gen_random_uuid(),now()+interval '2 minutes');
end;
$$;

create or replace function private.remove_push_subscription(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  update public.push_subscriptions set staff_enabled=false where endpoint=device_endpoint and user_id=auth.uid();
  delete from public.push_subscriptions where endpoint=device_endpoint and user_id=auth.uid() and not staff_enabled and not customer_enabled;
end;
$$;

create or replace function private.remove_customer_push_subscription(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
  update public.push_subscriptions set customer_enabled=false where endpoint=device_endpoint and user_id=auth.uid();
  delete from public.push_subscriptions where endpoint=device_endpoint and user_id=auth.uid() and not staff_enabled and not customer_enabled;
end;
$$;


create function private.push_device_in_use(device_endpoint text) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.push_subscriptions where user_id=auth.uid() and endpoint=device_endpoint and (staff_enabled or customer_enabled))
$$;
create function private.remove_all_device_push(device_endpoint text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
 delete from public.push_subscriptions where user_id=auth.uid() and endpoint=device_endpoint;
end $$;

create function private.queue_customer_order_alert() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text; owner_id uuid;
begin
 select customer_id into owner_id from private.customer_orders where order_id=new.id;
 if owner_id is null then return new; end if;
 if new.status='cancelled' and old.status is distinct from new.status then kind:='customer_cancelled';
 elsif new.status='delivered' and old.status is distinct from new.status then kind:='customer_delivered';
 elsif new.status='out_for_delivery' and old.status is distinct from new.status then kind:='customer_on_way';
 elsif old.picked_up_at is null and new.picked_up_at is not null then kind:='customer_pickup';
 elsif new.kitchen_status='ready' and old.kitchen_status is distinct from new.kitchen_status then kind:='customer_ready';
 elsif old.customer_confirmed_at is null and new.customer_confirmed_at is not null then kind:='customer_confirmed';
 end if;
 if kind is not null then perform private.enqueue_order_push(new.id,kind,gen_random_uuid(),owner_id); end if;
 return new;
end $$;
create trigger queue_customer_order_alert after update of status,kitchen_status,picked_up_at,customer_confirmed_at on public.orders for each row execute function private.queue_customer_order_alert();

create function public.save_customer_push_subscription(subscription jsonb) returns uuid language sql security invoker set search_path='' as $$ select private.save_customer_push_subscription(subscription) $$;
create function public.remove_customer_push_subscription(device_endpoint text) returns void language sql security invoker set search_path='' as $$ select private.remove_customer_push_subscription(device_endpoint) $$;
create function public.queue_customer_test_push(device_endpoint text) returns void language sql security invoker set search_path='' as $$ select private.queue_customer_test_push(device_endpoint) $$;
create function public.push_device_in_use(device_endpoint text) returns boolean language sql security invoker set search_path='' as $$ select private.push_device_in_use(device_endpoint) $$;
create function public.remove_all_device_push(device_endpoint text) returns void language sql security invoker set search_path='' as $$ select private.remove_all_device_push(device_endpoint) $$;
revoke all on function private.queue_customer_order_alert() from public,anon,authenticated;
revoke all on function private.save_customer_push_subscription(jsonb),private.remove_customer_push_subscription(text),private.queue_customer_test_push(text),private.push_device_in_use(text),private.remove_all_device_push(text) from public,anon,authenticated;
grant execute on function private.save_customer_push_subscription(jsonb),private.remove_customer_push_subscription(text),private.queue_customer_test_push(text),private.push_device_in_use(text),private.remove_all_device_push(text) to authenticated;
revoke all on function public.save_customer_push_subscription(jsonb),public.remove_customer_push_subscription(text),public.queue_customer_test_push(text),public.push_device_in_use(text),public.remove_all_device_push(text) from public,anon,authenticated;
grant execute on function public.save_customer_push_subscription(jsonb),public.remove_customer_push_subscription(text),public.queue_customer_test_push(text),public.push_device_in_use(text),public.remove_all_device_push(text) to authenticated;
notify pgrst,'reload schema';
commit;
