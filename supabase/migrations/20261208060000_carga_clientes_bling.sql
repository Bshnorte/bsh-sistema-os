-- Clientes das OS importadas do Bling (OK do gestor em 08/12/2026), SOMENTE LEITURA no Bling.
-- Usa a mesma rotina da carga de OS (carga_os_bling + pg_cron + pg_net), com tipo 'clientes':
--   * cada contato das OS é lido uma vez no Bling (GET /contatos/{id});
--   * vira cliente da base nova com o mínimo: nome, celular, CPF/CNPJ (se válido) e tipo de pessoa;
--   * nunca duplica: a chave é o ID do contato no Bling, e CPF/CNPJ repetido não cria outro;
--   * sem celular ou telefone válido não dá para criar (celular é obrigatório): fica anotado;
--   * no fim de cada lote as OS são ligadas ao cliente (ligar_os_bling_clientes).
--
-- Desfazer:
--   drop function if exists public.religar_rotina_carga();
--   drop function if exists public.importar_cliente_bling_servidor(bigint, uuid);
--   drop function if exists public.proximos_contatos_sem_cliente(uuid, int);
--   drop function if exists public.contar_contatos_sem_cliente();
--   drop function if exists public.iniciar_carga_bling(text, text, uuid);
--   drop table if exists public.clientes_bling_tentativas;
--   alter table public.carga_os_bling drop column tipo, drop column sem_celular, drop column documento_repetido, drop column ligadas;

alter table public.carga_os_bling
  add column tipo text not null default 'os' check (tipo in ('os', 'clientes')),
  add column sem_celular int not null default 0,
  add column documento_repetido int not null default 0,
  add column ligadas int;

-- O que já foi tentado em cada carga de clientes (para não repetir e para conferir depois).
create table public.clientes_bling_tentativas (
  contato_bling_id bigint not null,
  carga_id         uuid not null references public.carga_os_bling (id),
  resultado        text not null check (resultado in ('criado', 'ja_existia', 'sem_celular', 'documento_repetido', 'nao_encontrado', 'erro')),
  cliente_id       uuid references public.clientes (id),
  em               timestamptz not null default now(),
  primary key (contato_bling_id, carga_id)
);
comment on table public.clientes_bling_tentativas is 'Carga de clientes das OS do Bling: resultado por contato. Só o servidor lê e grava.';
alter table public.clientes_bling_tentativas enable row level security;
revoke all on public.clientes_bling_tentativas from anon, authenticated, public;
grant select, insert, update on public.clientes_bling_tentativas to service_role;

-- Começa uma carga do tipo pedido (pausa a que estiver rodando) e agenda a rotina.
create or replace function public.iniciar_carga_bling(p_tipo text, p_url text, p_usuario uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_tipo not in ('os', 'clientes') then
    raise exception 'Tipo inválido';
  end if;
  if p_url !~ '^https?://[^ ]+$' then
    raise exception 'URL inválida';
  end if;
  update public.carga_os_bling set situacao = 'pausada', atualizado_em = now() where situacao = 'rodando';
  insert into public.carga_os_bling (tipo, url, segredo, criado_por)
  values (p_tipo, p_url, encode(extensions.gen_random_bytes(32), 'hex'), p_usuario)
  returning id into v_id;
  perform cron.schedule('carga-os-bling', '* * * * *', 'select public.disparar_carga_os_bling()');
  return v_id;
end;
$$;
revoke execute on function public.iniciar_carga_bling(text, text, uuid) from public, anon, authenticated;
grant execute on function public.iniciar_carga_bling(text, text, uuid) to service_role;

-- Quantos contatos das OS ainda não são cliente da base nova.
create or replace function public.contar_contatos_sem_cliente()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct o.contato_bling_id)::int
    from public.os_bling o
   where o.contato_bling_id is not null
     and not exists (select 1 from public.clientes c where c.bling_contato_id = o.contato_bling_id);
$$;
revoke execute on function public.contar_contatos_sem_cliente() from public, anon, authenticated;
grant execute on function public.contar_contatos_sem_cliente() to service_role;

-- Próximos contatos a tentar nesta carga (ainda sem cliente e não tentados nela).
create or replace function public.proximos_contatos_sem_cliente(p_carga uuid, p_limite int)
returns bigint[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.contato_bling_id), '{}')
    from (
      select distinct o.contato_bling_id
        from public.os_bling o
       where o.contato_bling_id is not null
         and not exists (select 1 from public.clientes c where c.bling_contato_id = o.contato_bling_id)
         and not exists (select 1 from public.clientes_bling_tentativas t
                          where t.contato_bling_id = o.contato_bling_id and t.carga_id = p_carga)
       order by o.contato_bling_id
       limit greatest(p_limite, 0)
    ) x;
$$;
revoke execute on function public.proximos_contatos_sem_cliente(uuid, int) from public, anon, authenticated;
grant execute on function public.proximos_contatos_sem_cliente(uuid, int) to service_role;

-- Cria o cliente a partir do contato já lido (contatos_bling). Mesmas regras de
-- importar_cliente_bling (tela), sem usuário logado. Devolve o resultado.
create or replace function public.importar_cliente_bling_servidor(p_bling_id bigint, p_carga uuid)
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
          jsonb_build_object('bling_contato_id', p_bling_id, 'origem', 'carga das OS do Bling'));
        v_res := 'criado';
      end if;
    end if;
  end if;
  insert into public.clientes_bling_tentativas (contato_bling_id, carga_id, resultado, cliente_id)
  values (p_bling_id, p_carga, v_res, v_cliente)
  on conflict (contato_bling_id, carga_id) do update set resultado = excluded.resultado, cliente_id = excluded.cliente_id, em = now();
  return v_res;
end;
$$;
revoke execute on function public.importar_cliente_bling_servidor(bigint, uuid) from public, anon, authenticated;
grant execute on function public.importar_cliente_bling_servidor(bigint, uuid) to service_role;

-- Liga de novo a rotina (Continuar depois de ela ter se desligado).
create or replace function public.religar_rotina_carga()
returns void
language sql
security definer
set search_path = ''
as $$
  select cron.schedule('carga-os-bling', '* * * * *', 'select public.disparar_carga_os_bling()');
$$;
revoke execute on function public.religar_rotina_carga() from public, anon, authenticated;
grant execute on function public.religar_rotina_carga() to service_role;
