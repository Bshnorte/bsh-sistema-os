-- Revisão da IA das OS orçadas e fila do consultor (gestor, 17/12/2026).
--
-- Fluxo (1ª fase, autorizado pelo gestor):
--   OS entra em "Orçada" no Bling → a rotina (de 5 em 5 min) roda a revisão: cálculo fixo
--   (estoque, custo, margem, de/para, máquina nova, aprovação histórica) + parecer da IA →
--   PDF guardado no armazenamento PRIVADO (versionado) → linha "REVISÃO IA <cor> ..." nas
--   observações internas da OS no Bling → OS vai para "Aguardando consultor" (968721),
--   MESMO COM ERRO TÉCNICO. O consultor libera (Liberado para negociação) ou devolve.
--   Se a IA falhar, a OS fica em Orçada e o gestor é avisado pela Chavinha.
--
-- * revisoes_ia: uma linha por revisão (versão 1, 2, 3... a cada reorçamento). Mostra custo e
--   margem: só o servidor lê e grava (as telas conferem o perfil antes).
-- * Armazenamento "revisoes-ia" (privado): <id da OS no Bling>/v<versão>.pdf.
-- * parametros_loja.revisao_ia: liga/desliga e "desde" (só OS que entram em Orçada depois disso).
-- * Rotina 'revisao-ia' nos minutos 1, 6, 11... (fora da janela da atualização das OS, que
--   roda nos minutos 3, 8, 13...). Usa o mesmo endereço e segredo da atualização.
-- * chavinha_aviso_robo: aviso da Chavinha mandado pelo sistema (remetente "Robô da revisão IA").
--
-- Desfazer:
--   select cron.unschedule('revisao-ia') where exists (select 1 from cron.job where jobname = 'revisao-ia');
--   drop function if exists public.disparar_revisao_ia();
--   drop function if exists public.revisao_ia_pendentes(timestamptz, int);
--   drop function if exists public.chavinha_aviso_robo(uuid, uuid, text, text, text);
--   delete from public.parametros_loja where chave in ('revisao_ia', 'robo_chavinha');
--   delete from storage.buckets where id = 'revisoes-ia';  (depois de esvaziar)
--   drop table if exists public.revisoes_ia;

create table public.revisoes_ia (
  id              bigint generated always as identity primary key,
  bling_id        bigint not null references public.os_bling (bling_id) on delete cascade,
  numero          text,
  versao          int not null check (versao >= 1),
  origem          text not null check (origem in ('auto', 'manual')),
  pedido_por      uuid references public.usuarios (id),
  situacao        text not null default 'rodando' check (situacao in ('rodando', 'ok', 'erro')),
  cor             text check (cor in ('verde', 'amarelo', 'vermelho')),
  erro_tecnico    boolean,
  resumo          text,
  calculo         jsonb,
  parecer         jsonb,
  erro            text,
  pdf_caminho     text,
  provedor        text,
  modelo          text,
  custo_usd       numeric(10, 5),
  obs_gravada     boolean not null default false,
  obs_erro        text,
  movida_em       timestamptz,
  mover_erro      text,
  decisao         text check (decisao in ('liberada', 'devolvida')),
  decisao_motivo  text check (decisao_motivo is null or char_length(decisao_motivo) <= 500),
  decidido_por    uuid references public.usuarios (id),
  decidido_em     timestamptz,
  decisao_erro    text,
  criado_em       timestamptz not null default now(),
  concluido_em    timestamptz,
  unique (bling_id, versao)
);
-- Uma revisão por vez por OS (a rotina e o botão não rodam juntos na mesma OS).
create unique index revisoes_ia_uma_rodando on public.revisoes_ia (bling_id) where situacao = 'rodando';
create index revisoes_ia_os on public.revisoes_ia (bling_id, criado_em desc);
comment on table public.revisoes_ia is 'Revisões da IA das OS orçadas (versão por reorçamento), com custo/margem. Só o servidor lê e grava.';

alter table public.revisoes_ia enable row level security;
revoke all on public.revisoes_ia from anon, authenticated, public;
grant select, insert, update on public.revisoes_ia to service_role;

-- Armazenamento privado dos PDFs (sem política: só o servidor acessa).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('revisoes-ia', 'revisoes-ia', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;

-- Liga já, valendo só para as OS que entrarem em Orçada a partir de agora.
insert into public.parametros_loja (chave, valor, descricao) values
('revisao_ia', jsonb_build_object('ligada', true, 'desde', to_jsonb(now()), 'mover', true, 'gravar_obs', true, 'devolver_para', 'Em aberto'),
 'Revisão da IA das OS orçadas: ligada, desde quando (só OS que entram em Orçada depois), mover para Aguardando consultor, gravar linha nas obs internas, situação do Devolver. Só o gestor muda.')
on conflict (chave) do nothing;

-- OS em Orçada (635) que entraram nela depois de "desde" e ainda não têm revisão boa
-- feita depois da entrada (até 3 tentativas com erro). A mais antiga primeiro.
create or replace function public.revisao_ia_pendentes(p_desde timestamptz, p_limite int default 5)
returns table (bling_id bigint, entrada timestamptz, erros int)
language sql
stable
security definer
set search_path = ''
as $$
  with entrada as (
    select s.bling_id, max(s.visto_em) as entrada
    from public.os_bling_situacoes s
    join public.os_bling o on o.bling_id = s.bling_id and o.situacao_id = 635
    where s.situacao_id = 635
    group by s.bling_id
  )
  select e.bling_id, e.entrada,
         (select count(*)::int from public.revisoes_ia r where r.bling_id = e.bling_id and r.criado_em >= e.entrada and r.situacao = 'erro') as erros
  from entrada e
  where e.entrada >= p_desde
    and not exists (select 1 from public.revisoes_ia r where r.bling_id = e.bling_id and r.criado_em >= e.entrada and r.situacao in ('ok', 'rodando'))
    and (select count(*) from public.revisoes_ia r where r.bling_id = e.bling_id and r.criado_em >= e.entrada and r.situacao = 'erro') < 3
  order by e.entrada
  limit greatest(1, least(p_limite, 20));
$$;
revoke execute on function public.revisao_ia_pendentes(timestamptz, int) from public, anon, authenticated;
grant execute on function public.revisao_ia_pendentes(timestamptz, int) to service_role;

-- Aviso da Chavinha mandado pelo sistema (o remetente é um usuário-robô, sem login).
create or replace function public.chavinha_aviso_robo(p_robo uuid, p_para uuid, p_texto text, p_nivel text, p_os text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_nivel not in ('normal', 'urgente', 'critico') then raise exception 'Nível inválido.'; end if;
  insert into public.chavinha_mensagens (autor_id, para_usuario_id, nivel, texto, os_numero, tela)
  values (p_robo, p_para, p_nivel, left(btrim(p_texto), 1000),
          nullif(regexp_replace(coalesce(p_os, ''), '[^0-9]', '', 'g'), ''), '/consultor')
  returning id into v_id;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_id, p_robo) on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.chavinha_aviso_robo(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.chavinha_aviso_robo(uuid, uuid, text, text, text) to service_role;

-- Chamado pela rotina: pede ao sistema para revisar as OS que entraram em Orçada.
create or replace function public.disparar_revisao_ia()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  select * into v from public.atualizacao_os_bling where id = 1;
  if not found or v.url is null or not v.ligada then
    return;
  end if;
  perform net.http_post(
    url := replace(v.url, '/api/importacao/situacoes', '/api/revisao-ia/rotina'),
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 290000
  );
end;
$$;
revoke execute on function public.disparar_revisao_ia() from public, anon, authenticated;
grant execute on function public.disparar_revisao_ia() to service_role;

select cron.schedule('revisao-ia', '1-59/5 * * * *', 'select public.disparar_revisao_ia()');
