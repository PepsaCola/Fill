-- Перевірка захисту синхронізації на двох вигаданих акаунтах. Нічого не лишає: усе скасовується в кінці.
-- Виконати в Supabase → SQL Editor. Результат — таблиця; у кожному рядку має бути ✅.

create temporary table if not exists sync_check (n serial, перевірка text, результат text);
truncate sync_check restart identity;

do $$
declare
ann constant uuid := gen_random_uuid();
    bob constant uuid := gen_random_uuid();
    owner_role constant text := current_user;
    results text[] := '{}';
    found_count integer;
    found_text text;
    attack text;
    blocked boolean;
begin
    -- Внутрішній блок завершується помилкою навмисно: так база скасовує все, що він зробив.
begin
insert into auth.users (id, email) values
                                       (ann, ann || '@test.invalid'), (bob, bob || '@test.invalid');

-- Анна зберігає задачу.
execute 'set local role authenticated';
perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', ann::text, true);
        perform public.sync_push('[{"entity":"tasks","uid":"a1","changed_at":1000,"format":1,"payload":{"title":"Анна"}}]');
select count(*) into found_count from public.sync_records;
results := results || (case when found_count = 1 then '✅' else '❌' end || ' Свій запис видно');

        -- Богдан його не бачить і не може зачепити, навіть знаючи номер.
        perform set_config('request.jwt.claims', json_build_object('sub', bob, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', bob::text, true);
select count(*) into found_count from public.sync_records;
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Чужих записів не видно');
        perform public.sync_push(json_build_array(json_build_object(
            'entity', 'tasks', 'uid', 'a1', 'changed_at', 2000, 'format', 1,
            'user_id', ann, 'payload', json_build_object('title', 'Богдан')))::jsonb);

        foreach attack in array array[
            format('insert into public.sync_records (user_id, entity, uid, version, changed_at, deleted, format, payload) values (%L, ''tasks'', ''x'', 9, 1, false, 1, ''{}'')', ann),
            'update public.sync_records set changed_at = 1',
            'delete from public.sync_records',
            'select * from private.sync_accounts'
        ] loop
            blocked := false;
begin
execute attack;
exception when insufficient_privilege then
                blocked := true;
end;
            results := results || (case when blocked then '✅' else '❌' end || ' Заборонено: ' || split_part(attack, ' (', 1));
end loop;

        -- Без входу недоступно нічого.
execute 'set local role anon';
perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('request.jwt.claim.sub', '', true);
        foreach attack in array array[
            'select * from public.sync_records',
            'select public.sync_push(''[]'')'
        ] loop
            blocked := false;
begin
execute attack;
exception when insufficient_privilege then
                blocked := true;
end;
            results := results || (case when blocked then '✅' else '❌' end || ' Без входу заборонено: ' || attack);
end loop;

        -- Запис Анни лишився таким, як був.
execute format('set local role %I', owner_role);
select payload ->> 'title' into found_text from public.sync_records where user_id = ann and uid = 'a1';
results := results || (case when found_text = 'Анна' then '✅' else '❌' end || ' Чужий запис не змінився');

        -- Видалення акаунта прибирає всі його дані.
delete from auth.users where id = ann;
select count(*) into found_count from public.sync_records where user_id = ann;
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Разом з акаунтом зникають його дані');

        raise exception 'undo' using errcode = 'P0999';
exception when sqlstate 'P0999' then
        null;
end;

select count(*) into found_count from auth.users where id in (ann, bob);
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Тестові акаунти прибрано');

insert into sync_check (результат, перевірка)
select split_part(line, ' ', 1), substr(line, length(split_part(line, ' ', 1)) + 2) from unnest(results) as line;
end;
$$;

select результат, перевірка from sync_check order by n;