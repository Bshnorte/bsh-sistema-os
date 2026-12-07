-- Endereço em partes (pedido do gestor, 07/12/2026): número, complemento,
-- bairro, cidade e UF, todos opcionais. "endereco" continua sendo a rua.
-- Separados porque o contato do Bling guarda cada parte num campo.

alter table public.clientes
  add column endereco_numero text check (endereco_numero is null or char_length(endereco_numero) <= 20),
  add column complemento     text check (complemento is null or char_length(complemento) <= 100),
  add column bairro          text check (bairro is null or char_length(bairro) <= 100),
  add column cidade          text check (cidade is null or char_length(cidade) <= 100),
  add column uf              text check (uf is null or uf ~ '^[A-Z]{2}$');

grant insert (endereco_numero, complemento, bairro, cidade, uf) on public.clientes to authenticated;
grant update (endereco_numero, complemento, bairro, cidade, uf) on public.clientes to authenticated;

create or replace function public.criar_cliente(p jsonb, p_motivo_outro_cliente text default null)
returns public.clientes
language plpgsql
set search_path = ''
as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g'));
  v_celular text := public.so_digitos(p ->> 'celular');
  v_documento text := public.so_digitos(p ->> 'documento');
  v_semelhantes jsonb;
  v_novo public.clientes;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if v_documento is not null and exists (select 1 from public.clientes where documento = v_documento) then
    raise exception 'DOCUMENTO_REPETIDO' using errcode = 'P0001';
  end if;

  select jsonb_agg(s.id) into v_semelhantes
  from public.clientes_semelhantes(v_nome, v_celular, v_documento) s;

  if v_semelhantes is not null and nullif(btrim(coalesce(p_motivo_outro_cliente, '')), '') is null then
    raise exception 'SEMELHANTES' using errcode = 'P0001';
  end if;

  if v_semelhantes is not null then
    perform set_config('bsh.motivo_cliente_distinto', btrim(p_motivo_outro_cliente), true);
    perform set_config('bsh.clientes_semelhantes', v_semelhantes::text, true);
  end if;

  insert into public.clientes (nome, tipo_pessoa, documento, celular, email, cep, endereco,
                               endereco_numero, complemento, bairro, cidade, uf)
  values (
    v_nome,
    coalesce(nullif(p ->> 'tipo_pessoa', ''), 'fisica')::public.tipo_pessoa,
    v_documento,
    v_celular,
    nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''),
    public.so_digitos(p ->> 'cep'),
    nullif(btrim(coalesce(p ->> 'endereco', '')), ''),
    nullif(btrim(coalesce(p ->> 'endereco_numero', '')), ''),
    nullif(btrim(coalesce(p ->> 'complemento', '')), ''),
    nullif(btrim(coalesce(p ->> 'bairro', '')), ''),
    nullif(btrim(coalesce(p ->> 'cidade', '')), ''),
    nullif(upper(btrim(coalesce(p ->> 'uf', ''))), '')
  )
  returning * into v_novo;

  perform set_config('bsh.motivo_cliente_distinto', '', true);
  perform set_config('bsh.clientes_semelhantes', '', true);
  return v_novo;
end;
$$;
revoke execute on function public.criar_cliente(jsonb, text) from public, anon;
grant execute on function public.criar_cliente(jsonb, text) to authenticated;
