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

-- ---------- KYC, payments, hold list, audit ----------

alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('owner','manager','counter','field','accountant'));

-- Photos of the customer and their ID. Kept in the database so nothing is reachable by a public link.
create table if not exists files (
  id serial primary key,
  ticket_id integer not null references tickets(id),
  kind text not null check (kind in ('id_image','customer_photo')),
  mime text not null,
  data bytea not null,
  size integer not null,
  sha256 text not null,
  retain_until date not null,
  uploaded_by integer references users(id),
  created_at timestamptz not null default now()
);

create table if not exists ticket_kyc (
  ticket_id integer primary key references tickets(id) on delete cascade,
  legal_name text not null,
  dob date not null,
  address text not null,
  id_type text not null check (id_type in ('pan','form60','passport','driving_licence','voter_id')),
  id_number text not null,
  aadhaar_last4 text check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),
  aadhaar_consent boolean not null default false,
  data_consent boolean not null default false,
  id_file integer references files(id),
  photo_file integer references files(id),
  verified_by integer references users(id),
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  -- A full Aadhaar number must never be stored.
  check (regexp_replace(id_number, '[^0-9A-Za-z]', '', 'g') !~ '^[0-9]{12}$')
);

-- Money paid out against a signed ticket. Rows are only ever added; a wrong one is marked reversed.
create table if not exists payments (
  id serial primary key,
  ticket_id integer not null references tickets(id),
  mode text not null check (mode in ('cash','upi','imps','neft','rtgs')),
  amount integer not null check (amount > 0),
  holder_name text,
  account_no text,
  ifsc text,
  upi_id text,
  utr text unique,
  name_matched boolean not null default true,
  exception_reason text,
  phone_key text not null,
  id_key text,
  paid_by integer not null references users(id),
  paid_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by integer references users(id),
  reverse_reason text,
  check (mode = 'cash' or utr is not null)
);
create index if not exists payments_ticket on payments (ticket_id);
create index if not exists payments_phone on payments (phone_key, paid_at);

create table if not exists hold_list (
  id serial primary key,
  name text not null default '',
  phone text not null default '',
  id_number text not null default '',
  account_no text not null default '',
  source text not null check (source in ('police','internal')),
  note text not null,
  active boolean not null default true,
  added_by integer references users(id),
  added_at timestamptz not null default now()
);

-- Actions that are not about one ticket: settings, staff, ID views, exports, hold list.
create table if not exists audit_log (
  id serial primary key,
  user_id integer references users(id),
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

alter table tickets add column if not exists flags jsonb not null default '[]';
alter table tickets add column if not exists flag_note text;
alter table tickets add column if not exists flags_reviewed_by integer references users(id);
alter table tickets add column if not exists flags_review_note text;
alter table tickets add column if not exists variance_approved_by integer references users(id);
alter table tickets add column if not exists variance_note text;

create or replace function gd_payment_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payments cannot be deleted';
  end if;
  if old.reversed_at is not null
     or new.reversed_at is null
     or (to_jsonb(new) - 'reversed_at' - 'reversed_by' - 'reverse_reason')
        is distinct from (to_jsonb(old) - 'reversed_at' - 'reversed_by' - 'reverse_reason') then
    raise exception 'A recorded payment can only be marked as reversed';
  end if;
  return new;
end $$;

create or replace function gd_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'This record cannot be changed or deleted';
end $$;

drop trigger if exists payments_frozen on payments;
create trigger payments_frozen before update or delete on payments
  for each row execute function gd_payment_frozen();

drop trigger if exists audit_frozen on audit_log;
create trigger audit_frozen before update or delete on audit_log
  for each row execute function gd_append_only();

drop trigger if exists files_frozen on files;
create trigger files_frozen before update or delete on files
  for each row execute function gd_append_only();

-- ---------- scales, XRF machines, item photos, custody ----------

alter table files drop constraint if exists files_kind_check;
alter table files add constraint files_kind_check check (kind in ('id_image','customer_photo','item_photo','visit_selfie'));

create table if not exists devices (
  id serial primary key,
  kind text not null check (kind in ('scale','xrf')),
  label text not null,
  accuracy_class text check (accuracy_class in ('I','II')),
  certificate_no text,
  verified_on date,
  valid_until date,
  location text check (location in ('shop','portable')),
  last_check_on date,
  check_passed boolean,
  active boolean not null default true,
  added_by integer references users(id),
  created_at timestamptz not null default now()
);

alter table ticket_items add column if not exists weigh_2 numeric(10,3);
alter table ticket_items add column if not exists scale_id integer references devices(id);
alter table ticket_items add column if not exists xrf_id integer references devices(id);
alter table ticket_items add column if not exists readings jsonb;
alter table ticket_items add column if not exists photo_file integer references files(id);

-- Who held the gold and when, from sealing the bag to the melt and back. Rows are only ever added.
create table if not exists custody_events (
  id serial primary key,
  ticket_id integer not null references tickets(id),
  type text not null check (type in ('sealed','to_melter','melted','returned','stored')),
  bag_id text,
  note text not null default '',
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
create index if not exists custody_ticket on custody_events (ticket_id, id);

drop trigger if exists custody_frozen on custody_events;
create trigger custody_frozen before update or delete on custody_events
  for each row execute function gd_append_only();

-- ---------- Phase 2: lots, invoices, disputes ----------

alter table payments drop constraint if exists payments_mode_check;
alter table payments add constraint payments_mode_check check (mode in ('cash','upi','imps','neft','rtgs','exchange'));

-- A lot is the melted gold from several paid tickets, sent to one refiner or buyer.
create table if not exists lots (
  id serial primary key,
  number text unique,
  status text not null default 'open' check (status in ('open','dispatched','settled')),
  dispatch_to text,
  refiner_gstin text,
  dispatch_date date,
  credited_fine numeric(12,3),
  sale_value numeric(14,2),
  gst_amount numeric(14,2),
  charges numeric(14,2) not null default 0,
  other_costs numeric(14,2) not null default 0,
  payment_date date,
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

-- ticket_id is the key, so a ticket can sit in one lot only.
create table if not exists lot_tickets (
  ticket_id integer primary key references tickets(id),
  lot_id integer not null references lots(id),
  fine numeric(12,3) not null check (fine > 0),
  payout integer not null,
  added_by integer not null references users(id),
  added_at timestamptz not null default now()
);
create index if not exists lot_tickets_lot on lot_tickets (lot_id);

create or replace function gd_lot_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'open' then raise exception 'Lot % cannot be deleted', old.number; end if;
    return old;
  end if;
  if old.status = 'settled' then
    raise exception 'Lot % is settled and can no longer be changed', old.number;
  end if;
  return new;
end $$;

create or replace function gd_lot_tickets_frozen() returns trigger language plpgsql as $$
declare st text;
begin
  if tg_op = 'UPDATE' then raise exception 'Lot contents cannot be edited'; end if;
  select status into st from lots where id = coalesce(new.lot_id, old.lot_id);
  if st <> 'open' then
    raise exception 'Tickets can only be added to or removed from an open lot';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists lots_frozen on lots;
create trigger lots_frozen before update or delete on lots
  for each row execute function gd_lot_frozen();
drop trigger if exists lot_tickets_frozen on lot_tickets;
create trigger lot_tickets_frozen before insert or update or delete on lot_tickets
  for each row execute function gd_lot_tickets_frozen();

create table if not exists invoices (
  id serial primary key,
  number text unique not null,
  type text not null check (type in ('bullion_sale','exchange')),
  lot_id integer references lots(id),
  ticket_id integer references tickets(id),
  buyer_name text not null,
  buyer_gstin text,
  buyer_address text,
  description text not null,
  hsn text not null,
  weight numeric(12,3),
  gst_rate numeric(5,2) not null,
  taxable numeric(14,2) not null check (taxable > 0),
  cgst numeric(14,2) not null default 0,
  sgst numeric(14,2) not null default 0,
  igst numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  old_gold_credit integer not null default 0,
  payable numeric(14,2) not null,
  payment_id integer references payments(id),
  seller jsonb not null,
  status text not null default 'issued' check (status in ('issued','cancelled')),
  cancel_reason text,
  cancelled_by integer references users(id),
  cancelled_at timestamptz,
  created_by integer not null references users(id),
  created_at timestamptz not null default now(),
  check ((type = 'bullion_sale') = (lot_id is not null)),
  check ((type = 'exchange') = (ticket_id is not null))
);
create unique index if not exists invoices_one_per_lot on invoices (lot_id) where status = 'issued';

create or replace function gd_invoice_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Invoices cannot be deleted'; end if;
  if old.status = 'cancelled' or new.status <> 'cancelled'
     or (to_jsonb(new) - 'status' - 'cancel_reason' - 'cancelled_by' - 'cancelled_at')
        is distinct from (to_jsonb(old) - 'status' - 'cancel_reason' - 'cancelled_by' - 'cancelled_at') then
    raise exception 'An issued invoice can only be cancelled';
  end if;
  return new;
end $$;
drop trigger if exists invoices_frozen on invoices;
create trigger invoices_frozen before update or delete on invoices
  for each row execute function gd_invoice_frozen();

create table if not exists disputes (
  id serial primary key,
  ticket_id integer not null references tickets(id),
  type text not null check (type in ('refused_after_melt','disputed_result')),
  reason text not null,
  sample_id text,
  sample_until date,
  reassay_centre text,
  reassay_requested_on date,
  reassay_purity numeric(5,2) check (reassay_purity > 0 and reassay_purity <= 100),
  cost_bearer text check (cost_bearer in ('customer','shop','split')),
  resolution text check (resolution in ('returned','renegotiated','upheld')),
  resolution_note text,
  return_signature text,
  opened_by integer not null references users(id),
  opened_at timestamptz not null default now(),
  resolved_by integer references users(id),
  resolved_at timestamptz,
  check (type <> 'disputed_result' or sample_id is not null)
);
create unique index if not exists disputes_one_open on disputes (ticket_id) where resolution is null;

create or replace function gd_dispute_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Disputes cannot be deleted'; end if;
  if old.resolution is not null then raise exception 'A resolved dispute can no longer be changed'; end if;
  return new;
end $$;
drop trigger if exists disputes_frozen on disputes;
create trigger disputes_frozen before update or delete on disputes
  for each row execute function gd_dispute_frozen();

-- The owner's private log of transactions looked at as suspicious.
create table if not exists str_log (
  id serial primary key,
  ticket_number text,
  note text not null,
  decision text not null check (decision in ('watch','reported','cleared')),
  user_id integer not null references users(id),
  created_at timestamptz not null default now()
);
drop trigger if exists str_frozen on str_log;
create trigger str_frozen before update or delete on str_log
  for each row execute function gd_append_only();

-- ---------- Phase 2, second part: doorstep visits, rate holds, extra tests, melting charge ----------

alter table files drop constraint if exists files_kind_check;
alter table files add constraint files_kind_check check (kind in ('id_image','customer_photo','item_photo','visit_selfie'));

-- A doorstep visit starts with where the agent is and a photo of the agent with the customer.
alter table tickets add column if not exists visit_started_at timestamptz;
alter table tickets add column if not exists visit_lat double precision;
alter table tickets add column if not exists visit_lng double precision;
alter table tickets add column if not exists visit_accuracy double precision;
alter table tickets add column if not exists visit_no_location text;
alter table tickets add column if not exists visit_selfie integer references files(id);

-- A rate hold keeps one published set of rates for a draft ticket until hold_until.
alter table tickets add column if not exists hold_snapshot_id integer references rate_snapshots(id);
alter table tickets add column if not exists hold_until timestamptz;
alter table tickets add column if not exists hold_by integer references users(id);

-- The melting charge the customer agreed to when accepting the estimate. Null or 0: no charge was agreed.
alter table tickets add column if not exists melt_fee integer;

-- Density and cut tests on an item, for high-value pieces.
alter table ticket_items add column if not exists extra_tests jsonb;

alter table disputes add column if not exists fee_charged integer not null default 0;
alter table disputes add column if not exists fee_mode text;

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
  if old.visit_started_at is not null and (
       new.visit_started_at is distinct from old.visit_started_at
       or new.visit_lat is distinct from old.visit_lat
       or new.visit_lng is distinct from old.visit_lng
       or new.visit_selfie is distinct from old.visit_selfie) then
    raise exception 'The start of the visit on ticket % cannot be changed', old.number;
  end if;
  if old.status = 'melting' and (
       new.status not in ('melting','signed','declined')
       or new.estimate_total is distinct from old.estimate_total
       or new.estimate_signature is distinct from old.estimate_signature
       or new.estimate_at is distinct from old.estimate_at
       or new.snapshot_id is distinct from old.snapshot_id
       or new.melt_fee is distinct from old.melt_fee
       or new.customer_name is distinct from old.customer_name
       or new.phone is distinct from old.phone) then
    raise exception 'The accepted estimate on ticket % cannot be changed', old.number;
  end if;
  return new;
end $$;

-- Purchase vouchers are numbered in their own series, restarting each financial year (April to March).
create table if not exists vouchers (
  ticket_id integer primary key references tickets(id),
  fy text not null,
  seq integer not null,
  number text not null unique,
  created_at timestamptz not null default now(),
  unique (fy, seq)
);
drop trigger if exists vouchers_frozen on vouchers;

-- Tickets signed before voucher numbers existed get one, in the order they were signed.
insert into vouchers (ticket_id, fy, seq, number)
select x.id, x.fy, x.base + x.rn, 'PV/' || x.fy || '/' || lpad((x.base + x.rn)::text, 4, '0')
  from (
    select t.id, f.fy,
           row_number() over (partition by f.fy order by t.signed_at, t.id) as rn,
           coalesce((select max(v.seq) from vouchers v where v.fy = f.fy), 0) as base
      from tickets t
      cross join lateral (
        select lpad((y.start % 100)::text, 2, '0') || '-' || lpad(((y.start + 1) % 100)::text, 2, '0') as fy
          from (select extract(year from (t.signed_at at time zone 'Asia/Kolkata'))::int
                       - case when extract(month from (t.signed_at at time zone 'Asia/Kolkata')) < 4 then 1 else 0 end as start) y
      ) f
     where t.status = 'signed' and t.signed_at is not null
       and not exists (select 1 from vouchers v where v.ticket_id = t.id)
  ) x;

create trigger vouchers_frozen before update or delete on vouchers
  for each row execute function gd_append_only();
`;
