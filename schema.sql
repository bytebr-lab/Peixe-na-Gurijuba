-- PEIXE NA GURIJUBA — configuração inicial Supabase
-- Execute este script inteiro no SQL Editor do Supabase.
-- Atenção: o telefone dos pescadores é exibido como contato comercial no catálogo público.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  phone text not null,
  location text,
  stall_name text,
  role text not null default 'fisher' check (role in ('fisher','buyer','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.fish_listings (
  id uuid primary key default gen_random_uuid(),
  fisher_id uuid not null references public.profiles(id) on delete cascade,
  fish_name text not null,
  description text,
  photo_url text,
  price_per_kg numeric(10,2) not null check (price_per_kg > 0),
  quantity_kg numeric(10,2) check (quantity_kg is null or quantity_kg >= 0),
  status text not null default 'available' check (status in ('available','order','sold_out','hidden')),
  pickup_location text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.fish_listings(id),
  buyer_id uuid references public.profiles(id) on delete set null,
  buyer_name text not null,
  buyer_phone text not null,
  quantity_kg numeric(10,2) not null check (quantity_kg > 0),
  notes text,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','completed','cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists fish_listings_status_idx on public.fish_listings(status);
create index if not exists fish_listings_fisher_idx on public.fish_listings(fisher_id);
create index if not exists orders_listing_idx on public.orders(listing_id);

alter table public.profiles enable row level security;
alter table public.fish_listings enable row level security;
alter table public.orders enable row level security;

-- Recria apenas as políticas deste projeto, para evitar políticas antigas permissivas.
drop policy if exists "Perfis públicos para leitura" on public.profiles;
drop policy if exists "Usuário cria o próprio perfil" on public.profiles;
drop policy if exists "Usuário altera o próprio perfil" on public.profiles;
drop policy if exists "Catálogo público" on public.fish_listings;
drop policy if exists "Pescador cria anúncio próprio" on public.fish_listings;
drop policy if exists "Pescador atualiza anúncio próprio" on public.fish_listings;
drop policy if exists "Pescador remove anúncio próprio" on public.fish_listings;
drop policy if exists "Comprador cria encomenda" on public.orders;
drop policy if exists "Partes consultam encomenda" on public.orders;
drop policy if exists "Pescador atualiza encomenda" on public.orders;
drop policy if exists "profile_select_public" on public.profiles;
drop policy if exists "profile_insert_own" on public.profiles;
drop policy if exists "profile_update_own" on public.profiles;
drop policy if exists "listing_select_public" on public.fish_listings;
drop policy if exists "listing_insert_own" on public.fish_listings;
drop policy if exists "listing_update_own" on public.fish_listings;
drop policy if exists "listing_delete_own" on public.fish_listings;
drop policy if exists "order_insert_authenticated" on public.orders;
drop policy if exists "order_select_parties" on public.orders;
drop policy if exists "order_update_fisher" on public.orders;

-- A tabela de perfil contém telefone comercial, que será público para contato via WhatsApp.
create policy "profile_select_public" on public.profiles for select using (true);
create policy "profile_insert_own" on public.profiles for insert to authenticated
  with check (auth.uid() = id and role = 'fisher');
create policy "profile_update_own" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

-- Impede que o próprio usuário defina ou altere sua função para admin.
create or replace function public.prevent_profile_role_escalation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' and new.role <> 'fisher' then
      raise exception 'A função do perfil não pode ser definida pelo cliente.';
    end if;
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'A função do perfil não pode ser alterada pelo cliente.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists prevent_profile_role_escalation on public.profiles;
create trigger prevent_profile_role_escalation before insert or update on public.profiles
for each row execute function public.prevent_profile_role_escalation();

create policy "listing_select_public" on public.fish_listings for select
  using (status in ('available','order') or auth.uid() = fisher_id);
create policy "listing_insert_own" on public.fish_listings for insert to authenticated
  with check (auth.uid() = fisher_id and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='fisher'));
create policy "listing_update_own" on public.fish_listings for update to authenticated
  using (auth.uid() = fisher_id) with check (auth.uid() = fisher_id);
create policy "listing_delete_own" on public.fish_listings for delete to authenticated
  using (auth.uid() = fisher_id);

-- Encomendas só podem ser criadas por usuário autenticado em nome próprio.
create policy "order_insert_authenticated" on public.orders for insert to authenticated
  with check (buyer_id = auth.uid());
create policy "order_select_parties" on public.orders for select to authenticated using (
  buyer_id = auth.uid() or exists(select 1 from public.fish_listings l where l.id=listing_id and l.fisher_id=auth.uid())
);
create policy "order_update_fisher" on public.orders for update to authenticated
  using (exists(select 1 from public.fish_listings l where l.id=listing_id and l.fisher_id=auth.uid()))
  with check (exists(select 1 from public.fish_listings l where l.id=listing_id and l.fisher_id=auth.uid()));

-- Permissões mínimas para a API acessar as tabelas com RLS ligado.
grant usage on schema public to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select on public.fish_listings to anon, authenticated;
grant insert, update, delete on public.fish_listings to authenticated;
grant select, insert, update on public.orders to authenticated;

-- STORAGE: crie antes um bucket público chamado fish-photos no painel Storage.
-- Estas políticas permitem upload/alteração/exclusão apenas na pasta cujo nome é o UID do usuário.
drop policy if exists "fisher_upload_own_photos" on storage.objects;
drop policy if exists "fisher_update_own_photos" on storage.objects;
drop policy if exists "fisher_delete_own_photos" on storage.objects;
drop policy if exists "public_read_fish_photos" on storage.objects;
create policy "public_read_fish_photos" on storage.objects for select using (bucket_id = 'fish-photos');
create policy "fisher_upload_own_photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fish-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "fisher_update_own_photos" on storage.objects for update to authenticated
  using (bucket_id = 'fish-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'fish-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "fisher_delete_own_photos" on storage.objects for delete to authenticated
  using (bucket_id = 'fish-photos' and (storage.foldername(name))[1] = auth.uid()::text);
