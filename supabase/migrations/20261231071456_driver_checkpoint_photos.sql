begin;

create table private.driver_checkpoint_photos (
  assignment_id uuid not null references public.order_assignments(id),
  order_id uuid not null references public.orders(id),
  driver_id uuid not null references public.drivers(id),
  stage text not null check (stage in ('arrived', 'delivered')),
  submitted_at timestamptz not null default clock_timestamp(),
  applied boolean not null default false,
  jpeg bytea not null check (octet_length(jpeg) between 100 and 131072),
  primary key (assignment_id, stage)
);
create index driver_checkpoint_photos_order on private.driver_checkpoint_photos(order_id);
alter table private.driver_checkpoint_photos enable row level security;
revoke all on private.driver_checkpoint_photos from public, anon, authenticated;

-- Only the photo RPC can stage a proof. Consuming it here keeps every status
-- entry point, including older clients, subject to the same requirement.
create function private.require_checkpoint_photo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update private.driver_checkpoint_photos set applied=true
    where order_id=new.id and driver_id=auth.uid() and driver_id=old.driver_id
      and stage=new.status and not applied;
  if not found then raise exception 'Take a new photo for this checkpoint in the driver app.'; end if;
  return new;
end $$;
revoke all on function private.require_checkpoint_photo() from public, anon, authenticated;
create trigger require_driver_checkpoint_photo before update of status on public.orders
for each row when (new.status in ('arrived','delivered') and new.status is distinct from old.status)
execute function private.require_checkpoint_photo();

create function private.submit_driver_checkpoint(target_order uuid, next_status text, photo text, collected integer)
returns void language plpgsql security definer set search_path='' as $$
declare
  job public.orders;
  assignment uuid;
  image_bytes bytea;
begin
  if next_status is null or next_status not in ('arrived','delivered') or not private.approved_driver() then
    raise exception 'Only the assigned driver can submit a checkpoint photo.';
  end if;
  -- Match the dispatch transition lock order, including retries and releases.
  perform 1 from public.drivers where id=auth.uid() for update;
  select * into job from public.orders where id=target_order for update;
  if not found or job.driver_id is distinct from auth.uid() then
    raise exception 'Only the assigned driver can submit a checkpoint photo.';
  end if;
  if job.status=next_status then return; end if;
  if (next_status='arrived' and job.status<>'assigned') or
     (next_status='delivered' and job.status<>'out_for_delivery') then
    raise exception 'Invalid transition. Refresh this delivery.';
  end if;
  select id into strict assignment from public.order_assignments
    where order_id=job.id and driver_id=auth.uid() and active;
  if photo is null or length(photo) not between 136 and 174764 then
    raise exception 'Take a new checkpoint photo and try again.';
  end if;
  image_bytes:=decode(photo,'base64');
  if octet_length(image_bytes) not between 100 and 131072
    or substring(image_bytes from 1 for 3)<>decode('ffd8ff','hex')
    or substring(image_bytes from octet_length(image_bytes)-1)<>decode('ffd9','hex')
    or position(decode('ffda','hex') in image_bytes)=0 then
    raise exception 'Choose a valid JPEG checkpoint photo.';
  end if;
  insert into private.driver_checkpoint_photos(assignment_id,order_id,driver_id,stage,jpeg)
    values(assignment,job.id,auth.uid(),next_status,image_bytes);
  perform private.transition_order(job.id,next_status,'',collected);
end $$;

create function private.read_checkpoint_photos(target_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select 1 from public.orders where id=target_order and private.manages(branch_id)) then
    raise exception 'Only staff managing this branch can view checkpoint photos.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'stage',p.stage,'submitted_at',p.submitted_at,'driver',d.name,
    'photo',replace(encode(p.jpeg,'base64'),chr(10),'')
  ) order by p.submitted_at),'[]'::jsonb) from private.driver_checkpoint_photos p
  join public.drivers d on d.id=p.driver_id where p.order_id=target_order and p.applied);
end $$;

create function public.submit_driver_checkpoint(target_order uuid,next_status text,photo text,collected integer default null)
returns void language sql security invoker set search_path='' as $$
  select private.submit_driver_checkpoint(target_order,next_status,photo,collected)
$$;
create function public.read_checkpoint_photos(target_order uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select private.read_checkpoint_photos(target_order) $$;
revoke all on function public.submit_driver_checkpoint(uuid,text,text,integer), private.submit_driver_checkpoint(uuid,text,text,integer),
  public.read_checkpoint_photos(uuid), private.read_checkpoint_photos(uuid) from public,anon,authenticated;
grant execute on function public.submit_driver_checkpoint(uuid,text,text,integer), private.submit_driver_checkpoint(uuid,text,text,integer),
  public.read_checkpoint_photos(uuid), private.read_checkpoint_photos(uuid) to authenticated;
commit;
