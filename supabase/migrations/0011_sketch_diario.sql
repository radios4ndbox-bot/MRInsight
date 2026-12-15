-- ══════════════════════════════════════════════════════════════════
-- StructuRad Sketch · migrazione 0011 — Journal (diario di reparto per giorno)
-- Da eseguire nel SQL Editor DOPO la 0010. Si può rieseguire senza danni.
--
-- Ogni riga è una cosa segnata in un giorno: fatto, da fare (spuntabile),
-- da studiare, caso interessante, idea, oppure il turno di quel giorno.
-- Stesse protezioni delle altre tabelle di Sketch (0006): solo le proprie righe,
-- policy restrittiva private.is_strong_auth(), nessun accesso per anon.
-- Niente dati dei pazienti (lo controlla l'app prima di salvare).
-- ══════════════════════════════════════════════════════════════════

begin;

-- L'id lo genera il telefono, come per sketch_note: la coda offline può reinviare senza doppioni.
create table if not exists public.sketch_diario (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  giorno     date not null,
  tipo       text not null check (tipo in ('fatto', 'da_fare', 'studio', 'caso', 'idea', 'turno')),
  testo      text not null check (length(testo) between 1 and 1000),
  fatto      boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sketch_diario_user_idx
  on public.sketch_diario (user_id, giorno desc);

drop trigger if exists sketch_diario_updated_at on public.sketch_diario;
create trigger sketch_diario_updated_at before update on public.sketch_diario
  for each row execute function private.tocca_updated_at();

revoke all on public.sketch_diario from anon, authenticated, service_role;
grant select, insert, update, delete on public.sketch_diario to authenticated;

alter table public.sketch_diario enable row level security;

drop policy if exists proprietario on public.sketch_diario;
create policy proprietario on public.sketch_diario
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists secondo_fattore on public.sketch_diario;
create policy secondo_fattore on public.sketch_diario
  as restrictive
  for all to authenticated
  using ((select private.is_strong_auth()))
  with check ((select private.is_strong_auth()));

commit;
