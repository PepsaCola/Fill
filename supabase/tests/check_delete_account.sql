-- Перевірка видалення акаунта на двох вигаданих акаунтах. Нічого не лишає: усе скасовується в кінці.
-- Виконати в Supabase → SQL Editor. Результат — таблиця; у кожному рядку має бути ✅.

create temporary table if not exists delete_check (n serial, перевірка text, результат text);
truncate delete_check restart identity;

do $$
declare
ann constant uuid := gen_random_uuid();
    bob constant uuid := gen_random_uuid();
    owner_role constant text := current_user;
    now_s constant bigint := floor(extract(epoch from clock_timestamp()));
    results text[] := '{}';
    found_count integer;
    attempt record;
    blocked boolean;
begin
    -- Внутрішній блок завершується помилкою навмисно: так база скасовує все, що він зробив.
begin
insert into auth.users (id, email) values
                                       (ann, ann || '@test.invalid'), (bob, bob || '@test.invalid');

-- В обох акаунтах є по запису.
execute 'set local role authenticated';
perform set_config('request.jwt.claims', json_build_object('sub', bob, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', bob::text, true);
        perform public.sync_push('[{"entity":"tasks","uid":"b1","changed_at":1000,"format":1,"payload":{"title":"Богдан"}}]');
        perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', ann::text, true);
        perform public.sync_push('[{"entity":"tasks","uid":"a1","changed_at":1000,"format":1,"payload":{"title":"Анна"}}]');

        -- Без щойно введеного пароля акаунт не видаляється.
for attempt in
select * from (values
                   ('без часу входу', null::json),
                   ('пароль введено годину тому', json_build_array(json_build_object('method', 'password', 'timestamp', now_s - 3600))),
                   ('вхід без пароля', json_build_array(json_build_object('method', 'otp', 'timestamp', now_s)))
              ) as list (title, amr)
    loop
            perform set_config('request.jwt.claims',
                json_build_object('sub', ann, 'role', 'authenticated', 'amr', attempt.amr)::text, true);
blocked := false;
begin
                perform public.delete_account();
exception when insufficient_privilege then
                blocked := true;
end;
            results := results || (case when blocked then '✅' else '❌' end || ' Не видаляється: ' || attempt.title);
end loop;

        -- Без входу — теж.
execute 'set local role anon';
perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('request.jwt.claim.sub', '', true);
        blocked := false;
begin
            perform public.delete_account();
exception when insufficient_privilege then
            blocked := true;
end;
        results := results || (case when blocked then '✅' else '❌' end || ' Не видаляється: без входу');

execute format('set local role %I', owner_role);
select count(*) into found_count from auth.users where id in (ann, bob);
results := results || (case when found_count = 2 then '✅' else '❌' end || ' Після цих спроб обидва акаунти на місці');

        -- Анна щойно ввела пароль і видаляє свій акаунт.
execute 'set local role authenticated';
perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated',
            'amr', json_build_array(json_build_object('method', 'password', 'timestamp', now_s)))::text, true);
        perform set_config('request.jwt.claim.sub', ann::text, true);
        perform public.delete_account();

execute format('set local role %I', owner_role);
select count(*) into found_count from auth.users where id = ann;
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Акаунт видалено');
select (select count(*) from public.sync_records where user_id = ann)
           + (select count(*) from private.sync_accounts where user_id = ann) into found_count;
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Разом з ним зникли всі його дані');
select (select count(*) from auth.users where id = bob)
           + (select count(*) from public.sync_records where user_id = bob) into found_count;
results := results || (case when found_count = 2 then '✅' else '❌' end || ' Чужий акаунт і його дані не зачеплено');

        raise exception 'undo' using errcode = 'P0999';
exception when sqlstate 'P0999' then
        null;
end;

select count(*) into found_count from auth.users where id in (ann, bob);
results := results || (case when found_count = 0 then '✅' else '❌' end || ' Тестові акаунти прибрано');

insert into delete_check (результат, перевірка)
select split_part(line, ' ', 1), substr(line, length(split_part(line, ' ', 1)) + 2) from unnest(results) as line;
end;
$$;

select результат, перевірка from delete_check order by n;