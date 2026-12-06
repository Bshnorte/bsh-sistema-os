-- =====================================================================
-- Pedaço 3 da fundação: atendimento (OS em rascunho), taxa de análise,
-- ciência, dispensa, desistência e fotos imutáveis
-- Sistema de OS da BSH Norte — migração 0003
--
-- Spec da recepção v0.13: bloco Atendimento, Evidências da entrada,
-- REC-01, REC-03, REC-04, REC-05, REC-16, REC-17, REC-20, REC-21;
-- critérios CA-08 a CA-11, CA-13 e CA-35.
--
-- Regras principais:
--   * A OS nasce como RASCUNHO na base nova. O envio ao Bling é o
--     pedaço 5: aqui "Abrir OS" deixa a OS "aguardando Bling".
--   * Taxa de análise = 70% do serviço de mão de obra, arredondada para
--     cima em múltiplos de R$ 5 (REC-01). Retorno dentro do prazo e sem
--     mau uso não paga (REC-05).
--   * Sem ciência do cliente não abre OS com taxa (REC-03). A ciência
--     grava o valor; se o valor mudar depois, a ciência cai.
--   * Gestor ou vendedor dispensa a taxa com motivo (REC-04).
--   * Cliente que não aceita: "desistiu na entrada" (REC-20).
--   * Fotos: sem mínimo (REC-21), nunca apagadas nem trocadas (CA-35).
--     Foto depois da abertura aparece como "adicionada depois".
--   * Depois de aberta (ou desistência), a OS não se altera por aqui.
--
-- Como desfazer (somente em DEV, apaga os dados destas tabelas):
--   drop policy if exists "usuario ativo envia foto de OS" on storage.objects;
--   drop policy if exists "usuario ativo ve foto de OS" on storage.objects;
--   delete from storage.objects where bucket_id = 'fotos-os';
--   delete from storage.buckets where id = 'fotos-os';
--   alter table public.eventos disable trigger eventos_sem_alteracao;
--   delete from public.eventos where ordem_id is not null;
--   alter table public.eventos enable trigger eventos_sem_alteracao;
--   alter table public.eventos drop column if exists ordem_id;
--   drop table if exists public.fotos, public.ordens_servico cascade;
--   drop function if exists public.calcular_taxa(numeric), public.preparar_os(),
--     public.auditar_os(), public.fotos_imutaveis(), public.iniciar_atendimento(uuid),
--     public.registrar_ciencia(uuid), public.dispensar_taxa(uuid, text),
--     public.registrar_desistencia(uuid, text), public.abrir_os(uuid),
--     public.registrar_foto(uuid, text, text, text);
--   drop sequence if exists public.seq_ordem;
--   drop type if exists public.situacao_os, public.tipo_atendimento;
-- =====================================================================

create type public.situacao_os as enum ('rascunho', 'aguardando_bling', 'desistiu_na_entrada');
create type public.tipo_atendimento as enum ('normal', 'retorno', 'garantia_fabricante');

create sequence public.seq_ordem;

-- REC-01: 70% do serviço, para cima em múltiplos de R$ 5,00.
create function public.calcular_taxa(p_valor numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_valor is null then null
              else ceil(round(p_valor * 0.70, 2) / 5.0) * 5.0 end;
$$;

create table public.ordens_servico (
  id                      uuid primary key default gen_random_uuid(),
  codigo                  text not null unique default ('ATD-' || lpad(nextval('public.seq_ordem')::text, 6, '0')),
  cliente_id              uuid not null references public.clientes (id),
  maquina_id              uuid not null references public.maquinas (id),
  situacao                public.situacao_os not null default 'rascunho',
  tipo_atendimento        public.tipo_atendimento not null default 'normal',
  entregue_por_contato_id uuid references public.contatos_cliente (id),

  -- Retorno de serviço da loja (o prazo de 90 dias será lido do Bling no pedaço 4)
  os_anterior_numero      text check (os_anterior_numero is null or char_length(os_anterior_numero) <= 30),
  retorno_dentro_prazo    boolean,
  mau_uso                 boolean,

  -- Garantia de fabricante
  garantia_fabricante     text check (garantia_fabricante is null or garantia_fabricante in ('bosch', 'makita')),
  garantia_linha          text check (garantia_linha is null or garantia_linha in ('industrial', 'profissional')),
  garantia_data_compra    date,
  garantia_extensao       boolean not null default false,

  -- O que o cliente disse (REC-17: separado do que o técnico constatar)
  defeitos_rapidos        text[] not null default '{}',
  defeito_relatado        text check (defeito_relatado is null or char_length(defeito_relatado) <= 2000),
  condicao                text[] not null default '{}',
  condicao_obs            text check (condicao_obs is null or char_length(condicao_obs) <= 500),
  acessorios              jsonb not null default '[]'::jsonb check (jsonb_typeof(acessorios) = 'array'),
  acessorios_nenhum       boolean not null default false,
  acessorios_obs          text check (acessorios_obs is null or char_length(acessorios_obs) <= 500),
  pedidos_cliente         text check (pedidos_cliente is null or char_length(pedidos_cliente) <= 1000),
  prazo_cliente           date,

  -- Serviço e taxa (a tabela de serviços do Bling entra no pedaço 4)
  servico_descricao       text check (servico_descricao is null or char_length(servico_descricao) <= 200),
  valor_servico           numeric(10, 2) check (valor_servico is null or valor_servico >= 0),
  taxa_analise            numeric(10, 2),
  taxa_isenta_motivo      text,
  taxa_dispensada         boolean not null default false,
  taxa_dispensa_motivo    text,
  taxa_dispensada_por     uuid references public.usuarios (id),
  taxa_dispensada_em      timestamptz,
  ciencia_valor           numeric(10, 2),
  ciencia_por             uuid references public.usuarios (id),
  ciencia_em              timestamptz,

  desistencia_motivo      text,
  desistiu_em             timestamptz,
  aberta_por              uuid references public.usuarios (id),
  aberta_em               timestamptz,

  -- Preenchidos no pedaço 5, depois da confirmação do Bling (REC-11)
  bling_os_id             bigint unique,
  bling_numero            text,

  criado_em               timestamptz not null default now(),
  criado_por              uuid default auth.uid() references public.usuarios (id),
  atualizado_em           timestamptz not null default now(),
  atualizado_por          uuid references public.usuarios (id)
);
create index ordens_cliente on public.ordens_servico (cliente_id, criado_em desc);
create index ordens_maquina on public.ordens_servico (maquina_id, criado_em desc);
create index ordens_situacao on public.ordens_servico (situacao, criado_em desc);

comment on table public.ordens_servico is 'Uma entrada da máquina no balcão. Nasce rascunho; vai ao Bling no pedaço 5. Código ATD-nnnnnn é interno; o número oficial é o do Bling.';

alter table public.eventos add column ordem_id uuid references public.ordens_servico (id);
create index eventos_ordem on public.eventos (ordem_id, criado_em desc);

create table public.fotos (
  id          uuid primary key default gen_random_uuid(),
  ordem_id    uuid not null references public.ordens_servico (id),
  caminho     text not null unique,
  origem      text not null check (origem in ('camera', 'upload')),
  categoria   text not null check (categoria in ('maquina', 'acessorios', 'avaria', 'nota_fiscal', 'serie', 'outra')),
  da_entrada  boolean not null,
  criado_em   timestamptz not null default now(),
  criado_por  uuid not null references public.usuarios (id)
);
create index fotos_ordem on public.fotos (ordem_id, criado_em);

comment on table public.fotos is 'Fotos da entrada (e adicionadas depois). Imutáveis: ninguém apaga nem troca (CA-35, DAD-009).';

-- ---------------------------------------------------------------------
-- Gatilhos da OS: taxa calculada, ciência que cai, rascunho só
-- ---------------------------------------------------------------------
create function public.preparar_os()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mudou_valor boolean;
begin
  if tg_op = 'UPDATE' then
    if old.situacao <> 'rascunho' and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      raise exception 'OS fora de rascunho não pode ser alterada por aqui';
    end if;
    if new.cliente_id is distinct from old.cliente_id or new.maquina_id is distinct from old.maquina_id then
      raise exception 'Cliente e máquina da OS não mudam';
    end if;
  end if;

  -- REC-05: retorno no prazo e sem mau uso não paga taxa.
  if new.tipo_atendimento = 'retorno' and new.retorno_dentro_prazo is true and new.mau_uso is false then
    new.taxa_analise := 0;
    new.taxa_isenta_motivo := 'retorno dentro do prazo, sem mau uso';
  else
    new.taxa_analise := public.calcular_taxa(new.valor_servico);
    new.taxa_isenta_motivo := null;
  end if;

  -- A ciência vale para o valor mostrado ao cliente; se mudou, cai.
  if tg_op = 'UPDATE' then
    v_mudou_valor := new.taxa_analise is distinct from old.taxa_analise;
    if v_mudou_valor and new.ciencia_em is not null
       and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      new.ciencia_em := null;
      new.ciencia_por := null;
      new.ciencia_valor := null;
    end if;
  end if;
  return new;
end;
$$;
create trigger ordens_preparar before insert or update on public.ordens_servico
  for each row execute function public.preparar_os();
create trigger ordens_atualizado_em before update on public.ordens_servico
  for each row execute function public.marcar_atualizado_em();

create function public.auditar_os()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mudou jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
    values ('atendimento_iniciado', new.cliente_id, new.maquina_id, new.id, (select auth.uid()),
            jsonb_build_object('codigo', new.codigo));
  elsif coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
    v_mudou := public.diferenca(to_jsonb(old), to_jsonb(new),
      array['atualizado_em', 'atualizado_por', 'taxa_isenta_motivo']);
    if v_mudou <> '{}'::jsonb then
      insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
      values ('atendimento_alterado', new.cliente_id, new.maquina_id, new.id, (select auth.uid()),
              jsonb_build_object('campos', v_mudou));
    end if;
  end if;
  return new;
end;
$$;
create trigger ordens_eventos after insert or update on public.ordens_servico
  for each row execute function public.auditar_os();

create function public.fotos_imutaveis()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Fotos não podem ser alteradas nem apagadas (CA-35)';
end;
$$;
create trigger fotos_sem_alteracao before update or delete on public.fotos
  for each row execute function public.fotos_imutaveis();
create trigger fotos_sem_truncate before truncate on public.fotos
  for each statement execute function public.fotos_imutaveis();

-- ---------------------------------------------------------------------
-- RLS e permissões
-- ---------------------------------------------------------------------
alter table public.ordens_servico enable row level security;
alter table public.fotos enable row level security;

revoke all on table public.ordens_servico, public.fotos from anon, authenticated;
revoke all on sequence public.seq_ordem from anon, authenticated;

grant select on table public.ordens_servico, public.fotos to authenticated;

-- Só os campos do rascunho; taxa, ciência, dispensa, situação e Bling
-- mudam apenas pelas funções abaixo.
grant update (tipo_atendimento, entregue_por_contato_id, os_anterior_numero, retorno_dentro_prazo, mau_uso,
              garantia_fabricante, garantia_linha, garantia_data_compra, garantia_extensao,
              defeitos_rapidos, defeito_relatado, condicao, condicao_obs, acessorios, acessorios_nenhum,
              acessorios_obs, pedidos_cliente, prazo_cliente, servico_descricao, valor_servico, atualizado_por)
  on public.ordens_servico to authenticated;

create policy "usuario ativo le OS" on public.ordens_servico for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo altera rascunho" on public.ordens_servico for update to authenticated
  using ((select public.eh_usuario_ativo()) and situacao = 'rascunho')
  with check ((select public.eh_usuario_ativo()) and situacao = 'rascunho');
create policy "usuario ativo le fotos" on public.fotos for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- ---------------------------------------------------------------------
-- Armazenamento das fotos (privado; sem apagar nem trocar)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-os', 'fotos-os', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Caminho: os/<id da OS>/<arquivo>. Só usuário ativo envia, e só para OS
-- que existe. Não há regra de UPDATE nem DELETE: ninguém troca nem apaga.
create policy "usuario ativo envia foto de OS" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'fotos-os'
    and (select public.eh_usuario_ativo())
    and (storage.foldername(name))[1] = 'os'
    and exists (select 1 from public.ordens_servico o where o.id::text = (storage.foldername(name))[2])
  );
create policy "usuario ativo ve foto de OS" on storage.objects for select to authenticated
  using (bucket_id = 'fotos-os' and (select public.eh_usuario_ativo()));

-- ---------------------------------------------------------------------
-- Funções chamadas pelo sistema
-- ---------------------------------------------------------------------

-- Começa um atendimento (OS em rascunho) para uma máquina.
create function public.iniciar_atendimento(p_maquina uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_id uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select cliente_id into v_cliente from public.maquinas where id = p_maquina;
  if v_cliente is null then
    raise exception 'Máquina não encontrada';
  end if;
  insert into public.ordens_servico (cliente_id, maquina_id, criado_por, atualizado_por)
  values (v_cliente, p_maquina, (select auth.uid()), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.iniciar_atendimento(uuid) from public, anon;
grant execute on function public.iniciar_atendimento(uuid) to authenticated;

-- CA-09: "cliente informado e de acordo" grava valor, data, hora e atendente.
create function public.registrar_ciencia(p_ordem uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao <> 'rascunho' then raise exception 'OS fora de rascunho'; end if;
  if o.taxa_analise is null then raise exception 'SEM_SERVICO' using errcode = 'P0001'; end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set ciencia_valor = o.taxa_analise, ciencia_por = (select auth.uid()), ciencia_em = now(),
         atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('ciencia_taxa', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('valor', o.taxa_analise));
end;
$$;
revoke execute on function public.registrar_ciencia(uuid) from public, anon;
grant execute on function public.registrar_ciencia(uuid) to authenticated;

-- CA-10: dispensa só com motivo; grava quem dispensou.
create function public.dispensar_taxa(p_ordem uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'MOTIVO_OBRIGATORIO' using errcode = 'P0001';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao <> 'rascunho' then raise exception 'OS fora de rascunho'; end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set taxa_dispensada = true, taxa_dispensa_motivo = btrim(p_motivo),
         taxa_dispensada_por = (select auth.uid()), taxa_dispensada_em = now(),
         atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('taxa_dispensada', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('valor', o.taxa_analise, 'motivo', btrim(p_motivo)));
end;
$$;
revoke execute on function public.dispensar_taxa(uuid, text) from public, anon;
grant execute on function public.dispensar_taxa(uuid, text) to authenticated;

-- CA-11: cliente não aceita a taxa. Nenhuma OS vai ao Bling.
create function public.registrar_desistencia(p_ordem uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao <> 'rascunho' then raise exception 'OS fora de rascunho'; end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set situacao = 'desistiu_na_entrada', desistiu_em = now(),
         desistencia_motivo = nullif(btrim(coalesce(p_motivo, '')), ''),
         atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('desistiu_na_entrada', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_strip_nulls(jsonb_build_object('valor_taxa', o.taxa_analise,
            'motivo', nullif(btrim(coalesce(p_motivo, '')), ''))));
end;
$$;
revoke execute on function public.registrar_desistencia(uuid, text) from public, anon;
grant execute on function public.registrar_desistencia(uuid, text) to authenticated;

-- "Abrir OS": confere o que é obrigatório e deixa a OS aguardando o Bling
-- (o envio ao Bling é o pedaço 5). Recusa com a lista do que falta.
create function public.abrir_os(p_ordem uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_faltas text[] := '{}';
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao <> 'rascunho' then raise exception 'OS fora de rascunho'; end if;

  if char_length(btrim(coalesce(o.defeito_relatado, ''))) < 2 and cardinality(o.defeitos_rapidos) = 0 then
    v_faltas := v_faltas || 'defeito relatado';
  end if;
  if cardinality(o.condicao) = 0 then
    v_faltas := v_faltas || 'condição física';
  end if;
  if jsonb_array_length(o.acessorios) = 0 and not o.acessorios_nenhum then
    v_faltas := v_faltas || 'acessórios (ou "nenhum")';
  end if;
  if o.valor_servico is null then
    v_faltas := v_faltas || 'serviço de mão de obra';
  end if;
  if o.tipo_atendimento = 'retorno' and (nullif(btrim(coalesce(o.os_anterior_numero, '')), '') is null
       or o.retorno_dentro_prazo is null or o.mau_uso is null) then
    v_faltas := v_faltas || 'dados do retorno (OS anterior, prazo e mau uso)';
  end if;
  if o.tipo_atendimento = 'garantia_fabricante' then
    if o.garantia_fabricante is null or o.garantia_data_compra is null
       or (o.garantia_fabricante = 'bosch' and o.garantia_linha is null) then
      v_faltas := v_faltas || 'dados da garantia (fabricante, linha Bosch e data da nota)';
    end if;
    -- Decisão 1C: sem nota fiscal não é recebida como garantia.
    if not exists (select 1 from public.fotos f where f.ordem_id = o.id and f.categoria = 'nota_fiscal') then
      v_faltas := v_faltas || 'foto da nota fiscal';
    end if;
  end if;
  if coalesce(o.taxa_analise, 0) > 0 and not o.taxa_dispensada
     and (o.ciencia_em is null or o.ciencia_valor is distinct from o.taxa_analise) then
    v_faltas := v_faltas || 'ciência do cliente sobre a taxa';
  end if;

  if cardinality(v_faltas) > 0 then
    raise exception 'FALTA: %', array_to_string(v_faltas, '; ') using errcode = 'P0001';
  end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set situacao = 'aguardando_bling', aberta_por = (select auth.uid()), aberta_em = now(),
         atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('os_aberta', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('codigo', o.codigo, 'tipo', o.tipo_atendimento,
            'taxa', case when o.taxa_dispensada then 0 else o.taxa_analise end));
end;
$$;
revoke execute on function public.abrir_os(uuid) from public, anon;
grant execute on function public.abrir_os(uuid) to authenticated;

-- CA-13 / CA-35: registra a foto já enviada ao armazenamento pela mesma
-- pessoa. Foto depois da abertura fica marcada como "adicionada depois".
create function public.registrar_foto(p_ordem uuid, p_caminho text, p_origem text, p_categoria text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_id uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if p_caminho is null or p_caminho not like 'os/' || p_ordem::text || '/%' then
    raise exception 'Caminho da foto inválido';
  end if;
  if not exists (
    select 1 from storage.objects s
    where s.bucket_id = 'fotos-os' and s.name = p_caminho and s.owner_id = (select auth.uid())::text
  ) then
    raise exception 'Foto não encontrada no armazenamento';
  end if;

  insert into public.fotos (ordem_id, caminho, origem, categoria, da_entrada, criado_por)
  values (p_ordem, p_caminho, p_origem, p_categoria, o.situacao = 'rascunho', (select auth.uid()))
  returning id into v_id;

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values (case when o.situacao = 'rascunho' then 'foto_anexada' else 'foto_adicionada_depois' end,
          o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('categoria', p_categoria, 'origem', p_origem));
  return v_id;
end;
$$;
revoke execute on function public.registrar_foto(uuid, text, text, text) from public, anon;
grant execute on function public.registrar_foto(uuid, text, text, text) to authenticated;
