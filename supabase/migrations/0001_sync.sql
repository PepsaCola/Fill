-- Синхронізація Fill: сервер зберігає кожен запис як «конверт» — чий він, коли змінений і що всередині.
-- Вміст (payload) сервер не розбирає, тому нові поля й приватний режим не потребують переробки таблиці.
-- Виконати один раз у Supabase → SQL Editor.

begin;

create table public.sync_records (
                                     user_id uuid not null references auth.users (id) on delete cascade,
    -- Вид запису (tasks, money_entries…) і його спільний для всіх пристроїв номер.
                                     entity text not null check (entity ~ '^[a-z_]{1,40}$'),
    uid text not null check (octet_length(uid) between 1 and 1024),
    -- Номер зміни в межах акаунта. Пристрій пам'ятає останній отриманий і просить лише новіші.
    version bigint not null,
    -- Коли людина змінила запис, мс. З двох змін лишається новіша.
    changed_at bigint not null check (changed_at >= 0),
    deleted boolean not null,
    -- Версія формату: старий застосунок не чіпатиме записів, яких ще не розуміє.
    format smallint not null check (format > 0),
    -- Чи зашифровано вміст ключем користувача (приватний режим).
    encrypted boolean not null default false,
    payload jsonb,
    primary key (user_id, entity, uid),
    -- Від видаленого запису лишається тільки позначка, без вмісту.
    check (deleted = (payload is null)),
    check (payload is null or octet_length(payload::text) <= 65536)
);

create unique index sync_records_version on public.sync_records (user_id, version);

-- Кожен бачить лише свої записи. Напряму змінювати таблицю не може ніхто: лише через sync_push нижче.
alter table public.sync_records enable row level security;
revoke all on table public.sync_records from public, anon, authenticated;
grant select on table public.sync_records to authenticated;

create policy "Лише свої записи" on public.sync_records
    for select to authenticated
                   using ((select auth.uid()) = user_id);

-- Закрита схема: через API до неї не дістатися.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Лічильники акаунта: останній номер зміни й кількість записів.
create table private.sync_accounts (
                                       user_id uuid primary key references auth.users (id) on delete cascade,
                                       version bigint not null default 0,
                                       records integer not null default 0
);
alter table private.sync_accounts enable row level security;
revoke all on table private.sync_accounts from public, anon, authenticated;

-- Приймає зміни з пристрою. Чий запис, вирішує сервер за входом, а не те, що надіслав застосунок.
create function private.sync_push(changes jsonb) returns bigint
    language plpgsql
security definer
set search_path = ''
as $$
declare
max_changes constant integer := 500;
    max_records constant integer := 200000;
    me constant uuid := auth.uid();
    now_ms constant bigint := floor(extract(epoch from clock_timestamp()) * 1000);
    last_version bigint;
    total integer;
    added integer;
begin
    if me is null then
        raise exception 'sign_in_required' using errcode = '42501';
end if;
    if changes is null or jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > max_changes then
        raise exception 'bad_changes' using errcode = '22023';
end if;

    -- Рядок лічильника блокується до кінця запису: пристрої одного акаунта пишуть по черзі,
    -- тож номери змін зростають без «дірок», які інший пристрій міг би пропустити.
insert into private.sync_accounts (user_id) values (me) on conflict (user_id) do nothing;
select a.version, a.records into last_version, total
from private.sync_accounts a where a.user_id = me for update;

with incoming as (
    -- Якщо запис трапився двічі, беремо новішу зміну.
    select distinct on (c.item ->> 'entity', c.item ->> 'uid')
    c.item ->> 'entity' as entity,
    c.item ->> 'uid' as uid,
    -- Годинник пристрою може поспішати: зміни «з майбутнього» вважаємо теперішніми.
    least((c.item ->> 'changed_at')::bigint, now_ms) as changed_at,
    coalesce((c.item ->> 'deleted')::boolean, false) as deleted,
    (c.item ->> 'format')::smallint as format,
    coalesce((c.item ->> 'encrypted')::boolean, false) as encrypted,
    nullif(c.item -> 'payload', 'null'::jsonb) as payload,
    c.position
from jsonb_array_elements(changes) with ordinality as c (item, position)
order by c.item ->> 'entity', c.item ->> 'uid', (c.item ->> 'changed_at')::bigint desc
    ),
    saved as (
insert into public.sync_records as r
(user_id, entity, uid, version, changed_at, deleted, format, encrypted, payload)
select me, i.entity, i.uid, last_version + i.position, i.changed_at, i.deleted, i.format, i.encrypted,
    case when i.deleted then null else i.payload end
from incoming i
on conflict (user_id, entity, uid) do update set
    version = excluded.version,
    changed_at = excluded.changed_at,
    deleted = excluded.deleted,
    format = excluded.format,
    encrypted = excluded.encrypted,
    payload = excluded.payload
where excluded.changed_at > r.changed_at
    returning (r.xmax = 0) as is_new
    )
select count(*) filter (where is_new) into added from saved;

if total + added > max_records then
        raise exception 'too_many_records' using errcode = '54000';
end if;

    last_version := last_version + jsonb_array_length(changes);
update private.sync_accounts a
set version = last_version, records = total + added
where a.user_id = me;
return last_version;
end;
$$;

revoke all on function private.sync_push(jsonb) from public, anon;
grant execute on function private.sync_push(jsonb) to authenticated;

-- Те, що викликає застосунок: лише передає зміни далі, без власних прав.
create function public.sync_push(changes jsonb) returns bigint
    language sql
    security invoker
set search_path = ''
as $$ select private.sync_push(changes) $$;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

commit;