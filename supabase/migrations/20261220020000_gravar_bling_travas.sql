-- Travas da gravação de OS no Bling (gestor, 20/12/2026: "faz 1 a 3").
-- Auditoria de 20/12 achou brechas raras que podiam gerar OS DUPLICADA no Bling.
--
-- Pedaço 1 (duplicidade):
--   * uma tentativa "enviando" ou "incerta" NUNCA é liberada pelo relógio (antes: 3 min);
--     só depois de conferida no Bling (sozinha, pelo número tentado + código ATD, ou pelo gestor);
--   * nova situação 'nao_criada' = conferido no Bling que a OS não existe (libera nova tentativa);
--   * o mesmo número de OS não pode estar em duas gravações vivas (dois balcões ao mesmo tempo);
--   * registrar_os_bling recusa ligar a OS do sistema a uma segunda OS do Bling.
-- Pedaço 2 (conferência após gravar): a gravação guarda o resultado da releitura da OS inteira:
--   conferencia = confirmada | divergente | nao_conferida | aceita (gestor conferiu a divergência).
-- Pedaço 3 (painel): os botões do painel usam liberar_gravacao_bling e as colunas acima.
--
-- Desfazer:
--   drop function if exists public.liberar_gravacao_bling(uuid, bigint, text, uuid);
--   drop index if exists public.gravacoes_bling_numero_vivo;
--   alter table public.gravacoes_bling drop column if exists conferencia, drop column if exists conferencia_detalhe,
--     drop column if exists conferida_em, drop column if exists conferida_por, drop column if exists nota;
--   (reservar_gravacao_bling e registrar_os_bling: recriar como em 20261216030000_gravar_os_bling.sql;
--    a constraint de situacao volta sem 'nao_criada' depois de trocar essas linhas para 'erro'.)

alter table public.gravacoes_bling drop constraint if exists gravacoes_bling_situacao_check;
alter table public.gravacoes_bling add constraint gravacoes_bling_situacao_check
  check (situacao in ('enviando', 'ok', 'erro', 'incerta', 'conferida', 'nao_criada'));

alter table public.gravacoes_bling
  add column if not exists conferencia         text check (conferencia is null or conferencia in ('confirmada', 'divergente', 'nao_conferida', 'aceita')),
  add column if not exists conferencia_detalhe jsonb,
  add column if not exists conferida_em        timestamptz,
  add column if not exists conferida_por       uuid references public.usuarios (id),
  add column if not exists nota                text;

comment on column public.gravacoes_bling.conferencia is
  'Releitura da OS inteira no Bling logo depois de gravar: confirmada, divergente (lista em conferencia_detalhe), nao_conferida (releitura falhou) ou aceita (gestor conferiu).';
comment on column public.gravacoes_bling.nota is 'Como a tentativa foi resolvida (conferência automática ou gestor).';

-- Um número de OS só pode estar numa gravação viva (as 20 gravações até 20/12 têm números distintos).
create unique index if not exists gravacoes_bling_numero_vivo on public.gravacoes_bling ((corpo ->> 'numero'))
  where acao = 'criar' and situacao in ('enviando', 'ok', 'incerta', 'conferida') and corpo ? 'numero';

create index if not exists gravacoes_bling_atencao on public.gravacoes_bling (criado_em desc)
  where acao = 'criar' and (situacao in ('enviando', 'incerta') or conferencia in ('divergente', 'nao_conferida'));

create or replace function public.reservar_gravacao_bling(p_ordem uuid, p_usuario uuid, p_teste boolean, p_corpo jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_id bigint;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'GRAVACAO: OS não encontrada'; end if;
  if o.situacao <> 'aguardando_bling' then raise exception 'GRAVACAO: a OS não está aberta aguardando o Bling'; end if;
  if o.bling_os_id is not null then raise exception 'GRAVACAO: esta OS já está no Bling (nº %)', o.bling_numero; end if;
  -- Sem liberação pelo relógio: tentativa sem resposta só sai daqui conferida no Bling.
  if exists (select 1 from public.gravacoes_bling g where g.ordem_id = p_ordem and g.acao = 'criar' and g.situacao = 'enviando') then
    raise exception 'GRAVACAO: já tem uma gravação desta OS em andamento ou sem resposta; o sistema confere no Bling antes de deixar tentar de novo';
  end if;
  if exists (select 1 from public.gravacoes_bling g where g.ordem_id = p_ordem and g.acao = 'criar' and g.situacao = 'incerta') then
    raise exception 'GRAVACAO: a última tentativa ficou incerta; o sistema confere no Bling antes de deixar tentar de novo';
  end if;
  if p_corpo ? 'numero' and exists (
    select 1 from public.gravacoes_bling g
     where g.acao = 'criar' and g.situacao in ('enviando', 'ok', 'incerta', 'conferida') and g.corpo ->> 'numero' = p_corpo ->> 'numero'
  ) then
    raise exception 'GRAVACAO: o número % acabou de ser usado por outra gravação; clique em Confirmar de novo', p_corpo ->> 'numero';
  end if;
  if p_teste and (select count(*) from public.gravacoes_bling g where g.acao = 'criar' and g.teste and g.situacao in ('ok', 'incerta', 'enviando')) >= 3 then
    raise exception 'GRAVACAO: limite de 3 OS de teste no Bling já foi usado';
  end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico set bling_gravando_em = now() where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.gravacoes_bling (ordem_id, acao, teste, corpo, criado_por)
  values (p_ordem, 'criar', p_teste, p_corpo, p_usuario)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.registrar_os_bling(p_ordem uuid, p_bling_id bigint, p_numero text, p_situacao_nome text, p_usuario uuid, p_teste boolean, p_gravacao bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'GRAVACAO: OS não encontrada'; end if;
  if o.bling_os_id is not null and o.bling_os_id <> p_bling_id then
    raise exception 'GRAVACAO: esta OS já está ligada a outra OS do Bling (ID %)', o.bling_os_id;
  end if;
  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set bling_os_id = p_bling_id, bling_numero = p_numero, bling_situacao_nome = p_situacao_nome,
         bling_gravada_em = coalesce(bling_gravada_em, now()), bling_gravada_por = coalesce(bling_gravada_por, p_usuario),
         bling_teste = p_teste, bling_gravando_em = null
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  update public.gravacoes_bling
     set situacao = 'ok', bling_os_id = p_bling_id, bling_numero = p_numero, http_status = coalesce(http_status, 201), terminado_em = now()
   where id = p_gravacao;

  if o.bling_os_id is null then
    insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
    values ('os_gravada_bling', o.cliente_id, o.maquina_id, o.id, p_usuario,
            jsonb_build_object('codigo', o.codigo, 'bling_id', p_bling_id, 'numero', p_numero,
                               'situacao', p_situacao_nome, 'teste', p_teste));
  end if;
end;
$$;

-- Conferido no Bling que a tentativa NÃO criou a OS: libera nova tentativa.
-- Quem chama (servidor) já procurou no Bling pelo número tentado e pelo código ATD.
create or replace function public.liberar_gravacao_bling(p_ordem uuid, p_gravacao bigint, p_nota text, p_usuario uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  g public.gravacoes_bling;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  select * into g from public.gravacoes_bling where id = p_gravacao for update;
  if g.id is null or g.ordem_id <> p_ordem or g.acao <> 'criar' then raise exception 'GRAVACAO: tentativa não encontrada'; end if;
  if g.situacao not in ('enviando', 'incerta') then raise exception 'GRAVACAO: esta tentativa já foi resolvida (%)', g.situacao; end if;
  update public.gravacoes_bling
     set situacao = 'nao_criada', nota = left(p_nota, 500), conferida_em = now(), conferida_por = p_usuario, terminado_em = coalesce(terminado_em, now())
   where id = p_gravacao;
  if not exists (select 1 from public.gravacoes_bling x where x.ordem_id = p_ordem and x.acao = 'criar' and x.situacao in ('enviando', 'incerta')) then
    perform set_config('bsh.transicao_os', 'sim', true);
    update public.ordens_servico set bling_gravando_em = null where id = p_ordem;
    perform set_config('bsh.transicao_os', '', true);
  end if;
  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('gravacao_bling_nao_criada', o.cliente_id, o.maquina_id, o.id, p_usuario,
          jsonb_build_object('codigo', o.codigo, 'gravacao', p_gravacao, 'numero_tentado', g.corpo ->> 'numero', 'nota', left(p_nota, 500)));
end;
$$;

revoke all on function public.liberar_gravacao_bling(uuid, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.liberar_gravacao_bling(uuid, bigint, text, uuid) to service_role;
revoke all on function public.reservar_gravacao_bling(uuid, uuid, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.registrar_os_bling(uuid, bigint, text, text, uuid, boolean, bigint) from public, anon, authenticated;
grant execute on function public.reservar_gravacao_bling(uuid, uuid, boolean, jsonb) to service_role;
grant execute on function public.registrar_os_bling(uuid, bigint, text, text, uuid, boolean, bigint) to service_role;
