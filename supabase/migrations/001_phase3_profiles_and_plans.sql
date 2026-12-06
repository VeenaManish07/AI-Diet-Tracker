-- Phase 3: User nutrition profiles and saved diet plans
-- Safe for one-time execution on a fresh Phase 3 Supabase database.

create table public.profiles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    age smallint check (age is null or (age >= 10 and age <= 120)),
    weight numeric(5, 2) check (weight is null or (weight >= 30 and weight <= 300)),
    height numeric(5, 2) check (height is null or (height >= 100 and height <= 250)),
    goal text not null default '' check (char_length(goal) <= 200),
    activity text not null default '' check (char_length(activity) <= 200),
    dietary_restriction text not null default '' check (char_length(dietary_restriction) <= 200),
    custom_diet_note text not null default '' check (char_length(custom_diet_note) <= 300),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table public.diet_plans (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    client_id text not null check (char_length(client_id) between 1 and 100),
    source text not null default 'ai' check (source in ('ai', 'fallback', 'migrated')),
    profile jsonb not null check (jsonb_typeof(profile) = 'object'),
    summary jsonb not null check (jsonb_typeof(summary) = 'object'),
    meals jsonb not null check (jsonb_typeof(meals) = 'array'),
    tips jsonb not null default '[]'::jsonb check (jsonb_typeof(tips) = 'array'),
    display_date text check (display_date is null or char_length(display_date) <= 100),
    created_at timestamptz not null default now(),
    constraint diet_plans_user_client_id_unique unique (user_id, client_id)
);

create index idx_diet_plans_user_created
    on public.diet_plans (user_id, created_at desc);

create or replace function public.handle_phase3_profiles_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = pg_catalog.now();
    return new;
end;
$$;

create trigger trg_profiles_updated_at
    before update on public.profiles
    for each row
    execute function public.handle_phase3_profiles_updated_at();

alter table public.profiles enable row level security;
alter table public.diet_plans enable row level security;

create policy "profiles_select_own"
    on public.profiles
    for select
    to authenticated
    using ((select auth.uid()) = user_id);

create policy "profiles_insert_own"
    on public.profiles
    for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

create policy "profiles_update_own"
    on public.profiles
    for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "profiles_delete_own"
    on public.profiles
    for delete
    to authenticated
    using ((select auth.uid()) = user_id);

create policy "diet_plans_select_own"
    on public.diet_plans
    for select
    to authenticated
    using ((select auth.uid()) = user_id);

create policy "diet_plans_insert_own"
    on public.diet_plans
    for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

create policy "diet_plans_update_own"
    on public.diet_plans
    for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create policy "diet_plans_delete_own"
    on public.diet_plans
    for delete
    to authenticated
    using ((select auth.uid()) = user_id);

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.diet_plans to authenticated;
