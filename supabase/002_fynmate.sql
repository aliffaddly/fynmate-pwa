-- Run once in the existing Milestone 1 project, AFTER all devices have synced.
-- Stop using v1 on every device first. No original tables or records are changed.
begin;
do $$
begin
  if to_regclass('public.wallets') is null or to_regclass('public.transactions') is null then
    raise exception 'Install Milestone 1 first';
  end if;
  if to_regclass('public.fyn_wallets') is not null then
    raise exception 'Milestone 2 is already installed. Do not rerun this migration.';
  end if;
end;
$$;

create table public.fyn_wallets (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check(length(id) between 1 and 64),
  name text not null check(length(btrim(name)) between 1 and 48),
  type text not null check(type in ('cash','bank','digital')),
  opening bigint not null check(opening between 0 and 999999999999),
  archived boolean not null default false,
  primary key(user_id,id)
);
create table public.fyn_categories (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check(length(id) between 1 and 64),
  kind text not null check(kind in ('in','out')),
  name text not null check(length(btrim(name)) between 1 and 48),
  glyph text not null check(glyph in ('Coffee','Bus','ShoppingBag','Heart','Tag','BriefcaseBusiness','Gift','BookOpen','Music','Plane','Gamepad2','Bike')),
  color text not null check(color ~ '^#[0-9a-f]{6}$'),
  archived boolean not null default false,
  primary key(user_id,id), unique(user_id,id,kind)
);
create table public.fyn_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  kind text not null check(kind in ('in','out','move')),
  amount bigint not null check(amount between 1 and 999999999999),
  wallet text not null, destination text, category text,
  note text not null check(length(note)<=120),
  day date not null check(isfinite(day) and day >= date '0001-01-01' and day <= (now() at time zone 'Pacific/Kiritimati')::date),
  created bigint not null check(created between 1 and 8640000000000000),
  voided boolean not null default false,
  primary key(user_id,id),
  foreign key(user_id,wallet) references public.fyn_wallets(user_id,id),
  foreign key(user_id,destination) references public.fyn_wallets(user_id,id),
  foreign key(user_id,category,kind) references public.fyn_categories(user_id,id,kind),
  check ((kind='move' and destination is not null and destination<>wallet and category is null)
      or (kind<>'move' and destination is null and category is not null))
);
create table public.fyn_budgets (
  user_id uuid not null references auth.users(id) on delete cascade,
  month text not null check(month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and left(month,4)<>'0000'),
  category text not null, kind text not null default 'out' check(kind='out'),
  ceiling bigint not null check(ceiling between 1 and 999999999999),
  removed boolean not null default false,
  primary key(user_id,month,category),
  foreign key(user_id,category,kind) references public.fyn_categories(user_id,id,kind)
);
-- Record successful operation IDs so a retry never replays an older edit.
create table public.fyn_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  op uuid not null, primary key(user_id,op)
);
do $$
declare t text;
begin
  foreach t in array array['fyn_wallets','fyn_categories','fyn_entries','fyn_budgets','fyn_receipts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert on public.%I to authenticated',t);
    execute format('create policy own_google on public.%I for all to authenticated using
      (user_id=(select auth.uid()) and (select auth.jwt()->''app_metadata''->>''provider'')=''google'')',t);
  end loop;
end;
$$;
grant update(name,type,opening,archived) on public.fyn_wallets to authenticated;
grant update(name,glyph,color,archived) on public.fyn_categories to authenticated;
grant update(amount,wallet,destination,category,note,day,voided) on public.fyn_entries to authenticated;
grant update(ceiling,removed) on public.fyn_budgets to authenticated;

create function public.fyn_sync_v2(owner_id uuid,changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare who uuid := auth.uid(); action jsonb; v jsonb;
begin
  if who is null or who is distinct from owner_id or
    coalesce(auth.jwt()->'app_metadata'->>'provider','') <> 'google' then
    raise exception 'Google account required';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' then raise exception 'Invalid batch'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));

  -- Seed stable category IDs and import v1 only once, on this account's first v2 request.
  if not exists(select 1 from public.fyn_categories where user_id=who) then
    insert into public.fyn_categories(user_id,id,kind,name,glyph,color)
      select who,k||':'||n,k,n,g,c from (values
        ('out','Makanan & Minuman','Coffee','#cefa53'),('out','Transportasi','Bus','#c3adff'),
        ('out','Belanja','ShoppingBag','#ffa695'),('out','Kesehatan','Heart','#9ae1f5'),
        ('out','Lainnya','Tag','#ffd263'),('in','Gaji','BriefcaseBusiness','#a3e7c3'),
        ('in','Freelance','BriefcaseBusiness','#cefa53'),('in','Hadiah','Gift','#c3adff'),('in','Lainnya','Tag','#ffa695')
      ) as seed(k,n,g,c);
    insert into public.fyn_wallets(user_id,id,name,type,opening)
      select who,'main',name,'cash',opening from public.wallets where user_id=who;
    insert into public.fyn_categories(user_id,id,kind,name,glyph,color)
      select distinct who,kind||':'||category,kind,category,'Tag','#cefa53' from public.transactions where user_id=who on conflict do nothing;
    insert into public.fyn_entries(user_id,id,kind,amount,wallet,category,note,day,created,voided)
      select who,id,kind,amount,'main',kind||':'||category, note,day,created,voided from public.transactions where user_id=who;
  end if;

  for action in select value from jsonb_array_elements(changes) loop
    insert into public.fyn_receipts values(who,(action->>'op')::uuid) on conflict do nothing;
    if not found then continue; end if;
    v:=action->'value';
    case action->>'table'
    when 'wallets' then
      insert into public.fyn_wallets(user_id,id,name,type,opening,archived)
        values(who,v->>'id',v->>'name',v->>'type',(v->>'opening')::bigint,(v->>'archived')::boolean)
        on conflict(user_id,id) do update set name=excluded.name,type=excluded.type,opening=excluded.opening,archived=excluded.archived;
    when 'categories' then
      insert into public.fyn_categories(user_id,id,kind,name,glyph,color,archived)
        values(who,v->>'id',v->>'kind',v->>'name',v->>'glyph',v->>'color',(v->>'archived')::boolean)
        on conflict(user_id,id) do update set name=excluded.name,glyph=excluded.glyph,color=excluded.color,archived=excluded.archived;
    when 'budgets' then
      insert into public.fyn_budgets(user_id,month,category,ceiling,removed)
        values(who,v->>'month',v->>'category',(v->>'limit')::bigint,(v->>'removed')::boolean)
        on conflict(user_id,month,category) do update set ceiling=excluded.ceiling,removed=excluded.removed;
    when 'entries' then
      insert into public.fyn_entries as existing_entry(user_id,id,kind,amount,wallet,destination,category,note,day,created,voided)
        values(who,(v->>'id')::uuid,v->>'kind',(v->>'amount')::bigint,v->>'wallet',nullif(v->>'to',''),nullif(v->>'category',''),
               v->>'note',(v->>'day')::date,(v->>'created')::bigint,(v->>'voided')::boolean)
        on conflict(user_id,id) do update set amount=excluded.amount,wallet=excluded.wallet,destination=excluded.destination,
          category=excluded.category,note=excluded.note,day=excluded.day,voided=excluded.voided
        where not existing_entry.voided and existing_entry.kind=excluded.kind;
    else raise exception 'Invalid operation';
    end case;
  end loop;
  return jsonb_build_object(
    'wallets',coalesce((select jsonb_agg(to_jsonb(w)-'user_id' order by (id='main') desc,name,id) from public.fyn_wallets w where user_id=who),'[]'),
    'categories',coalesce((select jsonb_agg(to_jsonb(c)-'user_id' order by (id='out:Makanan & Minuman') desc,(id='in:Gaji') desc,name,id) from public.fyn_categories c where user_id=who),'[]'),
    'budgets',coalesce((select jsonb_agg(jsonb_build_object('id',month||':'||category,'month',month,'category',category,'limit',ceiling,'removed',removed) order by month,category) from public.fyn_budgets where user_id=who),'[]'),
    'entries',coalesce((select jsonb_agg((to_jsonb(e)-'user_id'-'destination')||jsonb_build_object('to',coalesce(destination,''),'category',coalesce(category,'')) order by created desc,id) from public.fyn_entries e where user_id=who),'[]')
  );
end;
$$;
revoke all on function public.fyn_sync_v2(uuid,jsonb) from public,anon;
grant execute on function public.fyn_sync_v2(uuid,jsonb) to authenticated;

-- Installation checks are metadata-only. Fail before commit if permissions differ.
do $$
declare t regclass;
begin
  foreach t in array array['public.fyn_wallets'::regclass,'public.fyn_categories'::regclass,
    'public.fyn_entries'::regclass,'public.fyn_budgets'::regclass,'public.fyn_receipts'::regclass] loop
    if not (select relrowsecurity from pg_class where oid=t)
       or not exists(select 1 from pg_policy where polrelid=t and polname='own_google')
       or has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated',t,'UPDATE,DELETE')
       or not has_table_privilege('authenticated',t,'SELECT')
       or not has_table_privilege('authenticated',t,'INSERT') then
      raise exception 'Check access rules for %',t;
    end if;
  end loop;
  if has_function_privilege('anon','public.fyn_sync_v2(uuid,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.fyn_sync_v2(uuid,jsonb)','EXECUTE') then
    raise exception 'Check Fynmate 2 sync access';
  end if;
end;
$$;
notify pgrst,'reload schema';
commit;
select 'Fynmate 2 installed' as result, count(*) as protected_tables from pg_class
  where relnamespace='public'::regnamespace and relname in ('fyn_wallets','fyn_categories','fyn_entries','fyn_budgets','fyn_receipts') and relrowsecurity;
