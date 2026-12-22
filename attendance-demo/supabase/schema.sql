create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique,
  full_name text not null,
  role_title text not null,
  department_id uuid references departments(id) on delete cascade,
  avatar_color text default '#6366f1',
  face_enrolled boolean default false,
  face_descriptor jsonb,
  created_at timestamptz default now()
);

create table if not exists attendance_logs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid references employees(id) on delete cascade,
  action text not null check (action in ('CLOCK_IN', 'CLOCK_OUT', 'TAP_OUT', 'TAP_IN')),
  note text,
  method text not null check (method in ('FACE_5PT', 'MANUAL_SELFIE', 'MANUAL_NO_SELFIE')),
  distance_meters numeric,
  within_geofence boolean default true,
  face_match_score numeric,
  selfie_url text,
  created_at timestamptz default now()
);

insert into departments (name) values ('Engineering'), ('Operations'), ('Design & Marketing')
on conflict (name) do nothing;
