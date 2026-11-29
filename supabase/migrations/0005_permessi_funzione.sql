-- MRInsight · migrazione 0005: permessi dell'Edge Function «accesso-qr».
-- Da eseguire nel SQL Editor DOPO la 0004. Si può rieseguire senza danni.
--
-- L'Edge Function usa la chiave secret (ruolo service_role). Nei progetti Supabase recenti
-- le tabelle nuove non concedono più privilegi automatici a service_role: li diamo qui,
-- solo quelli che servono alla funzione.

grant select, insert, update, delete on public.richieste_accesso  to service_role;
grant select, update                 on public.dispositivi        to service_role;
grant select, insert                 on public.sessioni_approvate to service_role;
