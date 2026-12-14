-- MRInsight / CTomos — zona «seno» (RM mammella), con l'avatar femminile della mappa.
-- Da eseguire una volta nel SQL Editor di Supabase, dopo la 0009. Si può rieseguire.

alter table public.exams
  drop constraint if exists exams_zona_valida;
alter table public.exams
  add constraint exams_zona_valida check (zona in (
    'neuro', 'collo', 'rachide', 'spalla', 'gomito-polso', 'seno', 'torace', 'cuore', 'vasi', 'fegato',
    'pancreas', 'reni', 'pelvi', 'anca', 'ginocchio', 'caviglia'
  ));
