// Founder Command Center, HR, vendor AP, follow-ups and lead inbox.
// Purely additive. Safe to run on every start. No UPDATE is issued against
// tickets or any other frozen table.

export const OS_SCHEMA_V3 = `
alter table files drop constraint if exists files_kind_check;
alter table files add constraint files_kind_check
  check (kind in (
    'id_image','customer_photo','item_photo','visit_selfie','form97','receipt','handover',
    'bill','notice','seizure_memo',
    'staff_kyc','staff_police','staff_offer','staff_sop','staff_other'
  ));

-- ---------- Founder targets ----------

create table if not exists founder_targets (
  id serial primary key,
  store_id integer references stores(id),
  month date not null,
  metric text not null,
  value numeric(14,3) not null default 0,
  unique (store_id, month, metric)
);
create unique index if not exists founder_targets_scope
  on founder_targets (coalesce(store_id, 0), month, metric);

-- ---------- HR: leave, payroll, document vault ----------

create table if not exists leave_requests (
  id serial primary key,
  user_id integer not null references users(id),
  store_id integer references stores(id),
  kind text not null check (kind in ('CL','SL','EL','LWP')),
  from_on date not null,
  to_on date not null,
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by integer references users(id),
  decided_at timestamptz,
  decided_note text not null default '',
  created_at timestamptz not null default now(),
  check (to_on >= from_on)
);
create index if not exists leave_requests_user on leave_requests (user_id, status, from_on);
create index if not exists leave_requests_store on leave_requests (store_id, status, from_on);

create table if not exists salary_structures (
  id serial primary key,
  user_id integer not null unique references users(id),
  store_id integer references stores(id),
  basic numeric(14,2) not null default 0 check (basic >= 0),
  hra numeric(14,2) not null default 0 check (hra >= 0),
  allowances numeric(14,2) not null default 0 check (allowances >= 0),
  pf_employee numeric(14,2) not null default 0 check (pf_employee >= 0),
  pf_employer numeric(14,2) not null default 0 check (pf_employer >= 0),
  esic_employee numeric(14,2) not null default 0 check (esic_employee >= 0),
  esic_employer numeric(14,2) not null default 0 check (esic_employer >= 0),
  pt numeric(14,2) not null default 0 check (pt >= 0),
  tds numeric(14,2) not null default 0 check (tds >= 0),
  updated_by integer references users(id),
  updated_at timestamptz not null default now()
);

create table if not exists payroll_runs (
  id serial primary key,
  store_id integer references stores(id),
  month date not null,
  status text not null default 'draft' check (status in ('draft','finalized','paid')),
  created_by integer not null references users(id),
  finalized_by integer references users(id),
  paid_by integer references users(id),
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  paid_at timestamptz,
  unique (store_id, month)
);
create unique index if not exists payroll_runs_scope on payroll_runs (coalesce(store_id, 0), month);

create table if not exists payroll_items (
  id serial primary key,
  run_id integer not null references payroll_runs(id),
  user_id integer not null references users(id),
  store_id integer references stores(id),
  days_in_month integer not null,
  lwp_days numeric(6,2) not null default 0,
  paid_leave_days numeric(6,2) not null default 0,
  present_days numeric(6,2) not null default 0,
  basic numeric(14,2) not null default 0,
  hra numeric(14,2) not null default 0,
  allowances numeric(14,2) not null default 0,
  incentives numeric(14,2) not null default 0,
  lwp_deduction numeric(14,2) not null default 0,
  pf_employee numeric(14,2) not null default 0,
  pf_employer numeric(14,2) not null default 0,
  esic_employee numeric(14,2) not null default 0,
  esic_employer numeric(14,2) not null default 0,
  pt numeric(14,2) not null default 0,
  tds numeric(14,2) not null default 0,
  gross numeric(14,2) not null default 0,
  net numeric(14,2) not null default 0,
  unique (run_id, user_id)
);

create table if not exists staff_documents (
  id serial primary key,
  user_id integer not null references users(id),
  store_id integer references stores(id),
  kind text not null check (kind in ('kyc','police_verification','offer_letter','sop_signoff','other')),
  title text not null default '',
  file_id integer references files(id),
  issued_on date,
  expires_on date,
  note text not null default '',
  uploaded_by integer references users(id),
  created_at timestamptz not null default now()
);
create index if not exists staff_documents_user on staff_documents (user_id, kind);
create index if not exists staff_documents_expiry on staff_documents (expires_on) where expires_on is not null;

-- ---------- Vendors and bills payable ----------

create table if not exists vendors (
  id serial primary key,
  store_id integer references stores(id),
  name text not null,
  category text not null check (category in (
    'landlord','security','refiner','scale_xrf_amc','utilities','marketing_agency','other'
  )),
  gstin text not null default '',
  pan text not null default '',
  bank_account text not null default '',
  ifsc text not null default '',
  tds_section text not null default 'none' check (tds_section in ('194C','194I','194J','none')),
  tds_rate numeric(6,3) not null default 0 check (tds_rate >= 0),
  active boolean not null default true,
  created_by integer references users(id),
  created_at timestamptz not null default now()
);
create index if not exists vendors_store on vendors (store_id, active);

create table if not exists vendor_bills (
  id serial primary key,
  vendor_id integer not null references vendors(id),
  store_id integer references stores(id),
  invoice_no text not null,
  invoice_on date not null,
  due_on date not null,
  taxable numeric(14,2) not null check (taxable >= 0),
  cgst numeric(14,2) not null default 0 check (cgst >= 0),
  sgst numeric(14,2) not null default 0 check (sgst >= 0),
  igst numeric(14,2) not null default 0 check (igst >= 0),
  tds numeric(14,2) not null default 0 check (tds >= 0),
  net_payable numeric(14,2) not null check (net_payable >= 0),
  status text not null default 'draft' check (status in ('draft','approved','paid','void')),
  expense_key text not null default 'expense:other',
  approved_by integer references users(id),
  approved_at timestamptz,
  paid_by integer references users(id),
  paid_at timestamptz,
  pay_mode text check (pay_mode is null or pay_mode in ('cash','bank','payout')),
  pay_utr text not null default '',
  note text not null default '',
  created_by integer not null references users(id),
  created_at timestamptz not null default now(),
  unique (vendor_id, invoice_no)
);
create index if not exists vendor_bills_due on vendor_bills (status, due_on);
create index if not exists vendor_bills_store on vendor_bills (store_id, status);

-- ---------- Follow-up queue and lead inbox ----------

create table if not exists followup_rules (
  id serial primary key,
  kind text not null unique check (kind in ('missed_call','unbooked_quote','visit_noshow','review_request')),
  enabled boolean not null default true,
  delay_hours integer not null default 2 check (delay_hours >= 0),
  template text not null default '',
  updated_at timestamptz not null default now()
);
insert into followup_rules (kind, enabled, delay_hours, template)
select v.kind, true, v.delay_hours, v.template
  from (values
    ('missed_call', 1, 'We missed your call to Aarvines. Reply here or call us back and we will help with today''s gold rate.'),
    ('unbooked_quote', 24, 'You asked for a gold rate at Aarvines. Shall we book a visit so we can test and pay you the same day?'),
    ('visit_noshow', 2, 'We held a slot for your Aarvines visit. Reply with a time that works and we will book you again.'),
    ('review_request', 4, 'Thank you for selling to Aarvines. If the visit was fair, a Google review helps other families.')
  ) as v(kind, delay_hours, template)
 where not exists (select 1 from followup_rules r where r.kind = v.kind);

create table if not exists followup_queue (
  id serial primary key,
  store_id integer references stores(id),
  lead_id integer references leads(id),
  ticket_id integer references tickets(id),
  call_id integer references call_logs(id),
  appointment_id integer references appointments(id),
  kind text not null check (kind in ('missed_call','unbooked_quote','visit_noshow','review_request')),
  phone text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued','sent','dismissed','failed')),
  due_at timestamptz not null default now(),
  sent_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists followup_queue_status on followup_queue (status, due_at);
create unique index if not exists followup_queue_once
  on followup_queue (kind, coalesce(lead_id, 0), coalesce(ticket_id, 0), coalesce(call_id, 0), coalesce(appointment_id, 0));

create table if not exists lead_messages (
  id serial primary key,
  lead_id integer not null references leads(id),
  store_id integer references stores(id),
  direction text not null check (direction in ('inbound','outbound')),
  channel text not null default 'whatsapp',
  body text not null,
  external_id text not null default '',
  user_id integer references users(id),
  created_at timestamptz not null default now()
);
create index if not exists lead_messages_lead on lead_messages (lead_id, id);
`;
