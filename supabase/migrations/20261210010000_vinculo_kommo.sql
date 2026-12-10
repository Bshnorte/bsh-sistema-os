-- Vínculo do cliente com o contato do Kommo (pedido do gestor, 10/12/2026).
-- Ao cadastrar ou mudar o celular, o sistema procura o contato no Kommo pelos
-- últimos 8 dígitos (o mesmo critério do Make). Achou 1: liga. Achou mais de 1:
-- guarda as opções e o atendente escolhe na ficha. Não achou: cria o contato
-- (só nome e celular, sem lead e SEM mensagem). Ao abrir a ficha de um cliente
-- antigo sem vínculo, só procura (não cria).
-- Nenhuma mensagem é enviada ao cliente: mensagens continuam só pelo Make.
--
-- Desfazer:
--   drop function if exists public.gravar_vinculo_kommo(uuid, bigint, text, jsonb, text);
--   alter table public.clientes drop column if exists kommo_contato_id,
--     drop column if exists kommo_situacao, drop column if exists kommo_opcoes,
--     drop column if exists kommo_verificado_em, drop column if exists kommo_celular;

alter table public.clientes
  add column kommo_contato_id   bigint,
  add column kommo_situacao     text check (kommo_situacao in ('ligado', 'varios', 'nao_achado', 'erro')),
  add column kommo_opcoes       jsonb,
  add column kommo_verificado_em timestamptz,
  add column kommo_celular      text;

comment on column public.clientes.kommo_contato_id is 'ID do contato no Kommo (ligado pelo celular).';
comment on column public.clientes.kommo_situacao is 'ligado | varios (atendente escolhe) | nao_achado | erro';
comment on column public.clientes.kommo_opcoes is 'Contatos do Kommo com o mesmo celular, para o atendente escolher (id, nome).';
comment on column public.clientes.kommo_celular is 'Celular usado na última verificação; se o celular mudar, verifica de novo.';

-- Única forma de gravar o vínculo. Só usuário ativo.
create function public.gravar_vinculo_kommo(
  p_cliente uuid,
  p_kommo_id bigint,
  p_situacao text,
  p_opcoes jsonb,
  p_celular text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes bigint;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if p_situacao not in ('ligado', 'varios', 'nao_achado', 'erro') then
    raise exception 'SITUACAO_INVALIDA' using errcode = 'P0001';
  end if;
  if (p_situacao = 'ligado') <> (p_kommo_id is not null) then
    raise exception 'VINCULO_INCOERENTE' using errcode = 'P0001';
  end if;
  select kommo_contato_id into v_antes from public.clientes where id = p_cliente;
  if not found then
    raise exception 'CLIENTE_NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  update public.clientes
     set kommo_contato_id = p_kommo_id,
         kommo_situacao = p_situacao,
         kommo_opcoes = case when p_situacao = 'varios' then p_opcoes else null end,
         kommo_verificado_em = now(),
         kommo_celular = p_celular
   where id = p_cliente;
  if p_kommo_id is not null and v_antes is distinct from p_kommo_id then
    perform public.registrar_evento('cliente_ligado_ao_kommo', p_cliente, null, null,
      jsonb_build_object('kommo_contato_id', p_kommo_id));
  end if;
end;
$$;
revoke execute on function public.gravar_vinculo_kommo(uuid, bigint, text, jsonb, text) from public, anon;
grant execute on function public.gravar_vinculo_kommo(uuid, bigint, text, jsonb, text) to authenticated;
