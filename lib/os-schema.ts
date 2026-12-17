// Additive business-OS tables. Safe to run on every start. Existing rows are
// attached to the Gurugram store. Frozen rows are updated with the trigger off,
// then the trigger is turned back on. Nothing is deleted.

export const OS_SCHEMA = `
create table if not exists stores (
  id serial primary key,
  code text not null unique,
  name text not null,
  legal_name text not null default '',
  gstin text,
  address text not null default '',
  city text not null default '',
  state_code text not null default '06',
  pincode text not null default '',
  phone text not null default '',
  opening_cash integer not null default 0,
  voucher_prefix text not null default 'PV',
  active boolean not null default true,
  is_test boolean not null default false,
  launched_at timestamptz not null default now(),
  launched_by integer references users(id)
);

insert into stores (code, name, legal_name, city, state_code, voucher_prefix)
select 'GGN', 'Aarvines Jewells — Gurugram', 'Aarvines Jewells Pvt Ltd', 'Gurugram', '06', 'PV'
where not exists (select 1 from stores where code = 'GGN');

alter table users add column if not exists store_id integer references stores(id);
alter table users add column if not exists phone text not null default '';
alter table users add column if not exists duty text not null default '';

alter table tickets add column if not exists store_id integer references stores(id);
alter table tickets add column if not exists utm_source text not null default '';
alter table tickets add column if not exists utm_medium text not null default '';
alter table tickets add column if not exists utm_campaign text not null default '';
alter table tickets add column if not exists pincode text not null default '';
alter table tickets add column if not exists sell_reason text not null default '';
alter table tickets add column if not exists marketing_consent boolean not null default false;

alter table rate_snapshots add column if not exists store_id integer references stores(id);
alter table lots add column if not exists store_id integer references stores(id);
alter table devices add column if not exists store_id integer references stores(id);
alter table vouchers add column if not exists store_id integer references stores(id);
alter table invoices add column if not exists store_id integer references stores(id);
alter table payments add column if not exists store_id integer references stores(id);

alter table ticket_kyc add column if not exists form97_file integer references files(id);

alter table files drop constraint if exists files_kind_check;
alter table files add constraint files_kind_check
  check (kind in ('id_image','customer_photo','item_photo','visit_selfie','form97','receipt','handover'));
alter table files alter column ticket_id drop not null;

alter table custody_events drop constraint if exists custody_events_type_check;
alter table custody_events add constraint custody_events_type_check
  check (type in ('sealed','to_melter','melted','returned','stored','note'));

create or replace function gd_assign_default_store() returns void language plpgsql as $$
declare sid int;
begin
  select id into sid from stores where code = 'GGN' order by id limit 1;
  if sid is null then return; end if;
  update users set store_id = sid where store_id is null;
  update devices set store_id = sid where store_id is null;

  if exists (select 1 from tickets where store_id is null) then
    alter table tickets disable trigger tickets_frozen;
    begin
      update tickets set store_id = sid where store_id is null;
      alter table tickets enable trigger tickets_frozen;
    exception when others then
      alter table tickets enable trigger tickets_frozen;
      raise;
    end;
  end if;

  if exists (select 1 from rate_snapshots where store_id is null) then
    alter table rate_snapshots disable trigger snapshots_frozen;
    begin
      update rate_snapshots set store_id = sid where store_id is null;
      alter table rate_snapshots enable trigger snapshots_frozen;
    exception when others then
      alter table rate_snapshots enable trigger snapshots_frozen;
      raise;
    end;
  end if;

  if exists (select 1 from lots where store_id is null) then
    alter table lots disable trigger lots_frozen;
    begin
      update lots set store_id = sid where store_id is null;
      alter table lots enable trigger lots_frozen;
    exception when others then
      alter table lots enable trigger lots_frozen;
      raise;
    end;
  end if;

  if exists (select 1 from vouchers where store_id is null) then
    alter table vouchers disable trigger vouchers_frozen;
    begin
      update vouchers set store_id = sid where store_id is null;
      alter table vouchers enable trigger vouchers_frozen;
    exception when others then
      alter table vouchers enable trigger vouchers_frozen;
      raise;
    end;
  end if;

  if exists (select 1 from payments where store_id is null) then
    alter table payments disable trigger payments_frozen;
    begin
      update payments p set store_id = t.store_id from tickets t where p.ticket_id = t.id and p.store_id is null;
      alter table payments enable trigger payments_frozen;
    exception when others then
      alter table payments enable trigger payments_frozen;
      raise;
    end;
  end if;

  if exists (select 1 from invoices where store_id is null) then
    alter table invoices disable trigger invoices_frozen;
    begin
      update invoices i set store_id = coalesce(l.store_id, t.store_id, sid)
        from invoices i2
        left join lots l on l.id = i2.lot_id
        left join tickets t on t.id = i2.ticket_id
       where i.id = i2.id and i.store_id is null;
      alter table invoices enable trigger invoices_frozen;
    exception when others then
      alter table invoices enable trigger invoices_frozen;
      raise;
    end;
  end if;
end $$;

select gd_assign_default_store();

alter table vouchers drop constraint if exists vouchers_fy_seq_key;
create unique index if not exists vouchers_store_fy_seq on vouchers (store_id, fy, seq);
create index if not exists tickets_store on tickets (store_id);
create index if not exists lots_store on lots (store_id);

create table if not exists partners (
  id serial primary key,
  kind text not null check (kind in ('refiner','dealer')),
  name text not null,
  gstin text,
  address text not null default '',
  state_code text not null default '06',
  phone text not null default '',
  email text not null default '',
  bank_name text not null default '',
  account_no text not null default '',
  ifsc text not null default '',
  terms text not null default '',
  preferred boolean not null default false,
  active boolean not null default true,
  created_by integer references users(id),
  created_at timestamptz not null default now()
);

alter table lots add column if not exists partner_id integer references partners(id);

create table if not exists dispatches (
  id serial primary key,
  number text unique,
  store_id integer not null references stores(id),
  partner_id integer references partners(id),
  status text not null default 'planned' check (status in ('planned','collected','delivered','cancelled')),
  assigned_to integer references users(id),
  pickup_date date not null,
  note text not null default '',
  created_by integer references users(id),
  created_at timestamptz not null default now()
);
create index if not exists dispatches_day on dispatches (pickup_date, store_id);

create table if not exists dispatch_lots (
  lot_id integer primary key references lots(id),
  dispatch_id integer not null references dispatches(id)
);

create table if not exists handovers (
  id serial primary key,
  dispatch_id integer not null references dispatches(id),
  step text not null check (step in ('store_to_runner','runner_to_partner')),
  from_name text not null,
  to_name text not null,
  signature text,
  note text not null default '',
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
drop trigger if exists handovers_frozen on handovers;
create trigger handovers_frozen before update or delete on handovers
  for each row execute function gd_append_only();

create table if not exists settlements (
  id serial primary key,
  lot_id integer not null references lots(id),
  dispatch_id integer references dispatches(id),
  fine_gold numeric(12,3) not null,
  rate numeric(12,2),
  taxable numeric(14,2) not null,
  gst numeric(14,2) not null default 0,
  tds numeric(14,2) not null default 0,
  tcs numeric(14,2) not null default 0,
  charges numeric(14,2) not null default 0,
  received numeric(14,2) not null,
  utr text,
  received_on date,
  note text not null default '',
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists business_days (
  id serial primary key,
  store_id integer not null references stores(id),
  day date not null,
  status text not null default 'open' check (status in ('open','closed')),
  opening_cash integer not null,
  opening_note text not null default '',
  snapshot_id integer references rate_snapshots(id),
  scale_ok boolean not null default false,
  scale_note text not null default '',
  expected_cash integer,
  closing_cash integer,
  variance integer,
  variance_reason text,
  summary jsonb,
  opened_by integer not null references users(id),
  opened_at timestamptz not null default now(),
  closed_by integer references users(id),
  owner_signed_by integer references users(id),
  closed_at timestamptz,
  unique (store_id, day)
);

create table if not exists day_tasks (
  id serial primary key,
  store_id integer not null references stores(id),
  day date not null,
  title text not null,
  assigned_to integer references users(id),
  done_at timestamptz,
  done_by integer references users(id),
  note text not null default ''
);

create table if not exists accounts (
  id serial primary key,
  code text not null,
  name text not null,
  type text not null check (type in ('asset','liability','equity','income','expense')),
  store_id integer references stores(id),
  system_key text not null unique
);

create table if not exists journals (
  id serial primary key,
  store_id integer references stores(id),
  entry_date date not null,
  source text not null,
  source_id text not null,
  memo text not null,
  ref_ticket integer,
  ref_lot integer,
  created_by integer references users(id),
  created_at timestamptz not null default now(),
  unique (source, source_id)
);
create index if not exists journals_day on journals (entry_date, store_id);

create table if not exists journal_lines (
  id serial primary key,
  journal_id integer not null references journals(id),
  account_id integer not null references accounts(id),
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  check ((debit = 0) <> (credit = 0))
);
drop trigger if exists journals_frozen on journals;
create trigger journals_frozen before update or delete on journals
  for each row execute function gd_append_only();
drop trigger if exists journal_lines_frozen on journal_lines;
create trigger journal_lines_frozen before update or delete on journal_lines
  for each row execute function gd_append_only();

create table if not exists expenses (
  id serial primary key,
  store_id integer not null references stores(id),
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  mode text not null check (mode in ('cash','bank')),
  spent_on date not null,
  note text not null default '',
  receipt_file integer references files(id),
  voided_at timestamptz,
  void_reason text,
  voided_by integer references users(id),
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists bank_accounts (
  id serial primary key,
  name text not null,
  account_no text not null default '',
  ifsc text not null default '',
  store_id integer references stores(id),
  active boolean not null default true
);
insert into bank_accounts (name, account_no, ifsc)
select 'Primary bank', '', '' where not exists (select 1 from bank_accounts);

create table if not exists bank_lines (
  id serial primary key,
  bank_account_id integer not null references bank_accounts(id),
  line_date date not null,
  narration text not null,
  amount numeric(14,2) not null,
  utr text not null default '',
  matched text,
  imported_by integer references users(id),
  imported_at timestamptz not null default now()
);

create table if not exists leads (
  id serial primary key,
  store_id integer not null references stores(id),
  name text not null,
  phone text not null,
  channel text not null check (channel in ('walkin','call','whatsapp','doorstep','web')),
  source text not null default '',
  utm_source text not null default '',
  utm_medium text not null default '',
  utm_campaign text not null default '',
  area text not null default '',
  pincode text not null default '',
  status text not null default 'new' check (status in ('new','contacted','booked','won','lost')),
  next_follow_up date,
  notes text not null default '',
  marketing_consent boolean not null default false,
  ticket_id integer references tickets(id),
  created_by integer references users(id),
  created_at timestamptz not null default now()
);

create table if not exists lead_followups (
  id serial primary key,
  lead_id integer not null references leads(id),
  note text not null,
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
drop trigger if exists followups_frozen on lead_followups;
create trigger followups_frozen before update or delete on lead_followups
  for each row execute function gd_append_only();

create table if not exists marketing_spend (
  id serial primary key,
  store_id integer references stores(id),
  channel text not null,
  month date not null,
  amount numeric(14,2) not null check (amount >= 0),
  note text not null default '',
  created_by integer references users(id),
  created_at timestamptz not null default now()
);

create table if not exists attendance (
  id serial primary key,
  user_id integer not null references users(id),
  store_id integer not null references stores(id),
  day date not null,
  check_in timestamptz not null default now(),
  check_out timestamptz,
  unique (user_id, day)
);

create table if not exists notifications (
  id serial primary key,
  user_id integer references users(id),
  store_id integer references stores(id),
  title text not null,
  body text not null,
  href text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists outbound_log (
  id serial primary key,
  channel text not null,
  status text not null,
  detail text not null,
  created_at timestamptz not null default now()
);
drop trigger if exists outbound_frozen on outbound_log;
create trigger outbound_frozen before update or delete on outbound_log
  for each row execute function gd_append_only();

create table if not exists pickup_runs (
  day date primary key,
  created_at timestamptz not null default now(),
  detail text not null default ''
);

-- ---------- Stolen-gold compliance. Additive. Existing tickets keep nulls. ----------

alter table files drop constraint if exists files_kind_check;
alter table files add constraint files_kind_check
  check (kind in ('id_image','customer_photo','item_photo','visit_selfie','form97','receipt','handover','bill','notice','seizure_memo'));

alter table tickets add column if not exists gold_source text;
alter table tickets add column if not exists gold_source_note text;
alter table tickets add column if not exists bill_file integer references files(id);
alter table tickets add column if not exists cctv_camera text;
alter table tickets add column if not exists cctv_at timestamptz;
alter table tickets add column if not exists melt_hold_until timestamptz;
alter table tickets add column if not exists lot_hold_until date;
alter table tickets add column if not exists hold_override_reason text;
alter table tickets add column if not exists hold_override_by integer references users(id);
alter table tickets add column if not exists legal_hold boolean not null default false;
alter table tickets add column if not exists seized_at timestamptz;
alter table tickets add column if not exists left_at timestamptz;
alter table tickets add column if not exists left_reason text;
alter table tickets add column if not exists velocity_note text;
alter table tickets add column if not exists velocity_reviewed_by integer references users(id);
alter table tickets add column if not exists velocity_review_note text;
alter table ticket_items add column if not exists huid text;

alter table hold_list add column if not exists fir_number text;
alter table hold_list add column if not exists police_station text;
alter table hold_list add column if not exists notice_file integer references files(id);

create table if not exists police_enquiries (
  id serial primary key,
  store_id integer references stores(id),
  asked_on date not null,
  station text not null,
  officer_name text not null,
  officer_rank text not null,
  fir_number text not null,
  notice_type text not null check (notice_type in ('s94','s106','other')),
  notice_file integer references files(id),
  items_asked text not null default '',
  status text not null default 'open' check (status in ('open','documents_given','seized','closed','returned')),
  note text not null default '',
  opened_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists police_enquiry_tickets (
  enquiry_id integer not null references police_enquiries(id),
  ticket_id integer not null references tickets(id),
  primary key (enquiry_id, ticket_id)
);

create table if not exists seizures (
  id serial primary key,
  enquiry_id integer not null references police_enquiries(id),
  ticket_id integer not null references tickets(id),
  memo_number text not null,
  memo_file integer references files(id),
  weight numeric(12,3),
  cost integer not null check (cost >= 0),
  stage text not null check (stage in ('melted','unmelted','transit')),
  treatment text not null check (treatment in ('loss','receivable')),
  recovered numeric(14,2) not null default 0,
  returned_at timestamptz,
  note text not null default '',
  created_by integer not null references users(id),
  created_at timestamptz not null default now()
);

create table if not exists str_cases (
  id serial primary key,
  subject text not null,
  grounds text not null,
  flags text not null default '',
  amount integer,
  kind text not null check (kind in ('attempted','executed')),
  suspicion_on date not null,
  due_on date not null,
  status text not null default 'draft' check (status in ('draft','exported')),
  linked_tickets jsonb not null default '[]',
  created_by integer not null references users(id),
  created_at timestamptz not null default now(),
  exported_at timestamptz
);

create table if not exists record_exports (
  id serial primary key,
  kind text not null,
  notice_ref text not null,
  recipient text not null,
  row_count integer not null,
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
drop trigger if exists exports_frozen on record_exports;
create trigger exports_frozen before update or delete on record_exports
  for each row execute function gd_append_only();

-- A signed ticket can still receive a police hold, a seizure, or a holding-period override.
-- Nothing commercial (price, customer, signature) can change.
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
       or (to_jsonb(new) - 'legal_hold' - 'seized_at' - 'lot_hold_until' - 'melt_hold_until' - 'hold_override_reason' - 'hold_override_by')
          is distinct from
          (to_jsonb(old) - 'legal_hold' - 'seized_at' - 'lot_hold_until' - 'melt_hold_until' - 'hold_override_reason' - 'hold_override_by')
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
`;
