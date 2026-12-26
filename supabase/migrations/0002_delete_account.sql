-- Видалення власного акаунта разом з усіма його даними на сервері.
-- Виконати один раз у Supabase → SQL Editor, після 0001_sync.sql.

begin;

-- Чий акаунт видаляти, вирішує сервер за входом: передати чужий номер неможливо.
create function private.delete_account() returns void
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
-- Пароль треба ввести щойно: розблокованого телефона чи вкраденої сесії не досить.
max_age_seconds constant integer := 600;
    me constant uuid := auth.uid();
    signed_in_at bigint;
begin
    if me is null then
        raise exception 'sign_in_required' using errcode = '42501';
end if;

    -- Коли востаннє вводили пароль у цій сесії. Оновлення сесії цього часу не змінює.
select max((entry ->> 'timestamp')::numeric)::bigint into signed_in_at
from jsonb_array_elements(
             case jsonb_typeof(auth.jwt() -> 'amr') when 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
     ) as entry
where entry ->> 'method' = 'password';

if signed_in_at is null or signed_in_at < extract(epoch from clock_timestamp()) - max_age_seconds then
        raise exception 'password_required' using errcode = '42501';
end if;

    -- Записи синхронізації, лічильники й сесії зникають разом з акаунтом (on delete cascade).
delete from auth.users where id = me;
end;
$$;

revoke all on function private.delete_account() from public, anon;
grant execute on function private.delete_account() to authenticated;

-- Те, що викликає застосунок: лише передає прохання далі, без власних прав.
create function public.delete_account() returns void
    language sql
    security invoker
    set search_path = ''
as $$ select private.delete_account() $$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

commit;