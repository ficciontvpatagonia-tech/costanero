-- MS_Costanero · cuentas de usuario (etapa 2, 09/12/2026)
-- Correr UNA vez en Supabase → SQL Editor. Auth: desactivar "Confirm email" (Marto: después del registro entra directo).

create table if not exists public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  mail text unique,                                        -- el mail es el ID (Marto)
  barco text,
  calado numeric(4,2),
  comparte boolean not null default false,                 -- "Compartir mis datos de navegación"
  beta_aceptada_at timestamptz not null default now(),     -- aceptó el aviso de beta al registrarse
  beta_version text,
  app_version text,
  bloqueado boolean not null default false,                -- Marto puede suspender a alguien
  creado timestamptz not null default now()
);

create table if not exists public.sesiones (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  at timestamptz not null default now(),
  version text, dispositivo text, instalada boolean, calado numeric(4,2)
);
create index if not exists sesiones_user_at on public.sesiones(user_id, at desc);

create table if not exists public.datos (                  -- recorridos y waypoints compartidos
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  tipo text not null check (tipo in ('recorrido','waypoint')),
  id_local text not null,
  contenido jsonb not null,
  subido timestamptz not null default now(),
  unique (user_id, id_local)
);

-- Alta automática del perfil al registrarse (los datos vienen en raw_user_meta_data)
create or replace function public.nuevo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, nombre, mail, barco, calado, comparte, beta_version, app_version)
  values (new.id,
          coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'),''), split_part(new.email,'@',1)),
          new.email,
          nullif(trim(new.raw_user_meta_data->>'barco'),''),
          nullif(new.raw_user_meta_data->>'calado','')::numeric,
          coalesce((new.raw_user_meta_data->>'comparte')::boolean, false),
          new.raw_user_meta_data->>'beta_version',
          new.raw_user_meta_data->>'app_version');
  return new;
end $$;
drop trigger if exists al_registrarse on auth.users;
create trigger al_registrarse after insert on auth.users for each row execute function public.nuevo_perfil();

-- Seguridad: cada usuario ve y toca solo lo suyo; no puede desbloquearse
alter table public.perfiles enable row level security;
alter table public.sesiones enable row level security;
alter table public.datos enable row level security;
drop policy if exists "perfil propio: ver" on public.perfiles;
create policy "perfil propio: ver" on public.perfiles for select using (auth.uid() = id);
drop policy if exists "perfil propio: cambiar" on public.perfiles;
create policy "perfil propio: cambiar" on public.perfiles for update using (auth.uid() = id) with check (auth.uid() = id);
revoke update on public.perfiles from anon, authenticated;
grant update (comparte, calado, barco) on public.perfiles to authenticated;
drop policy if exists "sesion propia" on public.sesiones;
create policy "sesion propia" on public.sesiones for insert with check (auth.uid() = user_id);
drop policy if exists "datos propios: subir" on public.datos;
create policy "datos propios: subir" on public.datos for insert with check (
  auth.uid() = user_id and exists (select 1 from public.perfiles p where p.id = auth.uid() and p.comparte and not p.bloqueado));
drop policy if exists "datos propios: ver" on public.datos;
create policy "datos propios: ver" on public.datos for select using (auth.uid() = user_id);

-- Vista para Marto (solo desde el panel / service role): quién usa la app
create or replace view public.uso as
  select p.mail, p.nombre, p.barco, p.calado, p.comparte, p.bloqueado, p.creado,
         count(s.id) as aperturas, max(s.at) as ultima_vez,
         count(s.id) filter (where s.at > now() - interval '7 days') as aperturas_7d
  from public.perfiles p left join public.sesiones s on s.user_id = p.id
  group by p.id order by p.creado;
revoke all on public.uso from anon, authenticated;
