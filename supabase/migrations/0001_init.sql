-- Banataq Procurement Agent — initial schema
-- Supabase / PostgreSQL. Phase 2 channels included.

create extension if not exists pgcrypto;
create extension if not exists vector;

-- ---------------------------------------------------------------------------
-- Core org / identity
-- ---------------------------------------------------------------------------

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'buyer'
    check (role in ('owner', 'admin', 'buyer', 'approver', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Vendors + catalog
-- ---------------------------------------------------------------------------

create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  whatsapp_phone text,
  email text,
  category text,
  city text,
  country text not null default 'NG',
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vendor_catalog_items (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  raw_name text not null,
  normalized_name text,
  unit text,
  price_hint numeric,
  embedding vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- RFQs
-- ---------------------------------------------------------------------------

create table if not exists public.rfqs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  delivery_location text not null,
  delivery_deadline timestamptz,
  currency text not null default 'NGN'
    check (currency in ('NGN', 'USD', 'GBP', 'EUR')),
  status text not null default 'draft'
    check (status in (
      'draft', 'parsed', 'sourcing', 'awaiting_quotes',
      'negotiating', 'final_offers', 'approved', 'po_sent',
      'completed', 'cancelled'
    )),
  negotiation_aggression text not null default 'balanced'
    check (negotiation_aggression in ('polite', 'balanced', 'firm')),
  created_by uuid references auth.users(id) on delete set null,
  version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rfq_items (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs(id) on delete cascade,
  raw_name text not null,
  normalized_name text,
  quantity numeric not null check (quantity > 0),
  unit text not null,
  target_unit_price numeric check (target_unit_price is null or target_unit_price >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.rfq_vendor_threads (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  channel text not null constraint rfq_vendor_threads_channel_chk
    check (channel in ('whatsapp', 'email', 'instagram', 'messenger', 'manual')),
  external_thread_id text,
  status text not null default 'awaiting_quote'
    check (status in (
      'awaiting_quote', 'quoted', 'clarifying', 'negotiating',
      'final_offer', 'declined', 'out_of_stock', 'timed_out'
    )),
  negotiation_round int not null default 0 check (negotiation_round >= 0),
  delivery_fee numeric not null default 0,
  estimated_delivery_time text,
  total_quoted_amount numeric,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rfq_id, vendor_id)
);

create table if not exists public.vendor_item_quotes (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.rfq_vendor_threads(id) on delete cascade,
  rfq_item_id uuid not null references public.rfq_items(id) on delete cascade,
  unit_price numeric not null check (unit_price >= 0),
  in_stock boolean not null default true,
  notes text,
  quoted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (thread_id, rfq_item_id)
);

-- ---------------------------------------------------------------------------
-- Messaging, webhooks, raw replies
-- ---------------------------------------------------------------------------

create table if not exists public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.rfq_vendor_threads(id) on delete cascade,
  direction text not null check (direction in ('outbound', 'inbound')),
  channel text not null constraint outreach_messages_channel_chk
    check (channel in ('whatsapp', 'email', 'instagram', 'messenger', 'manual')),
  external_message_id text,
  template_name text,
  template_language text not null default 'en',
  body text not null,
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'delivered', 'read', 'failed')),
  error text,
  sent_at timestamptz,
  received_at timestamptz,
  created_at timestamptz not null default now(),
  unique (channel, external_message_id)
);

create table if not exists public.raw_vendor_replies (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.rfq_vendor_threads(id) on delete cascade,
  provider text not null constraint raw_vendor_replies_provider_chk
    check (provider in ('whatsapp', 'email', 'instagram', 'messenger')),
  external_message_id text not null,
  payload jsonb not null default '{}'::jsonb,
  transcript text,
  ocr_text text,
  media_url text,
  received_at timestamptz not null default now(),
  processed boolean not null default false,
  processing_error text,
  created_at timestamptz not null default now(),
  unique (provider, external_message_id)
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null constraint webhook_events_provider_chk
    check (provider in ('whatsapp', 'email', 'instagram', 'messenger', 'inngest')),
  external_event_id text not null,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text,
  unique (provider, external_event_id)
);

-- ---------------------------------------------------------------------------
-- Negotiation, approvals, audit
-- ---------------------------------------------------------------------------

create table if not exists public.negotiation_actions (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.rfq_vendor_threads(id) on delete cascade,
  action_type text not null
    check (action_type in ('counter_offer', 'follow_up', 'clarification', 'accept', 'escalate', 'no_action')),
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'sent', 'rejected', 'escalated')),
  round int not null default 0,
  proposed_message text,
  proposed_terms jsonb not null default '{}'::jsonb,
  guardrail_result jsonb not null default '{}'::jsonb,
  reason text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.approval_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  decision text not null check (decision in ('approve', 'reject', 'edit')),
  actor_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  rfq_id uuid references public.rfqs(id) on delete cascade,
  thread_id uuid references public.rfq_vendor_threads(id) on delete set null,
  actor_type text not null check (actor_type in ('system', 'agent', 'user', 'webhook', 'inngest')),
  actor_id uuid,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.rfq_state_events (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs(id) on delete cascade,
  from_status text,
  to_status text not null,
  reason text,
  actor_type text not null default 'system',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Decision table, POs, jobs, idempotency
-- ---------------------------------------------------------------------------

create table if not exists public.rfq_recommendations (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs(id) on delete cascade,
  kind text not null check (kind in ('best_single_vendor', 'best_split_order')),
  payload jsonb not null,
  total_amount numeric not null,
  delivery_fee numeric not null default 0,
  savings_amount numeric not null default 0,
  savings_pct numeric not null default 0,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs(id) on delete cascade,
  recommendation_id uuid references public.rfq_recommendations(id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'sent', 'confirmed', 'cancelled')),
  payload jsonb not null default '{}'::jsonb,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  rfq_id uuid references public.rfqs(id) on delete cascade,
  thread_id uuid references public.rfq_vendor_threads(id) on delete cascade,
  job_type text not null
    check (job_type in ('follow_up', 'quote_timeout', 'negotiation_timeout', 'close_rfq')),
  idempotency_key text not null unique,
  due_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'completed', 'cancelled', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.idempotency_keys (
  key text primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  request_path text not null,
  request_hash text not null,
  response jsonb,
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists organization_members_user_idx on public.organization_members(user_id);
create index if not exists organization_members_org_idx on public.organization_members(org_id);
create index if not exists vendors_org_category_idx on public.vendors(org_id, category) where is_active;
create unique index if not exists vendors_org_phone_uq on public.vendors(org_id, whatsapp_phone) where whatsapp_phone is not null;
create index if not exists rfqs_org_status_created_idx on public.rfqs(org_id, status, created_at desc);
create index if not exists rfq_items_rfq_idx on public.rfq_items(rfq_id, sort_order);
create index if not exists threads_rfq_status_idx on public.rfq_vendor_threads(rfq_id, status);
create index if not exists threads_channel_status_idx on public.rfq_vendor_threads(channel, status);
create index if not exists threads_vendor_idx on public.rfq_vendor_threads(vendor_id);
create index if not exists threads_external_idx on public.rfq_vendor_threads(external_thread_id) where external_thread_id is not null;
create index if not exists quotes_thread_item_idx on public.vendor_item_quotes(thread_id, rfq_item_id);
create index if not exists outreach_thread_sent_idx on public.outreach_messages(thread_id, sent_at desc);
create index if not exists outreach_channel_status_idx on public.outreach_messages(channel, status);
create index if not exists outreach_unfinished_idx on public.outreach_messages(status) where status <> 'delivered';
create index if not exists replies_thread_received_idx on public.raw_vendor_replies(thread_id, received_at desc);
create index if not exists replies_provider_received_idx on public.raw_vendor_replies(provider, received_at desc);
create index if not exists replies_unprocessed_idx on public.raw_vendor_replies(received_at) where processed = false;
create index if not exists webhook_unprocessed_idx on public.webhook_events(received_at) where processed_at is null;
create index if not exists negotiation_thread_status_idx on public.negotiation_actions(thread_id, status);
create index if not exists audit_org_rfq_created_idx on public.audit_events(org_id, rfq_id, created_at desc);
create index if not exists state_events_rfq_idx on public.rfq_state_events(rfq_id, created_at desc);
create index if not exists recs_rfq_current_idx on public.rfq_recommendations(rfq_id, is_current);
create index if not exists pos_rfq_status_idx on public.purchase_orders(rfq_id, status);
create index if not exists idem_org_idx on public.idempotency_keys(org_id, expires_at);
create index if not exists jobs_due_idx on public.scheduled_jobs(due_at, status) where status = 'scheduled';
create index if not exists vendor_catalog_embedding_idx on public.vendor_catalog_items using hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  if to_jsonb(new) ? 'updated_at' then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'organizations', 'vendors', 'vendor_catalog_items', 'rfqs',
    'rfq_vendor_threads', 'vendor_item_quotes', 'negotiation_actions',
    'purchase_orders', 'scheduled_jobs'
  ]
  loop
    execute format('drop trigger if exists trg_set_updated_at on public.%I', t);
    execute format(
      'create trigger trg_set_updated_at before update on public.%I
       for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end $$;

create or replace function public.log_rfq_status_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.rfq_state_events (rfq_id, from_status, to_status, reason, actor_type)
    values (new.id, null, new.status, 'rfq created', coalesce(current_setting('app.actor_type', true), 'system'));
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.rfq_state_events (rfq_id, from_status, to_status, reason, actor_type)
    values (
      new.id, old.status, new.status,
      coalesce(current_setting('app.reason', true), 'status changed'),
      coalesce(current_setting('app.actor_type', true), 'system')
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_log_rfq_status_change on public.rfqs;
create trigger trg_log_rfq_status_change
after insert or update of status on public.rfqs
for each row execute function public.log_rfq_status_change();

-- ---------------------------------------------------------------------------
-- RLS helpers
-- ---------------------------------------------------------------------------

create or replace function public.user_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select org_id from public.organization_members where user_id = auth.uid();
$$;

create or replace function public.can_access_org(p_org_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members
    where org_id = p_org_id and user_id = auth.uid()
  );
$$;

revoke all on function public.user_org_ids() from public;
revoke all on function public.can_access_org(uuid) from public;
grant execute on function public.user_org_ids() to authenticated, service_role;
grant execute on function public.can_access_org(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.vendors enable row level security;
alter table public.vendor_catalog_items enable row level security;
alter table public.rfqs enable row level security;
alter table public.rfq_items enable row level security;
alter table public.rfq_vendor_threads enable row level security;
alter table public.vendor_item_quotes enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.raw_vendor_replies enable row level security;
alter table public.webhook_events enable row level security;
alter table public.negotiation_actions enable row level security;
alter table public.approval_events enable row level security;
alter table public.audit_events enable row level security;
alter table public.rfq_state_events enable row level security;
alter table public.rfq_recommendations enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.scheduled_jobs enable row level security;
alter table public.idempotency_keys enable row level security;

drop policy if exists organizations_select on public.organizations;
create policy organizations_select on public.organizations for select to authenticated
using (public.can_access_org(id));

drop policy if exists organizations_insert on public.organizations;
create policy organizations_insert on public.organizations for insert to authenticated
with check (true);

drop policy if exists org_members_access on public.organization_members;
create policy org_members_access on public.organization_members for all to authenticated
using (user_id = auth.uid() or public.can_access_org(org_id))
with check (user_id = auth.uid() or public.can_access_org(org_id));

do $$
declare t text;
begin
  foreach t in array array['vendors', 'rfqs', 'idempotency_keys']
  loop
    execute format('drop policy if exists org_scoped_access on public.%I', t);
    execute format(
      'create policy org_scoped_access on public.%I for all to authenticated
       using (public.can_access_org(org_id))
       with check (public.can_access_org(org_id))',
      t
    );
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['approval_events', 'audit_events']
  loop
    execute format('drop policy if exists org_scoped_select on public.%I', t);
    execute format('create policy org_scoped_select on public.%I for select to authenticated using (public.can_access_org(org_id))', t);
    execute format('drop policy if exists org_scoped_insert on public.%I', t);
    execute format('create policy org_scoped_insert on public.%I for insert to authenticated with check (public.can_access_org(org_id))', t);
  end loop;
end $$;

do $$
declare
  t text;
  expr text := 'exists (select 1 from public.rfqs r where r.id = rfq_id and public.can_access_org(r.org_id))';
begin
  foreach t in array array[
    'rfq_items', 'rfq_vendor_threads', 'rfq_state_events',
    'rfq_recommendations', 'purchase_orders', 'scheduled_jobs'
  ]
  loop
    execute format('drop policy if exists rfq_scoped_access on public.%I', t);
    execute format(
      'create policy rfq_scoped_access on public.%I for all to authenticated using (%s) with check (%s)',
      t, expr, expr
    );
  end loop;
end $$;

drop policy if exists rfq_scoped_access on public.rfq_state_events;
drop policy if exists rfq_state_select on public.rfq_state_events;
create policy rfq_state_select on public.rfq_state_events for select to authenticated
using (exists (select 1 from public.rfqs r where r.id = rfq_id and public.can_access_org(r.org_id)));
drop policy if exists rfq_state_insert on public.rfq_state_events;
create policy rfq_state_insert on public.rfq_state_events for insert to authenticated
with check (exists (select 1 from public.rfqs r where r.id = rfq_id and public.can_access_org(r.org_id)));

do $$
declare
  t text;
  expr text := 'exists (select 1 from public.rfq_vendor_threads t join public.rfqs r on r.id = t.rfq_id where t.id = thread_id and public.can_access_org(r.org_id))';
begin
  foreach t in array array['outreach_messages', 'raw_vendor_replies', 'negotiation_actions']
  loop
    execute format('drop policy if exists thread_scoped_access on public.%I', t);
    execute format(
      'create policy thread_scoped_access on public.%I for all to authenticated using (%s) with check (%s)',
      t, expr, expr
    );
  end loop;
end $$;

drop policy if exists quote_scoped_access on public.vendor_item_quotes;
create policy quote_scoped_access on public.vendor_item_quotes for all to authenticated
using (
  exists (
    select 1 from public.rfq_vendor_threads t
    join public.rfq_items i on i.rfq_id = t.rfq_id
    join public.rfqs r on r.id = t.rfq_id
    where t.id = thread_id and i.id = rfq_item_id and public.can_access_org(r.org_id)
  )
)
with check (
  exists (
    select 1 from public.rfq_vendor_threads t
    join public.rfq_items i on i.rfq_id = t.rfq_id
    join public.rfqs r on r.id = t.rfq_id
    where t.id = thread_id and i.id = rfq_item_id and public.can_access_org(r.org_id)
  )
);

drop policy if exists vendor_catalog_access on public.vendor_catalog_items;
create policy vendor_catalog_access on public.vendor_catalog_items for all to authenticated
using (exists (select 1 from public.vendors v where v.id = vendor_id and public.can_access_org(v.org_id)))
with check (exists (select 1 from public.vendors v where v.id = vendor_id and public.can_access_org(v.org_id)));

-- webhook_events: service_role only. No authenticated policy.

-- ---------------------------------------------------------------------------
-- Atomic RFQ state transitions
-- ---------------------------------------------------------------------------

create or replace function public.transition_rfq(
  p_rfq_id uuid,
  p_to_status text,
  p_reason text default null,
  p_actor_type text default 'system',
  p_expected_version int default null
)
returns public.rfqs
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.rfqs;
  v_from text;
  is_service_role boolean := coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role';
begin
  select * into v from public.rfqs where id = p_rfq_id for update;
  if not found then
    raise exception 'RFQ % not found', p_rfq_id;
  end if;
  v_from := v.status;

  -- New hosted Supabase secret keys do not set the legacy service_role JWT
  -- claim, so auth.uid() is the reliable signal for server-side callers.
  if auth.uid() is not null and not public.can_access_org(v.org_id) then
    raise exception 'forbidden';
  end if;

  if p_expected_version is not null and v.version <> p_expected_version then
    raise exception 'version conflict: expected %, got %', p_expected_version, v.version;
  end if;

  if not (
    (v.status = 'draft' and p_to_status in ('parsed', 'cancelled')) or
    (v.status = 'parsed' and p_to_status in ('draft', 'sourcing', 'cancelled')) or
    (v.status = 'sourcing' and p_to_status in ('awaiting_quotes', 'parsed', 'cancelled')) or
    (v.status = 'awaiting_quotes' and p_to_status in ('negotiating', 'final_offers', 'cancelled')) or
    (v.status = 'negotiating' and p_to_status in ('negotiating', 'final_offers', 'cancelled')) or
    (v.status = 'final_offers' and p_to_status in ('approved', 'cancelled')) or
    (v.status = 'approved' and p_to_status in ('po_sent', 'cancelled')) or
    (v.status = 'po_sent' and p_to_status in ('completed', 'cancelled'))
  ) then
    raise exception 'invalid RFQ transition % -> %', v.status, p_to_status;
  end if;

  perform set_config('app.reason', coalesce(p_reason, 'state transition'), true);
  perform set_config('app.actor_type', p_actor_type, true);

  update public.rfqs
  set status = p_to_status, version = version + 1
  where id = p_rfq_id
  returning * into v;

  insert into public.audit_events (
    org_id, rfq_id, actor_type, event_type, payload
  ) values (
    v.org_id, v.id, p_actor_type, 'rfq_state_transition',
    jsonb_build_object('from', v_from, 'to', p_to_status, 'reason', p_reason)
  );

  return v;
end;
$$;

revoke all on function public.transition_rfq(uuid, text, text, text, int) from public;
grant execute on function public.transition_rfq(uuid, text, text, text, int) to authenticated, service_role;

-- Explicit table grants. New hosted Supabase projects do not always grant
-- these automatically to the service_role / API roles, which breaks the
-- server-side seed and webhook clients.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
