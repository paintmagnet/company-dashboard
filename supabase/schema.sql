-- Dashboard storage on Supabase. Applied on every deploy; safe to re-run.
-- Every record lives in one table as a JSON document, keyed by table name
-- (the code in /convex reads and writes it through backend/runtime/db.ts).
create table if not exists public.docs (
  id  text primary key,
  tbl text not null,
  ct  double precision not null,
  doc jsonb not null
);
create index if not exists docs_tbl on public.docs (tbl);
create index if not exists docs_doc on public.docs using gin (doc jsonb_path_ops);
-- Only the backend (database owner role) reads docs: no policies = no client access.
alter table public.docs enable row level security;
revoke all on public.docs from anon, authenticated;

-- One row per table that changed, so open dashboards know to refresh (Realtime).
create table if not exists public.doc_changes (
  tbl text primary key,
  at  timestamptz not null default now()
);
alter table public.doc_changes enable row level security;
drop policy if exists "signed-in users see change pings" on public.doc_changes;
create policy "signed-in users see change pings" on public.doc_changes for select to authenticated using (true);
grant select on public.doc_changes to authenticated;

create or replace function public.bump_changes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into doc_changes (tbl, at) select distinct tbl, now() from old_rows on conflict (tbl) do update set at = excluded.at;
  else
    insert into doc_changes (tbl, at) select distinct tbl, now() from new_rows on conflict (tbl) do update set at = excluded.at;
  end if;
  return null;
end $$;

drop trigger if exists docs_ins on public.docs;
drop trigger if exists docs_upd on public.docs;
drop trigger if exists docs_del on public.docs;
create trigger docs_ins after insert on public.docs referencing new table as new_rows for each statement execute function public.bump_changes();
create trigger docs_upd after update on public.docs referencing new table as new_rows for each statement execute function public.bump_changes();
create trigger docs_del after delete on public.docs referencing old table as old_rows for each statement execute function public.bump_changes();

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'doc_changes') then
    alter publication supabase_realtime add table public.doc_changes;
  end if;
end $$;

create extension if not exists pg_cron;
create extension if not exists pg_net;
