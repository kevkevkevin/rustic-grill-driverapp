begin;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
  endpoint text not null unique, p256dh text not null, auth_key text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public,anon,authenticated;
grant select(id,user_id,endpoint,created_at,updated_at) on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
create policy own_push_devices on public.push_subscriptions for select to authenticated
using ((select private.active_user()) and user_id=(select auth.uid()));

create table private.push_settings (id boolean primary key default true check(id), dispatch_hash bytea);
insert into private.push_settings(id) values(true);
create table private.push_outbox (
  id uuid primary key default gen_random_uuid(), subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  user_id uuid not null references public.profiles(id), order_id uuid references public.orders(id), kind text not null,
  event_id uuid not null, created_at timestamptz not null default now(), expires_at timestamptz not null,
  available_at timestamptz not null default now(), attempts integer not null default 0,
  lease uuid, locked_until timestamptz, finished_at timestamptz,
  unique(subscription_id,event_id,kind)
);
create index push_outbox_pending on private.push_outbox(available_at) where finished_at is null;
create index push_outbox_order on private.push_outbox(order_id);
create index push_outbox_user on private.push_outbox(user_id);
alter table private.push_settings enable row level security;
alter table private.push_outbox enable row level security;
revoke all on private.push_settings,private.push_outbox from public,anon,authenticated;

create function private.save_push_subscription(subscription jsonb) returns uuid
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
  insert into public.push_subscriptions(user_id,endpoint,p256dh,auth_key) values(auth.uid(),url,public_key,auth_secret)
  on conflict(endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
  returning id into target;
  return target;
end;
$$;
create function private.remove_push_subscription(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  delete from public.push_subscriptions where endpoint=device_endpoint and user_id=auth.uid();
end;
$$;

create function private.push_recipient_allowed(target_order uuid,target_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=target_user and p.active and (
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

create function private.enqueue_order_push(target_order uuid,event_kind text,event_uuid uuid,target_user uuid default null) returns void
language sql security definer set search_path='' as $$
  insert into private.push_outbox(subscription_id,user_id,order_id,kind,event_id,expires_at)
  select s.id,s.user_id,target_order,event_kind,event_uuid,now()+case when event_kind='offer' then interval '2 minutes' else interval '5 minutes' end
  from public.push_subscriptions s
  where (target_user is null or s.user_id=target_user)
    and private.push_recipient_allowed(target_order,s.user_id,event_kind)
    and (event_kind not in ('offer','ready') or not exists(select 1 from private.push_outbox q where q.subscription_id=s.id and q.order_id=target_order and q.kind=event_kind and q.created_at>now()-interval '30 seconds'))
  on conflict do nothing
$$;

create function private.queue_dispatch_alerts() returns trigger
language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=new.order_id;
  if o.status='awaiting_driver' then perform private.enqueue_order_push(o.id,'offer',new.id); end if;
  if o.kitchen_status='ready' and o.status in ('assigned','arrived') then perform private.enqueue_order_push(o.id,'ready',new.id,o.driver_id); end if;
  perform private.enqueue_order_push(o.id,'staff',new.id);
  return new;
end;
$$;
-- Audit insertion happens after the dispatch RPC has applied all state changes,
-- including resetting per-driver declines during an explicit rebroadcast.
create trigger queue_dispatch_alerts after insert on public.order_status_history
for each row execute function private.queue_dispatch_alerts();

create function private.queue_driver_account_alert() returns trigger
language plpgsql security definer set search_path='' as $$
declare event_uuid uuid:=gen_random_uuid(); o record;
begin
  if new.approval is distinct from old.approval then perform private.enqueue_order_push(null,'account',event_uuid,new.id); end if;
  if new.online and not old.online and new.approval='approved' and not new.busy then
    for o in select id from public.orders where status='awaiting_driver' and branch_id=any(new.branch_ids) order by created_at desc limit 20 loop
      perform private.enqueue_order_push(o.id,'offer',event_uuid,new.id);
    end loop;
  end if;
  return new;
end;
$$;
create trigger queue_driver_account_alert after update of online,approval on public.drivers
for each row execute function private.queue_driver_account_alert();

create function private.queue_test_push(device_endpoint text) returns void
language plpgsql security definer set search_path='' as $$
declare device public.push_subscriptions;
begin
  if not private.active_user() then raise exception 'Sign in to continue.'; end if;
  select * into device from public.push_subscriptions where user_id=auth.uid() and endpoint=device_endpoint;
  if device.id is null then raise exception 'Enable notifications on this device first.'; end if;
  if exists(select 1 from private.push_outbox where subscription_id=device.id and kind='test' and created_at>now()-interval '1 minute') then raise exception 'Wait a minute before sending another test.'; end if;
  insert into private.push_outbox(subscription_id,user_id,kind,event_id,expires_at)
  values(device.id,auth.uid(),'test',gen_random_uuid(),now()+interval '2 minutes');
end;
$$;

create function private.check_push_dispatch(dispatch_token text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.active_user() or length(coalesce(dispatch_token,''))<>64 or not exists(
    select 1 from private.push_settings where id and dispatch_hash=sha256(convert_to(dispatch_token,'UTF8'))
  ) then raise exception 'Push dispatcher authorization required.'; end if;
end;
$$;
create function private.claim_push_jobs(dispatch_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform private.check_push_dispatch(dispatch_token);
  delete from private.push_outbox where expires_at<=now();
  update private.push_outbox q set finished_at=now() where q.finished_at is null and
    (q.attempts>=3 or not private.push_recipient_allowed(q.order_id,q.user_id,q.kind));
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
create function private.finish_push_job(dispatch_token text,job_id uuid,job_lease uuid,response_status integer) returns void
language plpgsql security definer set search_path='' as $$
declare job private.push_outbox;
begin
  perform private.check_push_dispatch(dispatch_token);
  select * into job from private.push_outbox where id=job_id and lease=job_lease for update;
  if job.id is null then return; end if;
  if response_status in (404,410) then delete from public.push_subscriptions where id=job.subscription_id;
  elsif response_status between 200 and 299 or (response_status between 400 and 499 and response_status<>429) or job.attempts>=3 then
    update private.push_outbox set finished_at=now(),locked_until=null where id=job.id;
  else update private.push_outbox set available_at=now()+interval '10 seconds',locked_until=null,lease=null where id=job.id;
  end if;
end;
$$;

create function public.save_push_subscription(subscription jsonb) returns uuid language sql security invoker set search_path='' as $$ select private.save_push_subscription(subscription) $$;
create function public.remove_push_subscription(device_endpoint text) returns void language sql security invoker set search_path='' as $$ select private.remove_push_subscription(device_endpoint) $$;
create function public.queue_test_push(device_endpoint text) returns void language sql security invoker set search_path='' as $$ select private.queue_test_push(device_endpoint) $$;
create function public.claim_push_jobs(dispatch_token text) returns jsonb language sql security invoker set search_path='' as $$ select private.claim_push_jobs(dispatch_token) $$;
create function public.finish_push_job(dispatch_token text,job_id uuid,job_lease uuid,response_status integer) returns void language sql security invoker set search_path='' as $$ select private.finish_push_job(dispatch_token,job_id,job_lease,response_status) $$;

revoke all on function private.save_push_subscription(jsonb),private.remove_push_subscription(text),private.push_recipient_allowed(uuid,uuid,text),private.enqueue_order_push(uuid,text,uuid,uuid),private.queue_dispatch_alerts(),private.queue_driver_account_alert(),private.queue_test_push(text),private.check_push_dispatch(text),private.claim_push_jobs(text),private.finish_push_job(text,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function private.save_push_subscription(jsonb),private.remove_push_subscription(text),private.queue_test_push(text),private.claim_push_jobs(text),private.finish_push_job(text,uuid,uuid,integer) to authenticated;
revoke all on function public.save_push_subscription(jsonb),public.remove_push_subscription(text),public.queue_test_push(text),public.claim_push_jobs(text),public.finish_push_job(text,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.save_push_subscription(jsonb),public.remove_push_subscription(text),public.queue_test_push(text),public.claim_push_jobs(text),public.finish_push_job(text,uuid,uuid,integer) to authenticated;

-- No SMS provider, paid notification service, or phone-number export is used.
commit;
