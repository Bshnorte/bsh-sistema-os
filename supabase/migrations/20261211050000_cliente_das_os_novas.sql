-- Cliente das OS novas do Bling (pedido do gestor aprovado em 11/12/2026).
--
-- A atualização de 5 em 5 minutos traz as OS novas do Bling, mas o cliente só era ligado se
-- já existisse na base (a carga de clientes foi feita uma vez, em 08/12). OS de cliente novo,
-- aberta direto no Bling, ficava "Cliente não ligado". Agora, a cada rodada, o servidor lê o
-- contato no Bling (só leitura) e:
--   * se já há UM cliente com o mesmo celular e sem contato do Bling, liga esse cliente;
--   * senão cria o cliente com as mesmas regras da carga de 08/12 (nome + celular; CPF/CNPJ
--     opcional; sem celular ou CPF/CNPJ repetido = não cria).
-- clientes_bling_auto guarda o resultado por contato para não reler o mesmo contato toda rodada.
-- Nada é gravado no Bling.
--
-- Desfazer:
--   drop function if exists public.contatos_para_trazer(int);
--   drop function if exists public.cliente_do_contato_bling(bigint);
--   drop table if exists public.clientes_bling_auto;

create table public.clientes_bling_auto (
  contato_bling_id bigint primary key,
  resultado        text not null check (resultado in ('criado', 'ligado_pelo_celular', 'ja_existia', 'sem_celular', 'documento_repetido', 'nao_encontrado', 'erro')),
  cliente_id       uuid references public.clientes (id),
  tentativas       int not null default 1,
  em               timestamptz not null default now()
);
comment on table public.clientes_bling_auto is 'Atualização de 5 min: cliente trazido do contato do Bling das OS novas (resultado por contato). Só o servidor usa.';
alter table public.clientes_bling_auto enable row level security;
revoke all on public.clientes_bling_auto from anon, authenticated, public, service_role;
grant select, insert, update on public.clientes_bling_auto to service_role;

-- Contatos de OS sem cliente que valem uma tentativa agora: OS abertas ou dos últimos 60 dias,
-- contato não tentado (ou erro/não encontrado há mais de 1 dia, até 5 vezes) e que a carga de
-- 08/12 não descartou (sem celular / CPF repetido).
create or replace function public.contatos_para_trazer(p_limite int)
returns bigint[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.contato_bling_id), '{}')
    from (
      select o.contato_bling_id, max(o.data) as ultima
        from public.os_bling o
       where o.cliente_id is null
         and o.contato_bling_id is not null
         and (o.data >= current_date - 60
              or o.situacao_id <> all (array[641, 656, 44931, 48153, 56829, 45554, 800240]))
         and not exists (select 1 from public.clientes c where c.bling_contato_id = o.contato_bling_id)
         and not exists (select 1 from public.clientes_bling_tentativas t
                          where t.contato_bling_id = o.contato_bling_id and t.resultado in ('sem_celular', 'documento_repetido'))
         and not exists (select 1 from public.clientes_bling_auto a
                          where a.contato_bling_id = o.contato_bling_id
                            and (a.resultado not in ('erro', 'nao_encontrado') or a.em > now() - interval '1 day' or a.tentativas >= 5))
       group by o.contato_bling_id
       order by ultima desc nulls last
       limit greatest(1, least(p_limite, 50))
    ) x;
$$;
revoke execute on function public.contatos_para_trazer(int) from public, anon, authenticated;
grant execute on function public.contatos_para_trazer(int) to service_role;

-- Liga ou cria o cliente a partir da cópia do contato (contatos_bling, gravada pelo servidor).
create or replace function public.cliente_do_contato_bling(p_bling_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.contatos_bling;
  v_cliente uuid;
  v_celular text;
  v_doc text;
  v_res text;
  v_iguais uuid[];
begin
  select id into v_cliente from public.clientes where bling_contato_id = p_bling_id;
  if found then
    v_res := 'ja_existia';
  else
    select * into v_c from public.contatos_bling where bling_id = p_bling_id;
    if not found then
      v_res := 'nao_encontrado';
    else
      v_celular := public.celular_do_bling(v_c.celular, v_c.telefone);
      v_doc := public.so_digitos(v_c.documento);
      if v_doc is not null and not (v_doc ~ '^\d{11}$|^\d{14}$' and public.documento_valido(v_doc)) then
        v_doc := null;  -- CPF/CNPJ é opcional: inválido no Bling não impede
      end if;
      if v_celular is null then
        v_res := 'sem_celular';
      else
        select array_agg(id) into v_iguais from public.clientes where celular = v_celular and bling_contato_id is null;
        if cardinality(v_iguais) = 1 then
          -- Cliente já cadastrado no sistema novo, ainda sem o contato do Bling: liga.
          v_cliente := v_iguais[1];
          update public.clientes set bling_contato_id = p_bling_id where id = v_cliente;
          perform public.registrar_evento('cliente_ligado_ao_bling', v_cliente, null, null,
            jsonb_build_object('bling_contato_id', p_bling_id, 'origem', 'OS nova do Bling, mesmo celular'));
          v_res := 'ligado_pelo_celular';
        elsif v_doc is not null and exists (select 1 from public.clientes where documento = v_doc) then
          v_res := 'documento_repetido';
        else
          insert into public.clientes (nome, tipo_pessoa, documento, celular, bling_contato_id)
          values (
            left(btrim(regexp_replace(coalesce(nullif(btrim(v_c.nome), ''), '(sem nome)'), '\s+', ' ', 'g')), 150),
            case when v_c.tipo = 'J' then 'juridica' else 'fisica' end::public.tipo_pessoa,
            v_doc, v_celular, p_bling_id
          )
          returning id into v_cliente;
          perform public.registrar_evento('cliente_trazido_do_bling', v_cliente, null, null,
            jsonb_build_object('bling_contato_id', p_bling_id, 'origem', 'OS nova do Bling (atualização de 5 min)'));
          v_res := 'criado';
        end if;
      end if;
    end if;
  end if;
  insert into public.clientes_bling_auto (contato_bling_id, resultado, cliente_id)
  values (p_bling_id, v_res, v_cliente)
  on conflict (contato_bling_id) do update
     set resultado = excluded.resultado, cliente_id = excluded.cliente_id,
         tentativas = public.clientes_bling_auto.tentativas + 1, em = now();
  return v_res;
end;
$$;
revoke execute on function public.cliente_do_contato_bling(bigint) from public, anon, authenticated;
grant execute on function public.cliente_do_contato_bling(bigint) to service_role;
