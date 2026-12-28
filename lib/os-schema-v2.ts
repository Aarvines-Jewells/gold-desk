// Multi-branch Business OS tables. Additive and safe to run on every start.
// Gold-loan / pledge release is intentionally not in this schema.

export const OS_SCHEMA_V2 = `
-- ---------- roles, multi-store access, sessions, 2FA ----------

alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('owner','manager','counter','field','accountant','area_manager','appraiser','compliance','treasury'));

create table if not exists user_stores (
  user_id integer not null references users(id),
  store_id integer not null references stores(id),
  primary key (user_id, store_id)
);
insert into user_stores (user_id, store_id)
select id, store_id from users where store_id is not null
on conflict do nothing;

alter table users add column if not exists totp_secret text;
alter table users add column if not exists totp_enabled boolean not null default false;
alter table users add column if not exists totp_confirmed_at timestamptz;

create table if not exists sessions (
  id serial primary key,
  user_id integer not null references users(id),
  token_hash text not null unique,
  ip text not null default '',
  user_agent text not null default '',
  store_id integer references stores(id),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by integer references users(id)
);
create index if not exists sessions_user on sessions (user_id, revoked_at);

alter table stores add column if not exists cash_min integer not null default 50000;
alter table stores add column if not exists cash_max integer not null default 500000;
alter table stores add column if not exists ip_allowlist text not null default '';
alter table stores add column if not exists geofence_lat double precision;
alter table stores add column if not exists geofence_lng double precision;
alter table stores add column if not exists geofence_m integer not null default 0;
alter table stores add column if not exists insurance_cap integer not null default 5000000;
alter table stores add column if not exists is_hub boolean not null default false;
alter table stores add column if not exists franchise boolean not null default false;
alter table stores add column if not exists royalty_bps integer not null default 0;
alter table stores add column if not exists hq_rate_guard_bps integer not null default 0;
alter table stores add column if not exists google_review_url text not null default '';
alter table stores add column if not exists lat double precision;
alter table stores add column if not exists lng double precision;

-- ---------- maker-checker ----------

create table if not exists approval_limits (
  id serial primary key,
  role text not null,
  store_id integer references stores(id),
  kind text not null check (kind in ('payout','topup','transfer')),
  max_amount integer not null check (max_amount >= 0),
  unique (role, store_id, kind)
);
create unique index if not exists approval_limits_role_kind_store
  on approval_limits (role, kind, coalesce(store_id, 0));

insert into approval_limits (role, store_id, kind, max_amount)
select v.role, null, v.kind, v.max_amount
  from (values
    ('counter','payout',50000), ('field','payout',50000), ('appraiser','payout',50000),
    ('accountant','payout',50000), ('manager','payout',200000), ('treasury','payout',200000),
    ('area_manager','payout',500000), ('compliance','payout',0), ('owner','payout',2000000000),
    ('counter','topup',0), ('manager','topup',200000), ('treasury','topup',2000000000),
    ('area_manager','topup',500000), ('owner','topup',2000000000),
    ('manager','transfer',200000), ('treasury','transfer',2000000000),
    ('area_manager','transfer',500000), ('owner','transfer',2000000000)
  ) as v(role, kind, max_amount)
 where not exists (select 1 from approval_limits a where a.role = v.role and a.kind = v.kind and a.store_id is null);

create table if not exists approvals (
  id serial primary key,
  kind text not null check (kind in ('payout','topup','transfer')),
  store_id integer references stores(id),
  amount integer not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  maker_id integer not null references users(id),
  checker_id integer references users(id),
  ref_table text not null default '',
  ref_id integer,
  payload jsonb not null default '{}',
  note text not null default '',
  decided_note text not null default '',
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists approvals_pending on approvals (status, store_id, id);

-- ---------- treasury: floats, top-ups, inter-branch transfers ----------

create table if not exists cash_topups (
  id serial primary key,
  number text unique,
  store_id integer not null references stores(id),
  amount integer not null check (amount > 0),
  status text not null default 'requested' check (status in ('requested','approved','rejected','disbursed','cancelled')),
  reason text not null default '',
  requested_by integer not null references users(id),
  approved_by integer references users(id),
  disbursed_by integer references users(id),
  approval_id integer references approvals(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  disbursed_at timestamptz
);

create table if not exists inter_transfers (
  id serial primary key,
  number text unique,
  kind text not null check (kind in ('cash','gold')),
  from_store integer not null references stores(id),
  to_store integer not null references stores(id),
  amount integer not null default 0,
  fine_g numeric(12,3) not null default 0,
  packets integer not null default 0,
  insured_value integer not null default 0,
  status text not null default 'draft' check (status in ('draft','dispatched','in_transit','received','cancelled')),
  runner_name text not null default '',
  note text not null default '',
  dispatched_by integer references users(id),
  received_by integer references users(id),
  verified_amount integer,
  verified_fine numeric(12,3),
  created_by integer not null references users(id),
  created_at timestamptz not null default now(),
  dispatched_at timestamptz,
  received_at timestamptz,
  check (from_store <> to_store)
);

create table if not exists transfer_events (
  id serial primary key,
  transfer_id integer not null references inter_transfers(id),
  type text not null,
  note text not null default '',
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
drop trigger if exists transfer_events_frozen on transfer_events;
create trigger transfer_events_frozen before update or delete on transfer_events
  for each row execute function gd_append_only();

create table if not exists hub_lots (
  id serial primary key,
  number text unique,
  hub_store_id integer not null references stores(id),
  status text not null default 'open' check (status in ('open','in_transit','at_refinery','settled')),
  fine_g numeric(12,3) not null default 0,
  insured_value integer not null default 0,
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists hub_lot_packets (
  hub_lot_id integer not null references hub_lots(id),
  lot_id integer not null references lots(id),
  store_id integer not null references stores(id),
  fine_g numeric(12,3) not null,
  primary key (hub_lot_id, lot_id)
);

create table if not exists transit_manifests (
  id serial primary key,
  number text unique,
  hub_lot_id integer references hub_lots(id),
  transfer_id integer references inter_transfers(id),
  carrier text not null default '',
  runner_name text not null default '',
  vehicle text not null default '',
  insured_value integer not null default 0,
  cap_alert boolean not null default false,
  status text not null default 'planned' check (status in ('planned','in_transit','delivered','cancelled')),
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

-- ---------- KYC / payout verification ----------

alter table ticket_kyc add column if not exists pan_status text not null default '';
alter table ticket_kyc add column if not exists pan_name text not null default '';
alter table ticket_kyc add column if not exists pan_checked_at timestamptz;
alter table ticket_kyc add column if not exists pan_provider text not null default '';

alter table payments add column if not exists penny_status text not null default '';
alter table payments add column if not exists penny_name text not null default '';
alter table payments add column if not exists payout_provider text not null default '';
alter table payments add column if not exists provider_ref text not null default '';

-- payments are frozen except reversal; new verification columns are written at insert time.

-- ---------- identity indexes for watchlist ----------
-- Signed, declined and void tickets are frozen. Backfill phone_key with the
-- trigger off, the same way store_id was filled in, then turn it back on.
-- Normal app writes stay blocked.

alter table tickets add column if not exists phone_key text;
alter table tickets disable trigger tickets_frozen;
do $$
begin
  update tickets set phone_key = right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)
   where phone_key is null or phone_key = '';
  alter table tickets enable trigger tickets_frozen;
exception when others then
  alter table tickets enable trigger tickets_frozen;
  raise;
end $$;
create index if not exists tickets_phone_key on tickets (phone_key);

alter table ticket_kyc add column if not exists id_key text;
update ticket_kyc set id_key = upper(regexp_replace(id_number, '[^A-Za-z0-9]', '', 'g'))
 where id_key is null or id_key = '';
create index if not exists ticket_kyc_id_key on ticket_kyc (id_key);
create index if not exists ticket_kyc_aadhaar4 on ticket_kyc (aadhaar_last4);
create index if not exists hold_list_phone on hold_list (phone);
create index if not exists hold_list_id on hold_list (id_number);

create or replace function gd_ticket_phone_key() returns trigger language plpgsql as $$
begin
  new.phone_key := right(regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g'), 10);
  return new;
end $$;
drop trigger if exists tickets_phone_key on tickets;
create trigger tickets_phone_key before insert or update of phone on tickets
  for each row execute function gd_ticket_phone_key();

create or replace function gd_kyc_id_key() returns trigger language plpgsql as $$
begin
  new.id_key := upper(regexp_replace(coalesce(new.id_number, ''), '[^A-Za-z0-9]', '', 'g'));
  return new;
end $$;
drop trigger if exists ticket_kyc_id_key on ticket_kyc;
create trigger ticket_kyc_id_key before insert or update of id_number on ticket_kyc
  for each row execute function gd_kyc_id_key();

-- ---------- CCTV NVR fields. Signed tickets may still receive a clip reference. ----------

alter table tickets add column if not exists cctv_nvr text;
alter table tickets add column if not exists cctv_clip text;
alter table tickets add column if not exists cctv_from timestamptz;
alter table tickets add column if not exists cctv_to timestamptz;

create or replace function gd_ticket_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Ticket % cannot be deleted', old.number;
    end if;
    return old;
  end if;
  if old.status in ('declined','void') then
    raise exception 'Ticket % is % and can no longer be changed', old.number, old.status;
  end if;
  if old.status = 'signed' then
    if new.status is distinct from old.status
       or (to_jsonb(new) - 'legal_hold' - 'seized_at' - 'lot_hold_until' - 'melt_hold_until' - 'hold_override_reason' - 'hold_override_by'
            - 'cctv_camera' - 'cctv_at' - 'cctv_nvr' - 'cctv_clip' - 'cctv_from' - 'cctv_to' - 'phone_key')
          is distinct from
          (to_jsonb(old) - 'legal_hold' - 'seized_at' - 'lot_hold_until' - 'melt_hold_until' - 'hold_override_reason' - 'hold_override_by'
            - 'cctv_camera' - 'cctv_at' - 'cctv_nvr' - 'cctv_clip' - 'cctv_from' - 'cctv_to' - 'phone_key')
    then
      raise exception 'Ticket % is signed and can no longer be changed', old.number;
    end if;
    return new;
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

-- ---------- ops alerts, bullion feed, hedges ----------

create table if not exists ops_alerts (
  id serial primary key,
  kind text not null,
  store_id integer references stores(id),
  severity text not null default 'warn' check (severity in ('info','warn','alert')),
  title text not null,
  body text not null,
  href text,
  day date not null,
  created_at timestamptz not null default now(),
  unique (kind, store_id, day, title)
);

create table if not exists bullion_ticks (
  id serial primary key,
  source text not null,
  karat integer not null default 24,
  rate numeric(12,2) not null,
  fetched_at timestamptz not null default now(),
  raw jsonb
);

create table if not exists hedge_positions (
  id serial primary key,
  store_id integer references stores(id),
  side text not null check (side in ('short','long')),
  fine_g numeric(12,3) not null check (fine_g > 0),
  rate numeric(12,2) not null,
  counterparty text not null default '',
  trade_on date not null,
  settle_on date,
  status text not null default 'open' check (status in ('open','closed')),
  note text not null default '',
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists digest_runs (
  day date primary key,
  created_at timestamptz not null default now(),
  detail text not null default ''
);

-- ---------- shifts, vault dual custody, scorecards, SOP ----------

create table if not exists shift_handovers (
  id serial primary key,
  store_id integer not null references stores(id),
  day date not null,
  kind text not null check (kind in ('midday','eod_vault')),
  drawer_cash integer not null default 0,
  packet_count integer not null default 0,
  from_user integer not null references users(id),
  to_user integer references users(id),
  from_signed_at timestamptz,
  to_signed_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists staff_targets (
  id serial primary key,
  user_id integer not null references users(id),
  store_id integer references stores(id),
  month date not null,
  gram_target numeric(12,3) not null default 0,
  incentive_per_gram numeric(12,2) not null default 0,
  unique (user_id, month)
);

create table if not exists sop_versions (
  id serial primary key,
  version text not null unique,
  title text not null,
  body text not null,
  published_at timestamptz not null default now(),
  published_by integer references users(id)
);
insert into sop_versions (version, title, body)
select '2026-12', 'Counter and police SOP', 'Follow the in-app What to do page. Same-day melt for ordinary sellers. Flagged tickets wait. Aadhaar last 4 only.'
where not exists (select 1 from sop_versions);

create table if not exists sop_acks (
  user_id integer not null references users(id),
  sop_id integer not null references sop_versions(id),
  acked_at timestamptz not null default now(),
  primary key (user_id, sop_id)
);

-- ---------- queue, referrals, appointments, inbound leads ----------

create table if not exists queue_tokens (
  id serial primary key,
  store_id integer not null references stores(id),
  day date not null,
  token integer not null,
  name text not null default '',
  phone text not null default '',
  status text not null default 'waiting' check (status in ('waiting','serving','done','skipped')),
  ticket_id integer references tickets(id),
  created_at timestamptz not null default now(),
  unique (store_id, day, token)
);

create table if not exists referral_codes (
  id serial primary key,
  code text not null unique,
  partner_name text not null,
  phone text not null default '',
  store_id integer references stores(id),
  commission_bps integer not null default 50,
  active boolean not null default true,
  created_by integer references users(id),
  created_at timestamptz not null default now()
);

create table if not exists referral_ledger (
  id serial primary key,
  code_id integer not null references referral_codes(id),
  ticket_id integer not null references tickets(id),
  payout integer not null,
  commission integer not null,
  status text not null default 'accrued' check (status in ('accrued','paid','void')),
  created_at timestamptz not null default now(),
  unique (ticket_id)
);

alter table tickets add column if not exists referral_code text;
alter table leads add column if not exists referral_code text not null default '';
-- Keep the widened list here as well as in v3. Startup re-runs v2 before v3, so a
-- narrow check would fail once leads already store google_ads, instagram, and the rest.
alter table leads drop constraint if exists leads_channel_check;
alter table leads add constraint leads_channel_check
  check (channel in (
    'walkin','call','whatsapp','doorstep','web','meta','telephony',
    'gmb','google_ads','meta_ads','instagram','website','direct_call','walk_in','referral'
  ));

create table if not exists pincode_routes (
  pincode text primary key,
  store_id integer not null references stores(id)
);

create table if not exists appointments (
  id serial primary key,
  store_id integer not null references stores(id),
  lead_id integer references leads(id),
  name text not null,
  phone text not null,
  slot_at timestamptz not null,
  address text not null default '',
  status text not null default 'booked' check (status in ('booked','done','cancelled')),
  created_by integer references users(id),
  created_at timestamptz not null default now()
);

create table if not exists inbound_lead_log (
  id serial primary key,
  source text not null,
  payload jsonb not null,
  lead_id integer references leads(id),
  created_at timestamptz not null default now()
);
drop trigger if exists inbound_lead_frozen on inbound_lead_log;
create trigger inbound_lead_frozen before update or delete on inbound_lead_log
  for each row execute function gd_append_only();
`;
