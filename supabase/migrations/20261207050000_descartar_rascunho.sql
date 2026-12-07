-- Descartar rascunho de atendimento (pedido do gestor em 07/12/2026).
-- No balcão quase nunca fica rascunho: o cliente traz a máquina e a entrada
-- é feita na hora. Rascunho esquecido pode ser descartado: some da tela de
-- trabalho, mas NADA é apagado (a OS fica como "descartado" e as fotos já
-- enviadas continuam guardadas, como manda a regra de fotos imutáveis).
--
-- Desfazer (só se nenhuma OS tiver sido descartada ainda):
--   drop function if exists public.descartar_rascunho(uuid);
--   alter table public.ordens_servico drop column if exists descartado_em, drop column if exists descartado_por;
--   (o valor 'descartado' do tipo situacao_os não sai sem recriar o tipo; pode ficar sem uso)

alter type public.situacao_os add value if not exists 'descartado';

alter table public.ordens_servico
  add column if not exists descartado_em timestamptz,
  add column if not exists descartado_por uuid references public.usuarios (id);

create or replace function public.descartar_rascunho(p_ordem uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_fotos int;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao::text <> 'rascunho' then raise exception 'Só rascunho pode ser descartado'; end if;
  select count(*) into v_fotos from public.fotos where ordem_id = p_ordem;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set situacao = 'descartado'::public.situacao_os, descartado_em = now(),
         descartado_por = (select auth.uid()), atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('rascunho_descartado', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('codigo', o.codigo, 'fotos_guardadas', v_fotos));
end;
$$;
revoke execute on function public.descartar_rascunho(uuid) from public, anon;
grant execute on function public.descartar_rascunho(uuid) to authenticated;
