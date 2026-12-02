-- ══════════════════════════════════════════════════════════════════
-- StructuRad Sketch · migrazione 0007 — bozze create a mano (copia e incolla)
-- Da eseguire nel SQL Editor DOPO la 0006. Si può rieseguire senza danni.
--
-- Fase 1 di Sketch, senza API di Claude: l'app prepara un testo da incollare
-- nell'app Claude e salva la risposta come bozza. Per questo l'app deve poter
-- creare bozze, ma solo «manuali»: quelle con un modello vero (create
-- dall'Edge Function sketch-bozza con la chiave secret) restano riservate alla funzione.
-- ══════════════════════════════════════════════════════════════════

begin;

-- l'app non manda user_id: lo prende dalla sessione
alter table public.sketch_bozze
  alter column user_id set default auth.uid();

-- creare bozze dall'app (le colonne di stato e collegamento restano gestite dalla 0006)
grant insert on public.sketch_bozze to authenticated;

-- dall'app solo bozze manuali, appena create e non ancora collegate a una pagina
drop policy if exists solo_manuali on public.sketch_bozze;
create policy solo_manuali on public.sketch_bozze
  as restrictive
  for insert to authenticated
  with check (modello = 'manuale' and stato = 'da_rivedere' and page_id is null);

commit;
