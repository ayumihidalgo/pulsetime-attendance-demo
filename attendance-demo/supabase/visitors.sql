create table if not exists public.demo_visitors (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique,
  display_name text not null,
  avatar_url text not null,
  avatar_color text not null default '#4f46e5',
  status text not null default 'IN' check (status in ('IN', 'OUT_ERRAND', 'CLOCKED_OUT')),
  last_action_at timestamptz not null default now()
);

alter table public.demo_visitors enable row level security;

-- Public portfolio sandbox policies (rate-limit / cap rows in app or Edge Function)
create policy "Public read visitors"
  on public.demo_visitors for select using (true);

create policy "Public insert visitor"
  on public.demo_visitors for insert with check (true);

create policy "Public update visitor status"
  on public.demo_visitors for update using (true);