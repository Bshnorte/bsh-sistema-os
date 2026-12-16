-- Atendimento: estimativa de gasto por modelo e prazo do orçamento pela fila
-- (conceito BSH Pulse; pedido do gestor em 16/12/2026).
--
-- * estimativas_modelo: números de cada modelo (faixa de valor, aprovação, problemas
--   mais comuns), calculados 1x por dia a partir das OS do Bling já copiadas no banco.
--   Leitura: qualquer usuário ativo. Gravação: só o servidor.
-- * Rotina de madrugada (02:10 de Manaus) que pede ao sistema para recalcular. Usa o
--   mesmo endereço e segredo da atualização das OS (troca só o final do endereço).
-- * parametros_loja.orcamento_capacidade: orçamentos que a oficina faz por dia
--   (valor inicial 9). Só o gestor muda, na própria tela de Atendimento.
--
-- Nada é lido nem gravado no Bling.
--
-- Desfazer:
--   select cron.unschedule('estimativas-modelo') where exists (select 1 from cron.job where jobname = 'estimativas-modelo');
--   drop function if exists public.disparar_estimativas_modelo();
--   delete from public.parametros_loja where chave = 'orcamento_capacidade';
--   drop table if exists public.estimativas_modelo;

create table public.estimativas_modelo (
  chave        text primary key check (chave ~ '^[A-Z0-9]{3,80}$'),
  modelo       text not null,
  aprovadas    int not null,
  recusadas    int not null,
  dados        jsonb not null,
  calculado_em timestamptz not null default now()
);
comment on table public.estimativas_modelo is 'Estimativa de gasto por modelo (faixa, aprovação, problemas), recalculada 1x por dia a partir de os_bling. Só o servidor grava.';

alter table public.estimativas_modelo enable row level security;
revoke all on public.estimativas_modelo from anon, authenticated, public;
grant select on public.estimativas_modelo to authenticated;
grant select, insert, update, delete on public.estimativas_modelo to service_role;
create policy "usuario ativo le estimativas" on public.estimativas_modelo for select to authenticated
  using ((select public.eh_usuario_ativo()));

insert into public.parametros_loja (chave, valor, descricao) values
('orcamento_capacidade', '{"por_dia": 9}'::jsonb, 'Orçamentos que a oficina faz por dia útil (prazo do orçamento na entrada). Só o gestor muda.')
on conflict (chave) do nothing;

-- Chamado pela rotina: pede ao sistema para recalcular as estimativas.
create or replace function public.disparar_estimativas_modelo()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  select * into v from public.atualizacao_os_bling where id = 1;
  if not found or v.url is null then
    return;
  end if;
  perform net.http_post(
    url := replace(v.url, '/api/importacao/situacoes', '/api/importacao/estimativas'),
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 240000
  );
end;
$$;
revoke execute on function public.disparar_estimativas_modelo() from public, anon, authenticated;
grant execute on function public.disparar_estimativas_modelo() to service_role;

-- 06:10 UTC = 02:10 em Manaus.
select cron.schedule('estimativas-modelo', '10 6 * * *', 'select public.disparar_estimativas_modelo()');
