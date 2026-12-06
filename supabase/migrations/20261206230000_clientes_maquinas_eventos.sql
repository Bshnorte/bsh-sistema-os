-- =====================================================================
-- Pedaço 2 da fundação: clientes, pessoas de contato, máquinas e eventos
-- Sistema de OS da BSH Norte — migração 0002
--
-- Spec da recepção v0.13: bloco Cliente, bloco Máquina, REC-09, REC-10,
-- REC-16; critérios CA-02, CA-03, CA-06 e CA-07.
--
-- Regras principais:
--   * Só nome e celular são obrigatórios no cliente (decisão 06/12/2026).
--   * CPF/CNPJ é opcional; se informado, os dígitos são validados e não
--     pode repetir (REC-09).
--   * Cliente nunca é unido nem duplicado sozinho: mesmo celular (últimos
--     8 dígitos) ou nome parecido exige escolha; "é outro cliente" exige
--     motivo, que fica gravado.
--   * Máquina com série é única por marca + série (REC-10). Troca de dono
--     só pela função trocar_dono_maquina, com motivo.
--   * Nada é apagado; toda inclusão e alteração vira evento com autor e
--     hora (REC-16, DAD-009). Eventos não podem ser alterados nem apagados.
--   * RLS ligado em todas as tabelas; só usuário ativo (gestor ou
--     vendedor) lê e grava. Sem login, nada.
--
-- Como desfazer (somente em DEV, apaga os dados destas tabelas):
--   drop table if exists public.eventos, public.contatos_cliente,
--     public.maquinas, public.clientes cascade;
--   drop function if exists public.eh_usuario_ativo(), public.so_digitos(text),
--     public.documento_valido(text), public.normalizar_texto(text),
--     public.normalizar_serie(text), public.registrar_evento(text, uuid, uuid, uuid, jsonb),
--     public.auditar_cliente(), public.auditar_maquina(), public.auditar_contato(),
--     public.eventos_imutaveis(), public.buscar_clientes(text),
--     public.clientes_semelhantes(text, text, text, uuid),
--     public.criar_cliente(jsonb, text), public.trocar_dono_maquina(uuid, uuid, text),
--     public.adicionar_nota_cliente(uuid, text, text), public.nomes_usuarios(),
--     public.diferenca(jsonb, jsonb, text[]);
--   drop sequence if exists public.seq_cliente, public.seq_maquina;
--   drop type if exists public.tipo_pessoa, public.tensao_maquina;
-- =====================================================================

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- Funções de apoio
-- ---------------------------------------------------------------------

-- Quem está logado é usuário ativo (gestor ou vendedor)?
create function public.eh_usuario_ativo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios u
    where u.id = (select auth.uid()) and u.ativo
  );
$$;
revoke execute on function public.eh_usuario_ativo() from public, anon;
grant execute on function public.eh_usuario_ativo() to authenticated;

create function public.so_digitos(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') $$;

-- Valida CPF (11 dígitos) ou CNPJ (14 dígitos) pelos dígitos verificadores.
create function public.documento_valido(p text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text := public.so_digitos(p);
  soma int;
  resto int;
  i int;
  pesos1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
begin
  if d is null then
    return true;  -- documento é opcional
  end if;
  if d ~ '^(\d)\1+$' then
    return false; -- 000.000.000-00 etc.
  end if;

  if length(d) = 11 then
    soma := 0;
    for i in 1..9 loop soma := soma + substr(d, i, 1)::int * (11 - i); end loop;
    resto := (soma * 10) % 11; if resto = 10 then resto := 0; end if;
    if resto <> substr(d, 10, 1)::int then return false; end if;
    soma := 0;
    for i in 1..10 loop soma := soma + substr(d, i, 1)::int * (12 - i); end loop;
    resto := (soma * 10) % 11; if resto = 10 then resto := 0; end if;
    return resto = substr(d, 11, 1)::int;
  elsif length(d) = 14 then
    soma := 0;
    for i in 1..12 loop soma := soma + substr(d, i, 1)::int * pesos1[i]; end loop;
    resto := soma % 11; resto := case when resto < 2 then 0 else 11 - resto end;
    if resto <> substr(d, 13, 1)::int then return false; end if;
    soma := 0;
    for i in 1..13 loop soma := soma + substr(d, i, 1)::int * pesos2[i]; end loop;
    resto := soma % 11; resto := case when resto < 2 then 0 else 11 - resto end;
    return resto = substr(d, 14, 1)::int;
  end if;
  return false;
end;
$$;

-- Texto para comparação: minúsculo, sem acento, espaços simples.
create function public.normalizar_texto(p text)
returns text
language sql
stable
set search_path = ''
as $$ select btrim(regexp_replace(lower(extensions.unaccent(coalesce(p, ''))), '\s+', ' ', 'g')) $$;

-- Série para comparação: só letras e números, maiúsculo.
create function public.normalizar_serie(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '') $$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create type public.tipo_pessoa as enum ('fisica', 'juridica');
create type public.tensao_maquina as enum ('127V', '220V', 'bateria', 'bivolt', 'outra');

create sequence public.seq_cliente;
create sequence public.seq_maquina;

create table public.clientes (
  id               uuid primary key default gen_random_uuid(),
  codigo           text not null unique default ('CLI-' || lpad(nextval('public.seq_cliente')::text, 6, '0')),
  nome             text not null check (char_length(btrim(nome)) between 2 and 150),
  tipo_pessoa      public.tipo_pessoa not null default 'fisica',
  documento        text check (documento is null or (documento ~ '^\d{11}$|^\d{14}$' and public.documento_valido(documento))),
  celular          text not null check (celular ~ '^\d{10,11}$'),
  celular_final8   text generated always as (right(celular, 8)) stored,
  email            text check (email is null or email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  cep              text check (cep is null or cep ~ '^\d{8}$'),
  endereco         text check (endereco is null or char_length(endereco) <= 300),
  bling_contato_id bigint unique,
  criado_em        timestamptz not null default now(),
  criado_por       uuid default auth.uid() references public.usuarios (id) on delete set null,
  atualizado_em    timestamptz not null default now(),
  atualizado_por   uuid references public.usuarios (id) on delete set null
);
create unique index clientes_documento_unico on public.clientes (documento) where documento is not null;
create index clientes_celular_final8 on public.clientes (celular_final8);
create index clientes_nome_trgm on public.clientes using gin (lower(nome) extensions.gin_trgm_ops);

comment on table public.clientes is 'Cliente (pessoa física ou empresa). Só nome e celular obrigatórios. Código BSH próprio + ID do contato no Bling.';

create table public.contatos_cliente (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references public.clientes (id),
  nome             text not null check (char_length(btrim(nome)) between 2 and 150),
  telefone         text check (telefone is null or telefone ~ '^\d{10,11}$'),
  entrega_maquina  boolean not null default false,
  decide_orcamento boolean not null default false,
  recebe_mensagens boolean not null default false,
  ativo            boolean not null default true,
  criado_em        timestamptz not null default now(),
  criado_por       uuid default auth.uid() references public.usuarios (id) on delete set null,
  atualizado_em    timestamptz not null default now(),
  atualizado_por   uuid references public.usuarios (id) on delete set null
);
create index contatos_cliente_cliente on public.contatos_cliente (cliente_id);

comment on table public.contatos_cliente is 'Quem entrega, quem decide o orçamento e quem recebe as mensagens, quando não é o próprio cliente.';

create table public.maquinas (
  id                uuid primary key default gen_random_uuid(),
  codigo            text not null unique default ('MAQ-' || lpad(nextval('public.seq_maquina')::text, 6, '0')),
  cliente_id        uuid not null references public.clientes (id),
  marca             text not null check (char_length(btrim(marca)) between 2 and 60),
  modelo            text not null check (char_length(btrim(modelo)) between 1 and 120),
  modelo_a_conferir boolean not null default false,
  tipo              text not null check (char_length(btrim(tipo)) between 2 and 80),
  sem_serie         boolean not null default false,
  numero_serie      text check (numero_serie is null or char_length(numero_serie) <= 80),
  serie_normalizada text generated always as (public.normalizar_serie(numero_serie)) stored,
  marca_normalizada text generated always as (lower(btrim(marca))) stored,
  tensao            public.tensao_maquina not null,
  criado_em         timestamptz not null default now(),
  criado_por        uuid default auth.uid() references public.usuarios (id) on delete set null,
  atualizado_em     timestamptz not null default now(),
  atualizado_por    uuid references public.usuarios (id) on delete set null,
  constraint maquina_serie_ou_sem_serie check (
    (sem_serie and numero_serie is null) or (not sem_serie and public.normalizar_serie(numero_serie) is not null)
  )
);
-- REC-10: marca + série identificam a máquina.
create unique index maquinas_marca_serie_unica on public.maquinas (marca_normalizada, serie_normalizada) where serie_normalizada is not null;
create index maquinas_cliente on public.maquinas (cliente_id);
create index maquinas_serie on public.maquinas (serie_normalizada);

comment on table public.maquinas is 'Máquina individual (unidade física). Única por marca + série. Dono atual em cliente_id; troca só com motivo.';

create table public.eventos (
  id          bigint generated always as identity primary key,
  tipo        text not null,
  cliente_id  uuid references public.clientes (id),
  maquina_id  uuid references public.maquinas (id),
  contato_id  uuid references public.contatos_cliente (id),
  usuario_id  uuid references public.usuarios (id),  -- usuários nunca são apagados, só desativados
  dados       jsonb not null default '{}'::jsonb,
  criado_em   timestamptz not null default now()
);
create index eventos_cliente on public.eventos (cliente_id, criado_em desc);
create index eventos_maquina on public.eventos (maquina_id, criado_em desc);

comment on table public.eventos is 'Linha do tempo: tudo que acontece, com autor e hora. Nunca alterado nem apagado (DAD-009). Fonte padronizada para a BSH BI.';

-- atualizado_em automático (função criada na migração 0001)
create trigger clientes_atualizado_em before update on public.clientes
  for each row execute function public.marcar_atualizado_em();
create trigger contatos_atualizado_em before update on public.contatos_cliente
  for each row execute function public.marcar_atualizado_em();
create trigger maquinas_atualizado_em before update on public.maquinas
  for each row execute function public.marcar_atualizado_em();

-- ---------------------------------------------------------------------
-- Eventos: gravados só pelo banco; imutáveis
-- ---------------------------------------------------------------------
create function public.registrar_evento(p_tipo text, p_cliente uuid, p_maquina uuid, p_contato uuid, p_dados jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.eventos (tipo, cliente_id, maquina_id, contato_id, usuario_id, dados)
  values (p_tipo, p_cliente, p_maquina, p_contato, (select auth.uid()), coalesce(p_dados, '{}'::jsonb));
$$;
revoke execute on function public.registrar_evento(text, uuid, uuid, uuid, jsonb) from public, anon, authenticated;

create function public.eventos_imutaveis()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Eventos não podem ser alterados nem apagados (DAD-009)';
end;
$$;
create trigger eventos_sem_alteracao before update or delete on public.eventos
  for each row execute function public.eventos_imutaveis();
create trigger eventos_sem_truncate before truncate on public.eventos
  for each statement execute function public.eventos_imutaveis();

-- Diferença entre a linha antiga e a nova, só nos campos que mudaram.
create function public.diferenca(p_antes jsonb, p_depois jsonb, p_ignorar text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('antes', p_antes -> k, 'depois', p_depois -> k)), '{}'::jsonb)
  from jsonb_object_keys(p_depois) k
  where not (k = any (p_ignorar)) and (p_antes -> k) is distinct from (p_depois -> k);
$$;

create function public.auditar_cliente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(current_setting('bsh.motivo_cliente_distinto', true), '');
  v_semelhantes text := nullif(current_setting('bsh.clientes_semelhantes', true), '');
  v_mudou jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.registrar_evento('cliente_cadastrado', new.id, null, null,
      jsonb_strip_nulls(jsonb_build_object(
        'codigo', new.codigo,
        'motivo_outro_cliente', v_motivo,
        'semelhantes', case when v_semelhantes is null then null else v_semelhantes::jsonb end)));
  else
    v_mudou := public.diferenca(to_jsonb(old), to_jsonb(new),
      array['atualizado_em', 'atualizado_por', 'celular_final8']);
    if v_mudou <> '{}'::jsonb then
      perform public.registrar_evento('cliente_alterado', new.id, null, null, jsonb_build_object('campos', v_mudou));
    end if;
  end if;
  return new;
end;
$$;
create trigger clientes_eventos after insert or update on public.clientes
  for each row execute function public.auditar_cliente();

create function public.auditar_contato()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mudou jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.registrar_evento('contato_cadastrado', new.cliente_id, null, new.id,
      jsonb_build_object('nome', new.nome));
  else
    v_mudou := public.diferenca(to_jsonb(old), to_jsonb(new), array['atualizado_em', 'atualizado_por']);
    if v_mudou <> '{}'::jsonb then
      perform public.registrar_evento('contato_alterado', new.cliente_id, null, new.id, jsonb_build_object('campos', v_mudou));
    end if;
  end if;
  return new;
end;
$$;
create trigger contatos_eventos after insert or update on public.contatos_cliente
  for each row execute function public.auditar_contato();

create function public.auditar_maquina()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mudou jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.registrar_evento('maquina_cadastrada', new.cliente_id, new.id, null,
      jsonb_build_object('codigo', new.codigo, 'marca', new.marca, 'modelo', new.modelo, 'serie', new.numero_serie));
  else
    if new.cliente_id is distinct from old.cliente_id then
      -- O evento de troca de dono é gravado pela função trocar_dono_maquina.
      if coalesce(current_setting('bsh.troca_de_dono', true), '') <> 'sim' then
        raise exception 'Troca de dono só pela função trocar_dono_maquina, com motivo';
      end if;
    end if;
    v_mudou := public.diferenca(to_jsonb(old), to_jsonb(new),
      array['atualizado_em', 'atualizado_por', 'cliente_id', 'serie_normalizada', 'marca_normalizada']);
    if v_mudou <> '{}'::jsonb then
      perform public.registrar_evento('maquina_alterada', new.cliente_id, new.id, null, jsonb_build_object('campos', v_mudou));
    end if;
  end if;
  return new;
end;
$$;
create trigger maquinas_eventos after insert or update on public.maquinas
  for each row execute function public.auditar_maquina();

-- ---------------------------------------------------------------------
-- RLS e permissões
-- ---------------------------------------------------------------------
alter table public.clientes enable row level security;
alter table public.contatos_cliente enable row level security;
alter table public.maquinas enable row level security;
alter table public.eventos enable row level security;

revoke all on table public.clientes, public.contatos_cliente, public.maquinas, public.eventos from anon, authenticated;
revoke all on sequence public.seq_cliente, public.seq_maquina from anon, authenticated;
grant usage on sequence public.seq_cliente, public.seq_maquina to authenticated;

-- Leitura: qualquer usuário ativo.
grant select on table public.clientes, public.contatos_cliente, public.maquinas, public.eventos to authenticated;

-- Inclusão e alteração só nos campos permitidos (código, datas, autor,
-- ID do Bling e dono da máquina não se alteram por aqui). Nada se apaga.
grant insert (nome, tipo_pessoa, documento, celular, email, cep, endereco) on public.clientes to authenticated;
grant update (nome, tipo_pessoa, documento, celular, email, cep, endereco, atualizado_por) on public.clientes to authenticated;
grant insert (cliente_id, nome, telefone, entrega_maquina, decide_orcamento, recebe_mensagens) on public.contatos_cliente to authenticated;
grant update (nome, telefone, entrega_maquina, decide_orcamento, recebe_mensagens, ativo, atualizado_por) on public.contatos_cliente to authenticated;
grant insert (cliente_id, marca, modelo, modelo_a_conferir, tipo, sem_serie, numero_serie, tensao) on public.maquinas to authenticated;
grant update (marca, modelo, modelo_a_conferir, tipo, sem_serie, numero_serie, tensao, atualizado_por) on public.maquinas to authenticated;

create policy "usuario ativo le clientes" on public.clientes for select to authenticated using ((select public.eh_usuario_ativo()));
create policy "usuario ativo cadastra clientes" on public.clientes for insert to authenticated with check ((select public.eh_usuario_ativo()));
create policy "usuario ativo altera clientes" on public.clientes for update to authenticated
  using ((select public.eh_usuario_ativo())) with check ((select public.eh_usuario_ativo()));

create policy "usuario ativo le contatos" on public.contatos_cliente for select to authenticated using ((select public.eh_usuario_ativo()));
create policy "usuario ativo cadastra contatos" on public.contatos_cliente for insert to authenticated with check ((select public.eh_usuario_ativo()));
create policy "usuario ativo altera contatos" on public.contatos_cliente for update to authenticated
  using ((select public.eh_usuario_ativo())) with check ((select public.eh_usuario_ativo()));

create policy "usuario ativo le maquinas" on public.maquinas for select to authenticated using ((select public.eh_usuario_ativo()));
create policy "usuario ativo cadastra maquinas" on public.maquinas for insert to authenticated with check ((select public.eh_usuario_ativo()));
create policy "usuario ativo altera maquinas" on public.maquinas for update to authenticated
  using ((select public.eh_usuario_ativo())) with check ((select public.eh_usuario_ativo()));

create policy "usuario ativo le eventos" on public.eventos for select to authenticated using ((select public.eh_usuario_ativo()));

-- ---------------------------------------------------------------------
-- Funções chamadas pelo sistema
-- ---------------------------------------------------------------------

-- Busca por celular, CPF/CNPJ, nome ou código. Até 30 resultados.
create function public.buscar_clientes(p_termo text)
returns setof public.clientes
language plpgsql
stable
set search_path = ''
as $$
declare
  v_digitos text := public.so_digitos(p_termo);
  v_texto text := public.normalizar_texto(p_termo);
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if char_length(coalesce(v_texto, '')) < 2 then
    return;
  end if;
  return query
    select c.* from public.clientes c
    where (v_digitos is not null and char_length(v_digitos) >= 4 and (
            c.celular like '%' || v_digitos || '%'
            or c.documento like v_digitos || '%'
            or (char_length(v_digitos) >= 8 and c.celular_final8 = right(v_digitos, 8))))
       or upper(c.codigo) = upper(btrim(p_termo))
       or public.normalizar_texto(c.nome) like '%' || v_texto || '%'
       or extensions.similarity(public.normalizar_texto(c.nome), v_texto) > 0.45
    order by c.nome
    limit 30;
end;
$$;
revoke execute on function public.buscar_clientes(text) from public, anon;
grant execute on function public.buscar_clientes(text) to authenticated;

-- Possíveis duplicados (REC-09): mesmo celular (últimos 8 dígitos) ou
-- nome parecido. Documento igual não entra aqui: ele bloqueia.
create function public.clientes_semelhantes(p_nome text, p_celular text, p_documento text, p_ignorar uuid default null)
returns table (id uuid, codigo text, nome text, celular text, documento text, motivo text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cel text := right(public.so_digitos(p_celular), 8);
  v_nome text := public.normalizar_texto(p_nome);
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  return query
    select c.id, c.codigo, c.nome, c.celular, c.documento,
           case when v_cel is not null and c.celular_final8 = v_cel then 'mesmo celular' else 'nome parecido' end
    from public.clientes c
    where (p_ignorar is null or c.id <> p_ignorar)
      and ((v_cel is not null and c.celular_final8 = v_cel)
           or (char_length(v_nome) >= 4 and extensions.similarity(public.normalizar_texto(c.nome), v_nome) >= 0.6))
    order by 6, c.nome
    limit 20;
end;
$$;
revoke execute on function public.clientes_semelhantes(text, text, text, uuid) from public, anon;
grant execute on function public.clientes_semelhantes(text, text, text, uuid) to authenticated;

-- Cadastra cliente. Se houver semelhantes e não vier motivo, recusa com
-- o código SEMELHANTES (o sistema mostra a lista para escolha).
create function public.criar_cliente(p jsonb, p_motivo_outro_cliente text default null)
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

  insert into public.clientes (nome, tipo_pessoa, documento, celular, email, cep, endereco)
  values (
    v_nome,
    coalesce(nullif(p ->> 'tipo_pessoa', ''), 'fisica')::public.tipo_pessoa,
    v_documento,
    v_celular,
    nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''),
    public.so_digitos(p ->> 'cep'),
    nullif(btrim(coalesce(p ->> 'endereco', '')), '')
  )
  returning * into v_novo;

  perform set_config('bsh.motivo_cliente_distinto', '', true);
  perform set_config('bsh.clientes_semelhantes', '', true);
  return v_novo;
end;
$$;
revoke execute on function public.criar_cliente(jsonb, text) from public, anon;
grant execute on function public.criar_cliente(jsonb, text) to authenticated;

-- Troca de dono (CA-07): exige motivo e grava o evento "troca_de_dono".
create function public.trocar_dono_maquina(p_maquina uuid, p_novo_cliente uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antigo uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'MOTIVO_OBRIGATORIO' using errcode = 'P0001';
  end if;
  select cliente_id into v_antigo from public.maquinas where id = p_maquina for update;
  if v_antigo is null then
    raise exception 'Máquina não encontrada';
  end if;
  if not exists (select 1 from public.clientes where id = p_novo_cliente) then
    raise exception 'Cliente não encontrado';
  end if;
  if v_antigo = p_novo_cliente then
    return;
  end if;

  perform set_config('bsh.troca_de_dono', 'sim', true);
  update public.maquinas
     set cliente_id = p_novo_cliente, atualizado_por = (select auth.uid())
   where id = p_maquina;
  perform set_config('bsh.troca_de_dono', '', true);

  perform public.registrar_evento('troca_de_dono', p_novo_cliente, p_maquina, null,
    jsonb_build_object('dono_anterior', v_antigo, 'dono_novo', p_novo_cliente, 'motivo', btrim(p_motivo)));
  -- O dono anterior também vê a saída na linha do tempo dele.
  perform public.registrar_evento('maquina_saiu_do_cliente', v_antigo, p_maquina, null,
    jsonb_build_object('dono_novo', p_novo_cliente, 'motivo', btrim(p_motivo)));
end;
$$;
revoke execute on function public.trocar_dono_maquina(uuid, uuid, text) from public, anon;
grant execute on function public.trocar_dono_maquina(uuid, uuid, text) to authenticated;

-- Notas do cliente (preferência, reclamação, elogio, atenção). Ficam no
-- cliente, não na OS, e nunca são apagadas.
create function public.adicionar_nota_cliente(p_cliente uuid, p_categoria text, p_texto text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if p_categoria not in ('preferencia', 'reclamacao', 'elogio', 'atencao', 'outra') then
    raise exception 'Categoria inválida';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) < 2 or char_length(p_texto) > 1000 then
    raise exception 'Texto da nota inválido';
  end if;
  if not exists (select 1 from public.clientes where id = p_cliente) then
    raise exception 'Cliente não encontrado';
  end if;
  perform public.registrar_evento('nota_cliente', p_cliente, null, null,
    jsonb_build_object('categoria', p_categoria, 'texto', btrim(p_texto)));
end;
$$;
revoke execute on function public.adicionar_nota_cliente(uuid, text, text) from public, anon;
grant execute on function public.adicionar_nota_cliente(uuid, text, text) to authenticated;

-- Nomes da equipe para mostrar "quem fez" na linha do tempo. Devolve só
-- id e nome (sem e-mail, perfil ou situação), para qualquer usuário ativo.
create function public.nomes_usuarios()
returns table (id uuid, nome text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  return query select u.id, u.nome from public.usuarios u;
end;
$$;
revoke execute on function public.nomes_usuarios() from public, anon;
grant execute on function public.nomes_usuarios() to authenticated;
