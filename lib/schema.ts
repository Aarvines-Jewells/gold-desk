// Idempotent schema, applied at start-up on both drivers.
export const SCHEMA = `
create table if not exists users (
  id serial primary key,
  email text not null unique,
  name text not null,
  role text not null check (role in ('owner','counter','field','accountant')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

-- Every publish is a new row. Rows are never edited, so a ticket can always
-- show the exact rates it was quoted on.
create table if not exists rate_snapshots (
  id serial primary key,
  config jsonb not null,
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists tickets (
  id serial primary key,
  number text unique,
  status text not null default 'draft',
  customer_name text not null,
  phone text not null,
  source text not null,
  visit_type text not null check (visit_type in ('shop','doorstep')),
  address text,
  snapshot_id integer references rate_snapshots(id),
  total integer,
  signature text,
  signed_at timestamptz,
  verify_code text unique,
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists ticket_items (
  id serial primary key,
  ticket_id integer not null references tickets(id) on delete cascade,
  description text not null,
  gross_weight numeric(10,3) not null check (gross_weight > 0),
  deduct_weight numeric(10,3) not null default 0 check (deduct_weight >= 0),
  purity numeric(5,2) not null check (purity > 0 and purity <= 100),
  purity_source text not null check (purity_source in ('xrf','hallmark','touchstone')),
  calc jsonb,
  payout integer,
  check (deduct_weight < gross_weight)
);

-- Later additions. Every statement is safe to run again on each start.
alter table tickets add column if not exists estimate_total integer;
alter table tickets add column if not exists estimate_signature text;
alter table tickets add column if not exists estimate_at timestamptz;
alter table tickets drop constraint if exists tickets_status_check;
alter table tickets add constraint tickets_status_check
  check (status in ('draft','melting','signed','declined','void'));

-- 'quote' rows are what was weighed and tested at the counter. 'melt' rows are
-- the bars that came out of the melt, and replace the quote for the final payout.
alter table ticket_items add column if not exists stage text not null default 'quote';
alter table ticket_items drop constraint if exists ticket_items_stage_check;
alter table ticket_items add constraint ticket_items_stage_check check (stage in ('quote','melt'));

-- Who did what on a ticket. Rows are only ever added.
create table if not exists ticket_events (
  id serial primary key,
  ticket_id integer not null references tickets(id) on delete cascade,
  user_id integer references users(id),
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ticket_events_ticket on ticket_events (ticket_id, id);

-- A closed ticket and its items are frozen. While a ticket is with the melter,
-- the accepted estimate is frozen and only the melt results can change.
create or replace function gd_ticket_frozen() returns trigger language plpgsql as $$
begin
  if old.status in ('signed','declined','void') then
    raise exception 'Ticket % is % and can no longer be changed', old.number, old.status;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Ticket % cannot be deleted', old.number;
    end if;
    return old;
  end if;
  if old.status = 'melting' and (
       new.status not in ('melting','signed','declined')
       or new.estimate_total is distinct from old.estimate_total
       or new.estimate_signature is distinct from old.estimate_signature
       or new.estimate_at is distinct from old.estimate_at
       or new.snapshot_id is distinct from old.snapshot_id
       or new.customer_name is distinct from old.customer_name
       or new.phone is distinct from old.phone) then
    raise exception 'The accepted estimate on ticket % cannot be changed', old.number;
  end if;
  return new;
end $$;

create or replace function gd_items_frozen() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from tickets where id = coalesce(new.ticket_id, old.ticket_id);
  if st in ('signed','declined','void') then
    raise exception 'Items of a % ticket can no longer be changed', st;
  end if;
  if st = 'melting' and coalesce(new.stage, old.stage) <> 'melt' then
    raise exception 'The accepted estimate can no longer be changed';
  end if;
  if st = 'melting' and tg_op = 'UPDATE' and old.stage <> 'melt' then
    raise exception 'The accepted estimate can no longer be changed';
  end if;
  if st = 'draft' and coalesce(new.stage, old.stage) <> 'quote' then
    raise exception 'Melt results need an accepted estimate first';
  end if;
  return coalesce(new, old);
end $$;

create or replace function gd_events_frozen() returns trigger language plpgsql as $$
begin
  raise exception 'The ticket history cannot be changed';
end $$;

create or replace function gd_snapshot_frozen() returns trigger language plpgsql as $$
begin
  raise exception 'Rate snapshots cannot be changed';
end $$;

drop trigger if exists tickets_frozen on tickets;
create trigger tickets_frozen before update or delete on tickets
  for each row execute function gd_ticket_frozen();

drop trigger if exists items_frozen on ticket_items;
create trigger items_frozen before insert or update or delete on ticket_items
  for each row execute function gd_items_frozen();

drop trigger if exists events_frozen on ticket_events;
create trigger events_frozen before update on ticket_events
  for each row execute function gd_events_frozen();

drop trigger if exists snapshots_frozen on rate_snapshots;
create trigger snapshots_frozen before update or delete on rate_snapshots
  for each row execute function gd_snapshot_frozen();
`;
