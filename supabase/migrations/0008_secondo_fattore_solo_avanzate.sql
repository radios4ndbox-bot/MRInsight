-- MRInsight · migrazione 0008: secondo fattore solo per le impostazioni avanzate.
-- Da eseguire nel SQL Editor DOPO la 0007. Si può rieseguire senza danni.
--
-- Prima: per leggere e scrivere qualsiasi dato servivano password + codice dell'authenticator
-- (aal2) oppure un PC approvato dal telefono.
-- Ora:
--   • DATI (appunti, esami, referti, immagini, note e bozze di Sketch): basta l'accesso con
--     password, oppure il PC approvato dal telefono (come prima, valido al massimo 12 ore).
--     Restano esclusi i telefoni-chiave revocati e i PC chiusi o scaduti.
--   • IMPOSTAZIONI AVANZATE: servono password + codice (aal2) per
--       – registrare un telefono come chiave (già così dalla 0004),
--       – revocare o eliminare una chiave,
--       – chiudere l'accesso di un PC.
--     Aggiungere o rimuovere un authenticator è protetto da Supabase stesso e dall'app.
--
-- Come si riconosce una sessione con password: nel token (JWT) il campo «amr» elenca i metodi
-- usati; l'accesso con password ha «password». Le sessioni create dal QR (Edge Function
-- accesso-qr, link magico) hanno «otp» e valgono solo finché sono in sessioni_approvate.
--
-- Tutte le policy esistenti usano private.is_strong_auth(): cambiando la funzione cambia
-- la regola ovunque, senza toccare le singole tabelle.

begin;

-- ─────────────── regola per i dati ───────────────
create or replace function private.is_strong_auth()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with j as (
    select auth.jwt() as t,
           nullif(auth.jwt() ->> 'session_id', '')::uuid as sid,
           auth.uid() as uid
  )
  select coalesce((
    select
      j.uid is not null
      -- un telefono-chiave revocato non legge più nulla
      and not exists (
        select 1 from public.dispositivi d
         where d.session_id = j.sid and d.revocato is not null)
      and (
        -- accesso con password (con o senza codice)
        exists (
          select 1 from jsonb_array_elements(coalesce(j.t -> 'amr', '[]'::jsonb)) m
           where m ->> 'method' in ('password', 'totp'))
        -- PC entrato con il QR approvato dal telefono, non chiuso e non scaduto
        or exists (
          select 1 from public.sessioni_approvate s
           where s.session_id = j.sid and s.user_id = j.uid and s.scade > now())
      )
    from j
  ), false)
$$;
revoke all on function private.is_strong_auth() from public, anon;
grant execute on function private.is_strong_auth() to authenticated;

-- ─────────────── regola per le impostazioni avanzate ───────────────
create or replace function private.secondo_fattore_verificato()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with j as (
    select auth.jwt() ->> 'aal' as aal,
           nullif(auth.jwt() ->> 'session_id', '')::uuid as sid
  )
  select coalesce((
    select j.aal = 'aal2' and not exists (
      select 1 from public.dispositivi d
       where d.session_id = j.sid and d.revocato is not null)
    from j
  ), false)
$$;
revoke all on function private.secondo_fattore_verificato() from public, anon;
grant execute on function private.secondo_fattore_verificato() to authenticated;

-- l'app chiede «questa sessione può cambiare le impostazioni avanzate?»
create or replace function public.accesso_avanzato()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select private.secondo_fattore_verificato() $$;
revoke all on function public.accesso_avanzato() from public, anon;
grant execute on function public.accesso_avanzato() to authenticated;

-- ─────────────── chiavi e PC: le modifiche chiedono il codice ───────────────
drop policy if exists avanzate_modifica on public.dispositivi;
create policy avanzate_modifica on public.dispositivi
  as restrictive for update to authenticated
  using ((select private.secondo_fattore_verificato()))
  with check ((select private.secondo_fattore_verificato()));

drop policy if exists avanzate_elimina on public.dispositivi;
create policy avanzate_elimina on public.dispositivi
  as restrictive for delete to authenticated
  using ((select private.secondo_fattore_verificato()));

drop policy if exists avanzate_elimina on public.sessioni_approvate;
create policy avanzate_elimina on public.sessioni_approvate
  as restrictive for delete to authenticated
  using ((select private.secondo_fattore_verificato()));

commit;

-- Verifica (facoltativa), da una sessione dell'app:
--   select public.accesso_forte();     -- true con la sola password
--   select public.accesso_avanzato();  -- true solo dopo il codice dell'authenticator
