// Marketing, WhatsApp, call tracking and AI calling. Additive and safe on every start.
// Never UPDATE tickets (or any frozen table) here: signed tickets such as GD-00003
// are blocked by gd_ticket_frozen(). Gold-loan / pledge release is not in this schema.

export const OS_SCHEMA_V3 = `
alter table stores add column if not exists hours text not null default '';

alter table leads drop constraint if exists leads_channel_check;
alter table leads add constraint leads_channel_check
  check (channel in (
    'walkin','call','whatsapp','doorstep','web','meta','telephony',
    'gmb','google_ads','meta_ads','instagram','website','direct_call','walk_in','referral'
  ));

alter table leads add column if not exists gclid text not null default '';
alter table leads add column if not exists fbclid text not null default '';
alter table leads add column if not exists wbraid text not null default '';
alter table leads add column if not exists gbraid text not null default '';
alter table leads add column if not exists utm_term text not null default '';
alter table leads add column if not exists utm_content text not null default '';
alter table leads add column if not exists tracking_number text not null default '';
alter table leads add column if not exists campaign_label text not null default '';

create index if not exists leads_phone_store on leads (store_id, phone);
create index if not exists leads_gclid on leads (gclid) where gclid <> '';
create index if not exists leads_fbclid on leads (fbclid) where fbclid <> '';

create table if not exists tracking_numbers (
  id serial primary key,
  phone text not null,
  phone_key text not null,
  store_id integer not null references stores(id),
  channel text not null,
  campaign_label text not null default '',
  active boolean not null default true,
  created_by integer references users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists tracking_numbers_phone_key on tracking_numbers (phone_key);
create index if not exists tracking_numbers_store on tracking_numbers (store_id, active);

create table if not exists call_logs (
  id serial primary key,
  lead_id integer references leads(id),
  store_id integer references stores(id),
  provider text not null check (provider in ('exotel','plivo','elevenlabs')),
  external_call_id text not null default '',
  from_number text not null default '',
  to_number text not null default '',
  direction text not null default 'inbound' check (direction in ('inbound','outbound')),
  status text not null default '',
  duration_sec integer,
  recording_url text not null default '',
  transcript text not null default '',
  summary text not null default '',
  outcome text not null default 'answered'
    check (outcome in ('answered','missed','booked_visit','transferred','spam')),
  ai_handled boolean not null default false,
  raw_payload jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists call_logs_provider_ext
  on call_logs (provider, external_call_id) where external_call_id <> '';
create index if not exists call_logs_lead on call_logs (lead_id, id);
create index if not exists call_logs_store on call_logs (store_id, created_at);

alter table appointments add column if not exists visit_type text not null default 'doorstep';
alter table appointments add column if not exists pincode text not null default '';
alter table appointments drop constraint if exists appointments_visit_type_check;
alter table appointments add constraint appointments_visit_type_check
  check (visit_type in ('shop','doorstep'));
`;
