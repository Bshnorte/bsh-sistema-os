-- Congelar OS no PCP (gestor, 01/01/2027, "Evolução do PCP", item 10). Enquanto congelada, a OS fica fora da
-- programação e ninguém começa orçamento, lavagem, montagem ou remontagem dela. Situação do Bling, sacola, peças
-- compradas e data combinada não mudam. Nada vai ao Bling. Pode rodar de novo sem problema.
--
-- Desfazer:
--   drop trigger if exists oficina_trabalhos_gelo on public.oficina_trabalhos;
--   drop function if exists public.oficina_nao_comeca_congelada(); drop function if exists public.oficina_congelar(bigint, date, text, uuid);
--   drop function if exists public.oficina_congelada(bigint); drop table if exists public.oficina_congelamentos;

begin;

create table if not exists public.oficina_congelamentos (
  id            bigint generated always as identity primary key,
  bling_id      bigint not null references public.os_bling (bling_id) on delete cascade,
  motivo        text not null check (char_length(btrim(motivo)) between 3 and 300),
  -- Dia em que volta sozinha para a programação. Vazio = até alguém descongelar.
  ate           date,
  em            timestamptz not null default now(),
  por           uuid references public.usuarios (id) on delete set null,
  liberada_em   timestamptz,
  liberada_por  uuid references public.usuarios (id) on delete set null,
  -- data = chegou o dia; manual = alguém descongelou; saiu = a OS saiu da oficina no Bling.
  liberada_como text check (liberada_como in ('data', 'manual', 'saiu'))
);
comment on table public.oficina_congelamentos is 'OS congeladas no PCP e o histórico: cada linha é um congelamento. Só o servidor lê e grava.';
create unique index if not exists oficina_congelamentos_uma on public.oficina_congelamentos (bling_id) where liberada_em is null;
create index if not exists oficina_congelamentos_os on public.oficina_congelamentos (bling_id, em desc);
alter table public.oficina_congelamentos enable row level security;
revoke all on public.oficina_congelamentos from anon, authenticated, public;
grant select, insert, update, delete on public.oficina_congelamentos to service_role;

-- Está congelada hoje, no relógio de Manaus?
create or replace function public.oficina_congelada(p_os bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.oficina_congelamentos
    where bling_id = p_os and liberada_em is null and (ate is null or ate > (now() at time zone 'America/Manaus')::date));
$$;

-- Congela, ou muda o prazo e o motivo de quem já está congelada. 'ok', 'mudou' ou 'em_curso' (alguém está com a máquina:
-- não mexe). A trava é a mesma do gatilho abaixo: congelar e começar ao mesmo tempo nunca valem os dois.
create or replace function public.oficina_congelar(p_os bigint, p_ate date, p_motivo text, p_por uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('oficina_gelo'), hashtext(p_os::text));
  if p_ate is not null and p_ate <= (now() at time zone 'America/Manaus')::date then raise exception 'data passada'; end if;
  if exists (select 1 from public.oficina_trabalhos where bling_id = p_os and fim is null) then return 'em_curso'; end if;
  update public.oficina_congelamentos set liberada_em = now(), liberada_como = 'data'
    where bling_id = p_os and liberada_em is null and ate <= (now() at time zone 'America/Manaus')::date;
  update public.oficina_congelamentos set ate = p_ate, motivo = btrim(p_motivo) where bling_id = p_os and liberada_em is null;
  if found then return 'mudou'; end if;
  insert into public.oficina_congelamentos (bling_id, ate, motivo, por) values (p_os, p_ate, btrim(p_motivo), p_por);
  return 'ok';
end $$;

create or replace function public.oficina_nao_comeca_congelada()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('oficina_gelo'), hashtext(new.bling_id::text));
  if public.oficina_congelada(new.bling_id) then raise exception 'OS congelada'; end if;
  return new;
end $$;
drop trigger if exists oficina_trabalhos_gelo on public.oficina_trabalhos;
create trigger oficina_trabalhos_gelo before insert on public.oficina_trabalhos for each row when (new.fim is null) execute function public.oficina_nao_comeca_congelada();

revoke all on function public.oficina_congelada(bigint) from public, anon, authenticated;
revoke all on function public.oficina_congelar(bigint, date, text, uuid) from public, anon, authenticated;
revoke all on function public.oficina_nao_comeca_congelada() from public, anon, authenticated;
grant execute on function public.oficina_congelada(bigint) to service_role;
grant execute on function public.oficina_congelar(bigint, date, text, uuid) to service_role;

commit;
notify pgrst, 'reload schema';
