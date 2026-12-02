-- ══════════════════════════════════════════════════════════════════
-- StructuRad Sketch · migrazione 0006 — note dal reparto e bozze
-- Da eseguire nel SQL Editor DOPO la 0005. Si può rieseguire senza danni.
-- È tutta in una transazione: se una riga fallisce, non cambia nulla.
--
-- Principi (gli stessi della 0001):
--   • ogni riga appartiene a un utente (user_id = auth.uid())
--   • policy PERMISSIVE sul proprietario + RESTRICTIVE sul secondo fattore
--     (private.is_strong_auth, definita nella 0004)
--   • nessun accesso per il ruolo anon
--   • le bozze le crea SOLO l'Edge Function «sketch-bozza» (chiave secret):
--     l'app può leggerle, cambiarne lo stato, collegarle a una pagina, eliminarle
--   • niente dati dei pazienti (lo controllano l'app e la funzione)
-- ══════════════════════════════════════════════════════════════════

begin;

-- ─────────────── note scritte in reparto ───────────────
-- L'id lo genera il telefono: la coda offline può reinviare la stessa nota
-- senza creare doppioni (insert ... on conflict (id) do nothing).
create table if not exists public.sketch_note (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  metodica   text not null check (metodica in ('rm', 'tc', 'us', 'rx')),
  distretto  text not null check (distretto ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(distretto) <= 40),
  tipo       text check (tipo is null or tipo in ('anatomia', 'protocollo', 'segno', 'pitfall', 'referto')),
  testo      text not null check (length(testo) between 1 and 4000),
  stato      text not null default 'nota'
             check (stato in ('nota', 'in_bozza', 'pubblicata', 'archiviata')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sketch_note_user_idx
  on public.sketch_note (user_id, metodica, distretto, created_at desc);

-- ─────────────── bozze create da Claude ───────────────
-- content è già nel formato delle pagine di MRInsight: {"v":1,"blocks":[...]}
create table if not exists public.sketch_bozze (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  note_ids   uuid[] not null check (cardinality(note_ids) between 1 and 10),
  metodica   text not null check (metodica in ('rm', 'tc', 'us', 'rx')),
  distretto  text not null check (distretto ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(distretto) <= 40),
  kind       public.page_kind not null default 'appunti',
  titolo     text not null check (length(titolo) between 1 and 160),
  content    jsonb not null check (jsonb_typeof(content) = 'object'),
  modello    text not null,
  token_in   int,
  token_out  int,
  stato      text not null default 'da_rivedere'
             check (stato in ('da_rivedere', 'pubblicata', 'scartata')),
  page_id    uuid references public.pages (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sketch_bozze_user_idx
  on public.sketch_bozze (user_id, stato, metodica, created_at desc);
-- per il limite giornaliero della funzione
create index if not exists sketch_bozze_giorno_idx
  on public.sketch_bozze (user_id, created_at);

-- ─────────────── updated_at automatico ───────────────
drop trigger if exists sketch_note_updated_at on public.sketch_note;
create trigger sketch_note_updated_at before update on public.sketch_note
  for each row execute function private.tocca_updated_at();
drop trigger if exists sketch_bozze_updated_at on public.sketch_bozze;
create trigger sketch_bozze_updated_at before update on public.sketch_bozze
  for each row execute function private.tocca_updated_at();

-- ─────────────── privilegi ───────────────
-- Si toglie tutto quello che Supabase concede di default e si ridà il necessario.
revoke all on public.sketch_note, public.sketch_bozze from anon, authenticated, service_role;

-- note: l'app le gestisce del tutto
grant select, insert, update, delete on public.sketch_note to authenticated;

-- bozze: l'app non le crea e non ne cambia il contenuto,
-- può solo cambiare lo stato e collegarle alla pagina pubblicata
grant select, delete on public.sketch_bozze to authenticated;
grant update (stato, page_id) on public.sketch_bozze to authenticated;

-- Edge Function «sketch-bozza» (chiave secret, ruolo service_role, scavalca la RLS):
-- crea le bozze e conta quelle del giorno. Deve impostare user_id da sé.
grant select, insert on public.sketch_bozze to service_role;

-- ─────────────── RLS ───────────────
alter table public.sketch_note  enable row level security;
alter table public.sketch_bozze enable row level security;

do $$
declare t text;
begin
  foreach t in array array['sketch_note', 'sketch_bozze'] loop
    execute format('drop policy if exists proprietario on public.%I', t);
    execute format('drop policy if exists secondo_fattore on public.%I', t);
    -- permissiva: solo le proprie righe
    execute format($p$
      create policy proprietario on public.%I
        for all to authenticated
        using (user_id = (select auth.uid()))
        with check (user_id = (select auth.uid()))
    $p$, t);
    -- restrittiva: sempre e comunque secondo fattore verificato
    execute format($p$
      create policy secondo_fattore on public.%I
        as restrictive
        for all to authenticated
        using ((select private.is_strong_auth()))
        with check ((select private.is_strong_auth()))
    $p$, t);
  end loop;
end $$;

-- una bozza si può collegare solo a una pagina propria
create or replace function private.pagina_propria(p uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p is null or exists (
    select 1 from public.pages x where x.id = p and x.user_id = (select auth.uid())
  )
$$;
revoke all on function private.pagina_propria(uuid) from public, anon;
grant execute on function private.pagina_propria(uuid) to authenticated;

drop policy if exists pagina_coerente on public.sketch_bozze;
create policy pagina_coerente on public.sketch_bozze
  as restrictive
  for all to authenticated
  using (true)
  with check (private.pagina_propria(page_id));

commit;
