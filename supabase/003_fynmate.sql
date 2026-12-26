-- Apply once after 002, with all older clients synced and closed.
begin;
do $$ begin
  if to_regprocedure('public.fyn_sync_v2(uuid,jsonb)') is null then raise exception 'Run 002 first'; end if;
end $$;

create table public.fyn_books_v3(
  user_id uuid primary key references auth.users(id) on delete cascade,
  epoch text not null default 'initial', revision bigint not null default 0
);
-- Restore moves the active pointer. No records from older generations are deleted.
create table public.fyn_rows_v3(
  user_id uuid not null references public.fyn_books_v3(user_id) on delete cascade,
  epoch text not null, section text not null check(section in ('wallets','entries','categories','budgets','schedules')),
  id text not null check(length(id) between 1 and 96), body jsonb not null,
  primary key(user_id,epoch,section,id),
  check(jsonb_typeof(body)='object' and body ? 'id' and body->>'id'=id),
  check(section not in ('entries','schedules') or (body ? 'amount' and body->>'amount' ~ '^[1-9][0-9]{0,11}$'))
);
do $$ declare t text; begin
  foreach t in array array['fyn_books_v3','fyn_rows_v3'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert on public.%I to authenticated',t);
    execute format('create policy own_google on public.%I for all to authenticated using
      (user_id=(select auth.uid()) and (select auth.jwt()->''app_metadata''->>''provider'')=''google'')',t);
  end loop;
end $$;
grant update(epoch,revision) on public.fyn_books_v3 to authenticated;
grant update(body) on public.fyn_rows_v3 to authenticated;

create function public.fyn_sync_v3(owner_id uuid,changes jsonb,base_epoch text,base_revision bigint,replacement jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare who uuid:=auth.uid(); gen text; rev bigint; seed jsonb; action jsonb; section_name text; val jsonb; dirty boolean:=false;
begin
  if who is null or who is distinct from owner_id or coalesce(auth.jwt()->'app_metadata'->>'provider','')<>'google' then raise exception 'Google account required'; end if;
  if jsonb_typeof(changes) is distinct from 'array' then raise exception 'Invalid batch'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));
  select epoch,revision into gen,rev from public.fyn_books_v3 where user_id=who;
  if not found then
    seed:=public.fyn_sync_v2(who,'[]'::jsonb)||jsonb_build_object('schedules','[]'::jsonb);
    insert into public.fyn_books_v3(user_id) values(who);
    gen:='initial'; rev:=0;
  end if;
  if replacement is not null then
    if base_revision is distinct from rev or base_epoch is distinct from gen or changes<>'[]'::jsonb then raise exception 'RESTORE_CONFLICT'; end if;
    if jsonb_typeof(replacement->'wallets') is distinct from 'array' or jsonb_array_length(replacement->'wallets')=0 then raise exception 'Missing wallet'; end if;
    gen:=gen_random_uuid()::text; seed:=replacement; dirty:=true;
  elsif base_epoch is distinct from gen and changes<>'[]'::jsonb then raise exception 'RESTORE_CONFLICT';
  end if;
  if seed is not null then
    foreach section_name in array array['wallets','categories','budgets','entries','schedules'] loop
      if jsonb_typeof(seed->section_name) is distinct from 'array' then raise exception 'Incomplete snapshot'; end if;
      insert into public.fyn_rows_v3 select who,gen,section_name,value->>'id',value from jsonb_array_elements(seed->section_name);
    end loop;
  end if;
  for action in select value from jsonb_array_elements(changes) loop
    insert into public.fyn_receipts values(who,(action->>'op')::uuid) on conflict do nothing;
    if not found then continue; end if;
    val:=action->'value'; section_name:=action->>'table';
    -- The first decision for a schedule/date wins, even on two offline devices.
    insert into public.fyn_rows_v3 as current_row values(who,gen,section_name,val->>'id',val)
    on conflict(user_id,epoch,section,id) do update set body=excluded.body
    where section_name<>'entries' or (not coalesce((action->>'first')::boolean,false)
      and current_row.body->>'voided'='false' and current_row.body->>'kind'=excluded.body->>'kind');
    dirty:=true;
  end loop;
  if dirty then
    rev:=rev+1;
    update public.fyn_books_v3 set revision=rev,epoch=gen where user_id=who;
  end if;
  return jsonb_build_object('epoch',gen,'revision',rev,'wallets','[]'::jsonb,'categories','[]'::jsonb,
    'budgets','[]'::jsonb,'entries','[]'::jsonb,'schedules','[]'::jsonb) ||
    coalesce((select jsonb_object_agg(section,items) from (
      select section,jsonb_agg(body order by (id='main') desc,(id='out:Makanan & Minuman') desc,(id='in:Gaji') desc,body->>'name',id) items
      from public.fyn_rows_v3 where user_id=who and epoch=gen group by section
    ) grouped),'{}'::jsonb);
end $$;
revoke all on function public.fyn_sync_v3(uuid,jsonb,text,bigint,jsonb) from public,anon;
grant execute on function public.fyn_sync_v3(uuid,jsonb,text,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
select 'Fynmate 3 installed' as result;
