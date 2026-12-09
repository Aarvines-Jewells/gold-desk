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
  status text not null default 'draft' check (status in ('draft','signed','declined')),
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

-- Once a customer has signed (or declined), the ticket and its items are frozen.
create or replace function gd_ticket_frozen() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' then
    raise exception 'Ticket % is % and can no longer be changed', old.number, old.status;
  end if;
  return new;
end $$;

create or replace function gd_items_frozen() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from tickets where id = coalesce(new.ticket_id, old.ticket_id);
  if st is not null and st <> 'draft' then
    raise exception 'Items of a % ticket can no longer be changed', st;
  end if;
  return coalesce(new, old);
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

drop trigger if exists snapshots_frozen on rate_snapshots;
create trigger snapshots_frozen before update or delete on rate_snapshots
  for each row execute function gd_snapshot_frozen();
`;
