begin;

create table if not exists public.pringcare_lansia (
  tahun integer not null check (tahun between 2021 and 2100),
  kode text not null,
  tingkat text not null,
  jumlah integer not null check (jumlah between 0 and 10000000),
  primary key (tahun, kode),
  check (
    (tingkat = 'kecamatan' and kode ~ '^[0-9]{7}$')
    or (tingkat = 'pekon' and kode ~ '^[0-9]{10}$')
  )
);

create table if not exists public.pringcare_simulasi_pos (
  id text primary key,
  type text not null default 'Feature' check (type = 'Feature'),
  geometry jsonb not null check (
    jsonb_typeof(geometry) = 'object'
    and geometry ? 'type'
    and geometry ->> 'type' is not distinct from 'Point'
    and geometry ? 'coordinates'
    and jsonb_typeof(geometry -> 'coordinates') = 'array'
  ),
  properties jsonb not null check (jsonb_typeof(properties) = 'object'),
  urutan bigint generated always as identity unique
);

alter table public.pringcare_lansia enable row level security;
alter table public.pringcare_simulasi_pos enable row level security;

revoke all on table public.pringcare_lansia, public.pringcare_simulasi_pos from public, anon, authenticated, service_role;
revoke all on sequence public.pringcare_simulasi_pos_urutan_seq from public, anon, authenticated, service_role;
grant usage on schema public to service_role;
grant select, insert, update on table public.pringcare_lansia to service_role;
grant select, insert, delete on table public.pringcare_simulasi_pos to service_role;
grant usage on sequence public.pringcare_simulasi_pos_urutan_seq to service_role;

notify pgrst, 'reload schema';
commit;
