-- MRInsight · migrazione 0004: accesso con QR approvato dal telefono.
-- Da eseguire nel SQL Editor DOPO la 0003. Si può rieseguire senza danni.
--
-- Come funziona:
--   • il telefono si registra come «chiave» una sola volta, da una sessione aal2 (password + TOTP);
--   • il PC mostra un QR; il telefono approva; l'Edge Function «accesso-qr» crea per il PC
--     una sessione nuova e la registra in sessioni_approvate (valida al massimo 12 ore);
--   • private.is_strong_auth() — usata da TUTTE le policy — accetta:
--       – sessioni aal2 (password + TOTP), purché non appartengano a una chiave revocata;
--       – sessioni approvate dal telefono e non scadute.
--   • richieste_accesso è leggibile e scrivibile solo dall'Edge Function (chiave secret, lato server).

-- ─────────────── telefoni registrati come chiave ───────────────
create table if not exists public.dispositivi (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id  uuid not null unique,
  nome        text not null check (length(nome) between 1 and 60),
  creato      timestamptz not null default now(),
  ultimo_uso  timestamptz,
  revocato    timestamptz
);
create index if not exists dispositivi_user_idx on public.dispositivi (user_id);

-- ─────────────── sessioni dei PC approvate dal telefono ───────────────
create table if not exists public.sessioni_approvate (
  session_id     uuid primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  dispositivo_id uuid references public.dispositivi (id) on delete set null,
  info           text,
  creato         timestamptz not null default now(),
  scade          timestamptz not null default now() + interval '12 hours'
);
create index if not exists sessioni_approvate_user_idx on public.sessioni_approvate (user_id, scade);

-- ─────────────── richieste di accesso (solo Edge Function) ───────────────
create table if not exists public.richieste_accesso (
  id             uuid primary key default gen_random_uuid(),
  segreto_hash   text not null,
  codice         text not null check (codice ~ '^[0-9]{2}$'),
  info           text,
  stato          text not null default 'attesa' check (stato in ('attesa', 'approvata', 'rifiutata', 'consegnata', 'confermata')),
  user_id        uuid references auth.users (id) on delete cascade,
  dispositivo_id uuid references public.dispositivi (id) on delete set null,
  creato         timestamptz not null default now(),
  scade          timestamptz not null default now() + interval '2 minutes',
  consegnata     timestamptz
);
create index if not exists richieste_accesso_creato_idx on public.richieste_accesso (creato);

-- ─────────────── privilegi ───────────────
revoke all on public.dispositivi, public.sessioni_approvate, public.richieste_accesso from anon, authenticated;
grant select, insert, update, delete on public.dispositivi to authenticated;
grant select, delete on public.sessioni_approvate to authenticated;
-- richieste_accesso: nessun privilegio per anon e authenticated
-- l'Edge Function (service_role) ha i suoi permessi: vedi anche 0005_permessi_funzione.sql
grant select, insert, update, delete on public.richieste_accesso  to service_role;
grant select, update                 on public.dispositivi        to service_role;
grant select, insert                 on public.sessioni_approvate to service_role;

alter table public.dispositivi        enable row level security;
alter table public.sessioni_approvate enable row level security;
alter table public.richieste_accesso  enable row level security;

-- ─────────────── controllo unico: chi è «forte» ───────────────
-- security definer: legge dispositivi e sessioni_approvate senza passare dalla RLS
-- (che a sua volta usa questa funzione).
create or replace function private.is_strong_auth()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with j as (
    select auth.jwt() ->> 'aal' as aal,
           nullif(auth.jwt() ->> 'session_id', '')::uuid as sid,
           auth.uid() as uid
  )
  select coalesce((
    select
      (j.aal = 'aal2' and not exists (
         select 1 from public.dispositivi d
          where d.session_id = j.sid and d.revocato is not null))
      or exists (
         select 1 from public.sessioni_approvate s
          where s.session_id = j.sid and s.user_id = j.uid and s.scade > now())
    from j
  ), false)
$$;
revoke all on function private.is_strong_auth() from public, anon;
grant execute on function private.is_strong_auth() to authenticated;

-- l'app chiede «questa sessione è abilitata?» senza toccare dati
create or replace function public.accesso_forte()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select private.is_strong_auth() $$;
revoke all on function public.accesso_forte() from public, anon;
grant execute on function public.accesso_forte() to authenticated;

-- ─────────────── policy ───────────────
drop policy if exists proprietario on public.dispositivi;
drop policy if exists secondo_fattore on public.dispositivi;
drop policy if exists registra_da_aal2 on public.dispositivi;
create policy proprietario on public.dispositivi
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy secondo_fattore on public.dispositivi
  as restrictive for all to authenticated
  using ((select private.is_strong_auth()))
  with check ((select private.is_strong_auth()));
-- un telefono si registra solo da una sessione password + TOTP, e solo la sessione in uso
drop policy if exists registra_da_aal2 on public.dispositivi;
create policy registra_da_aal2 on public.dispositivi
  as restrictive for insert to authenticated
  with check (
    (select auth.jwt() ->> 'aal') = 'aal2'
    and session_id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
  );

drop policy if exists proprietario on public.sessioni_approvate;
drop policy if exists secondo_fattore on public.sessioni_approvate;
create policy proprietario on public.sessioni_approvate
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy secondo_fattore on public.sessioni_approvate
  as restrictive for all to authenticated
  using ((select private.is_strong_auth()))
  with check ((select private.is_strong_auth()));
-- richieste_accesso: RLS attiva e nessuna policy = nessun accesso dal browser
