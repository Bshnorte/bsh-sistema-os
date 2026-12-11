-- Histórico de mudanças de situação das OS do Bling
-- (Painel de OS, pedaço 1; valores iniciais e pedaço autorizados pelo gestor em 11/12/2026).
--
-- O Bling não informa QUANDO uma OS mudou de situação, nem a data da aprovação.
-- A partir desta migração, toda vez que a cópia das OS (os_bling) muda de situação
-- (atualização de 5 em 5 minutos, releitura no Atendimento ou importação), o banco
-- anota a hora numa tabela própria. Nada muda no Bling.
--
-- origem:
--   'inicio_registro' = situação em que a OS aberta já estava quando o registro começou
--                       (o tempo real nessa situação é "pelo menos" desde então);
--   'nova'            = OS que apareceu na cópia depois do início do registro;
--   'mudanca'         = a situação mudou (hora em que o sistema viu a mudança, até ~5 min depois).
--
-- Desfazer:
--   drop trigger if exists os_bling_anotar_situacao_ins on public.os_bling;
--   drop trigger if exists os_bling_anotar_situacao_upd on public.os_bling;
--   drop function if exists public.anotar_situacao_os_bling();
--   drop table if exists public.os_bling_situacoes;

create table public.os_bling_situacoes (
  id                      bigint generated always as identity primary key,
  bling_id                bigint not null references public.os_bling (bling_id) on delete cascade,
  situacao_anterior_id    bigint,
  situacao_anterior_nome  text,
  situacao_id             bigint,
  situacao_nome           text,
  visto_em                timestamptz not null default now(),
  origem                  text not null check (origem in ('inicio_registro', 'nova', 'mudanca'))
);
create index os_bling_situacoes_os on public.os_bling_situacoes (bling_id, visto_em desc);
create index os_bling_situacoes_quando on public.os_bling_situacoes (visto_em desc);
comment on table public.os_bling_situacoes is 'Hora em que o sistema viu cada OS do Bling entrar numa situação. Gravada só pelo banco (gatilho em os_bling).';

alter table public.os_bling_situacoes enable row level security;
revoke all on public.os_bling_situacoes from anon, authenticated, public;
grant select on public.os_bling_situacoes to service_role, authenticated;
create policy "usuario ativo le historico de situacoes" on public.os_bling_situacoes for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- Gatilho: anota a situação nova. Roda como dono da tabela; ninguém grava direto.
create or replace function public.anotar_situacao_os_bling()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.situacao_id is not null then
      insert into public.os_bling_situacoes (bling_id, situacao_id, situacao_nome, origem)
      values (new.bling_id, new.situacao_id, new.situacao_nome, 'nova');
    end if;
  elsif new.situacao_id is distinct from old.situacao_id then
    insert into public.os_bling_situacoes (bling_id, situacao_anterior_id, situacao_anterior_nome, situacao_id, situacao_nome, origem)
    values (new.bling_id, old.situacao_id, old.situacao_nome, new.situacao_id, new.situacao_nome, 'mudanca');
  end if;
  return null;
end;
$$;
revoke execute on function public.anotar_situacao_os_bling() from public, anon, authenticated;

create trigger os_bling_anotar_situacao_ins
  after insert on public.os_bling
  for each row execute function public.anotar_situacao_os_bling();

create trigger os_bling_anotar_situacao_upd
  after update of situacao_id on public.os_bling
  for each row
  when (old.situacao_id is distinct from new.situacao_id)
  execute function public.anotar_situacao_os_bling();

-- Ponto de partida: as OS que ainda podem mudar (não finalizadas) ganham a situação
-- atual com origem 'inicio_registro'. Situações finais = SITUACOES_FINAIS em
-- src/lib/bling-situacoes.ts (Finalizada, sem conserto, Sucata, Vendida, Substituído
-- BOSCH, teste, DUMMY).
insert into public.os_bling_situacoes (bling_id, situacao_id, situacao_nome, origem)
select o.bling_id, o.situacao_id, o.situacao_nome, 'inicio_registro'
from public.os_bling o
where o.situacao_id is not null
  and not (o.situacao_id = any (array[641, 656, 44931, 48153, 56829, 45554, 800240]::bigint[]));
