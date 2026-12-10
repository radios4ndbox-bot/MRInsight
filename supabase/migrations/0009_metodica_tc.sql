-- MRInsight · migrazione 0009: metodica sugli esami, per CTomos (hub TC su tc.structurad.it).
-- Da eseguire nel SQL Editor DOPO la 0008. Si può rieseguire senza danni.
--
-- CTomos usa lo stesso progetto Supabase di MRInsight: stesso account, stessi telefoni-chiave,
-- stesso codice dell'authenticator. Ogni esame appartiene a una sola metodica:
--   'rm' → MRInsight (rm.structurad.it), 'tc' → CTomos (tc.structurad.it).
-- Gli esami già presenti diventano 'rm'. Le pagine seguono il loro esame.
-- Le policy RLS della 0001/0008 restano valide e coprono anche la nuova colonna.
--
-- Zone: alle 12 di MRInsight si aggiungono collo, torace e vasi (usate da CTomos).

alter table public.exams
  add column if not exists metodica text not null default 'rm';

alter table public.exams
  drop constraint if exists exams_metodica_valida;
alter table public.exams
  add constraint exams_metodica_valida check (metodica in ('rm', 'tc'));

alter table public.exams
  drop constraint if exists exams_zona_valida;
alter table public.exams
  add constraint exams_zona_valida check (zona in (
    'neuro', 'collo', 'rachide', 'spalla', 'gomito-polso', 'torace', 'cuore', 'vasi', 'fegato',
    'pancreas', 'reni', 'pelvi', 'anca', 'ginocchio', 'caviglia'
  ));

create index if not exists exams_utente_metodica_zona_idx on public.exams (user_id, metodica, zona, sort);
