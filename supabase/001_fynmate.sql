-- Fynmate | Milestone 1. Run the whole script once in a NEW Supabase project.
-- No sample records. Enable Google in Auth separately and disable other providers.
-- Existing objects are not replaced. On an error the transaction rolls back.
begin;
do $$
begin
  if to_regclass('public.wallets') is not null or to_regclass('public.transactions') is not null
     or to_regprocedure('public.fyn_sync(uuid,jsonb,jsonb)') is not null then
    raise exception 'Fynmate objects already exist. Stop and check the project before continuing.';
  end if;
end;
$$;

-- One wallet per account in this milestone. Balance is derived from active entries.
create table public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 48),
  opening bigint not null check (opening between 0 and 999999999999)
);
create table public.transactions (
  user_id uuid not null references public.wallets(user_id) on delete cascade,
  id uuid not null,
  kind text not null check(kind in ('in','out')),
  amount bigint not null check(amount between 1 and 999999999999),
  category text not null check(length(trim(category)) between 1 and 48),
  note text not null check(length(note)<=120),
  day date not null check(isfinite(day) and day >= date '0001-01-01' and day <= (now() at time zone 'Pacific/Kiritimati')::date),
  created bigint not null check(created between 1 and 8640000000000000),
  voided boolean not null default false,
  primary key(user_id,id)
);
alter table public.wallets enable row level security;
alter table public.transactions enable row level security;
revoke all on public.wallets, public.transactions from public, anon, authenticated;
grant select,insert on public.wallets,public.transactions to authenticated;
grant update(voided) on public.transactions to authenticated;
-- These restrictions also cover direct Data API calls outside the sync function.
create policy google_wallet on public.wallets as restrictive for all to authenticated
  using ((select auth.jwt()->'app_metadata'->>'provider') = 'google');
create policy google_transaction on public.transactions as restrictive for all to authenticated
  using ((select auth.jwt()->'app_metadata'->>'provider') = 'google');
create policy wallet_owner on public.wallets to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy read_own on public.transactions for select to authenticated using(user_id=(select auth.uid()));
create policy add_own on public.transactions for insert to authenticated with check(user_id=(select auth.uid()));
create policy undo_own on public.transactions for update to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and voided);

-- The caller cannot choose the owner. Duplicate posts are harmless and a
-- cancellation always wins, even if the original insert arrives late.
create function public.fyn_sync(owner_id uuid, initial_wallet jsonb, changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare who uuid := auth.uid(); item jsonb;
begin
  if who is null or who is distinct from owner_id or
    coalesce(auth.jwt()->'app_metadata'->>'provider','') <> 'google' then
    raise exception 'Google account required';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Expected an array of transactions';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));
  if initial_wallet is not null then
    insert into public.wallets values(who,initial_wallet->>'name',(initial_wallet->>'opening')::bigint)
      on conflict do nothing;
  end if;
  for item in select value from jsonb_array_elements(changes) loop
    insert into public.transactions(user_id,id,kind,amount,category,note,day,created,voided)
    values(who,(item->>'id')::uuid,item->>'kind',(item->>'amount')::bigint,item->>'category',
      item->>'note',(item->>'day')::date,(item->>'created')::bigint,(item->>'voided')::boolean)
    on conflict do nothing;
    if (item->>'voided')::boolean then
      update public.transactions set voided=true where user_id=who and id=(item->>'id')::uuid;
    end if;
  end loop;
  return jsonb_build_object(
    'wallet',(select to_jsonb(w)-'user_id' from public.wallets w where w.user_id=who),
    'entries',coalesce((select jsonb_agg(to_jsonb(t)-'user_id') from public.transactions t where t.user_id=who),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.fyn_sync(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.fyn_sync(uuid,jsonb,jsonb) to authenticated;

-- Check installation before commit. No user records are read or written here.
do $$
declare target regclass;
begin
  foreach target in array array['public.wallets'::regclass,'public.transactions'::regclass] loop
    if not (select relrowsecurity from pg_class where oid=target)
       or has_table_privilege('anon',target,'SELECT, INSERT, UPDATE, DELETE')
       or has_table_privilege('authenticated',target,'UPDATE, DELETE')
       or not has_table_privilege('authenticated',target,'SELECT')
       or not has_table_privilege('authenticated',target,'INSERT') then
      raise exception 'Check access permissions for %',target;
    end if;
  end loop;
  if not has_column_privilege('authenticated','public.transactions','voided','UPDATE')
     or has_function_privilege('anon','public.fyn_sync(uuid,jsonb,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.fyn_sync(uuid,jsonb,jsonb)','EXECUTE') then
    raise exception 'Check Fynmate sync and Undo permissions';
  end if;
end;
$$;
commit;

select 'Fynmate setup complete' as result, 'wallets, transactions' as tables_created,
       'Enabled on both tables' as row_level_security, 'fyn_sync' as sync_function;
