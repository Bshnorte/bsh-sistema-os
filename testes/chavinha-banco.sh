#!/usr/bin/env bash
# Teste do banco da Chavinha (mensagens internas) num Postgres 16 VAZIO, sem Supabase:
# cria imitações mínimas do Supabase (papéis, auth.uid(), auth.users) e das tabelas
# de que a migração depende, aplica a migração de usuários e a da Chavinha e confere
# as regras (RLS, quem vê o quê, resposta, pendências, prazo do gestor, setores).
# Dados FICTÍCIOS (nomes de exemplo). Apaga e recria o banco "chavinha_teste".
#
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/chavinha-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=chavinha_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema extensions;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now(), raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon, service_role;
-- Armazenamento (imitação mínima do Supabase Storage)
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated;
grant select, insert on storage.objects to authenticated;
SQL
P -f supabase/migrations/20261206210000_usuarios_e_perfis.sql >/dev/null
P <<'SQL' >/dev/null
create function public.eh_usuario_ativo() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuarios u where u.id = (select auth.uid()) and u.ativo) $$;
grant execute on function public.eh_usuario_ativo() to authenticated;
create table public.ordens_servico (id uuid primary key default gen_random_uuid(), codigo text not null);
create table public.os_bling (bling_id bigint primary key, numero text not null, equipamento text);
create table public.parametros_loja (chave text primary key, valor jsonb not null, descricao text,
  atualizado_em timestamptz not null default now(), atualizado_por uuid references public.usuarios (id));
grant select on public.parametros_loja to authenticated;
insert into public.os_bling values (555001, '98767', 'ESMERILHADEIRA GA7020 220V');
-- Pessoas de exemplo (fictícias): gestor, duas vendedoras/vendedores e um técnico.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'gestor@exemplo.com', '{"perfil":"gestor"}', '{"nome":"Gestor Teste"}'),
  ('00000000-0000-0000-0000-00000000000b', 'neto@exemplo.com', '{}', '{"nome":"Neto Teste"}'),
  ('00000000-0000-0000-0000-00000000000c', 'patricia@exemplo.com', '{}', '{"nome":"Patricia Teste"}'),
  ('00000000-0000-0000-0000-00000000000d', 'tecnico@exemplo.com', '{}', '{"nome":"Tecnico Teste"}'),
  ('00000000-0000-0000-0000-00000000000e', 'inativo@exemplo.com', '{}', '{"nome":"Inativo Teste"}');
update public.usuarios set ativo = false where id = '00000000-0000-0000-0000-00000000000e';
SQL
P -f supabase/migrations/20261216020000_chavinha_mensagens.sql >/dev/null
# Pessoa criada DEPOIS da Chavinha (ainda sem setor), como aconteceu com uma vendedora.
P -c "insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000000f', 'nova@exemplo.com', '{\"nome\":\"Nova Teste\"}')" >/dev/null
P -c "delete from public.setor_membros where usuario_id = '00000000-0000-0000-0000-00000000000f'" >/dev/null
P -f supabase/migrations/20261216060000_chavinha_prints.sql >/dev/null
P -f supabase/migrations/20261216070000_perfil_pcp.sql >/dev/null
# Duas vezes: o SQL do pedaço 1 pode ser rodado de novo sem problema.
P -f supabase/migrations/20261224010000_chavinha_abertas_historico.sql >/dev/null
P -f supabase/migrations/20261224010000_chavinha_abertas_historico.sql >/dev/null 2>&1

P <<'SQL'
\set QUIET on
\o /dev/null
create temp table r (ok boolean, texto text);
grant all on r to public;
create function pg_temp.como(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
  if p is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;
create function pg_temp.erro(sql text) returns text language plpgsql as $$
begin execute sql; return null; exception when others then return sqlerrm; end $$;

\set G '''00000000-0000-0000-0000-00000000000a'''
\set N '''00000000-0000-0000-0000-00000000000b'''
\set PA '''00000000-0000-0000-0000-00000000000c'''
\set T '''00000000-0000-0000-0000-00000000000d'''
\set I '''00000000-0000-0000-0000-00000000000e'''

-- Setores iniciais e membros
insert into r select count(*) = 5, '5 setores iniciais (mais PCP depois)' from public.setores where nome <> 'PCP';
insert into r select exists (select 1 from public.setor_membros m join public.setores s on s.id = m.setor_id where s.nome = 'Gestor' and m.usuario_id = :G), 'gestor começa no setor Gestor';
insert into r select exists (select 1 from public.setor_membros m join public.setores s on s.id = m.setor_id where s.nome = 'Vendas' and m.usuario_id = :N), 'vendedor começa em Vendas';
insert into r select not exists (select 1 from public.setor_membros where usuario_id = :I), 'inativo fica fora dos setores';

-- Gestor põe o técnico na Oficina (e tira de Vendas); vendedor não consegue mexer
select pg_temp.como(:G);
select public.chavinha_definir_setores(:T, array[(select id from public.setores where nome = 'Oficina')]::smallint[]);
reset role;
insert into r select (select array_agg(s.nome) from public.setor_membros m join public.setores s on s.id = m.setor_id where m.usuario_id = :T) = array['Oficina'], 'gestor define setores de uma pessoa';
select pg_temp.como(:N);
insert into r select pg_temp.erro($$select public.chavinha_definir_setores('00000000-0000-0000-0000-00000000000b', '{}')$$) like 'Só o gestor%', 'vendedor não muda setores';
insert into r select pg_temp.erro($$select public.chavinha_salvar_setor(null, 'Caixa')$$) like 'Só o gestor%', 'vendedor não cria setor';
insert into r select pg_temp.erro($$select public.chavinha_ajustar('{"lembrete_minutos": 3}')$$) like 'Só o gestor%', 'vendedor não muda os minutos';
insert into r select pg_temp.erro($$insert into public.chavinha_mensagens (autor_id, para_usuario_id, texto) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'x')$$) is not null, 'ninguém grava direto na tabela';
reset role;
select pg_temp.como(:G);
insert into r select public.chavinha_salvar_setor(null, 'Caixa') is not null, 'gestor cria setor novo';
insert into r select pg_temp.erro($$select public.chavinha_salvar_setor(null, 'oficina')$$) like 'Já existe%', 'nome de setor repetido é recusado';
insert into r select (public.chavinha_ajustar('{"lembrete_minutos": 3, "pendente_gestor_minutos": 30}') ->> 'lembrete_minutos') = '3', 'gestor muda os minutos';
reset role;

-- Anônimo não lê nada nem chama as funções
select pg_temp.como(null);
insert into r select pg_temp.erro($$select public.chavinha_caixa()$$) is not null, 'sem login não chama a caixa';
insert into r select pg_temp.erro($$select count(*) from public.chavinha_mensagens$$) is not null, 'sem login não lê mensagens';
reset role;

-- Caso real (exemplo do gestor): pergunta a UMA pessoa, ligada à OS 98767, com opções.
select pg_temp.como(:G);
create temp table ids (nome text, id uuid);
grant all on ids to public;
insert into ids select 'pergunta', public.chavinha_enviar(jsonb_build_object(
  'para_usuario', :T, 'nivel', 'urgente', 'pergunta', true, 'os_numero', 'OS 98767',
  'texto', 'Por que o porta-escovas da OS 98767 foi solicitado? Ele está danificado?',
  'opcoes', jsonb_build_array('Danificado', 'Desgaste normal', 'Engano, cancelar', '', 'quinta opção'),
  'tela', '/painel'));
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"texto":"oi","para_usuario":"00000000-0000-0000-0000-00000000000a"}')$$) like '%você mesmo%', 'não manda para si mesmo';
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"texto":"oi","para_usuario":"00000000-0000-0000-0000-00000000000e"}')$$) like '%não está ativa%', 'não manda para pessoa desativada';
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"texto":"   ","para_usuario":"00000000-0000-0000-0000-00000000000b"}')$$) like 'Escreva%', 'mensagem vazia é recusada';
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"texto":"oi"}')$$) like 'Escolha para quem%', 'sem destino é recusada';
reset role;
select pg_temp.como(:PA);
insert into ids select 'critico', public.chavinha_enviar(jsonb_build_object(
  'para_setor', (select id from public.setores where nome = 'Oficina'), 'nivel', 'critico', 'texto', 'Cliente chegando para retirar a 98767 agora!', 'os_numero', '98767'));
reset role;
insert into r select (select os_numero from public.chavinha_mensagens where id = (select id from ids where nome = 'pergunta')) = '98767', 'OS guardada só com números';
insert into r select (select opcoes from public.chavinha_mensagens where id = (select id from ids where nome = 'pergunta')) = '["Danificado", "Desgaste normal", "Engano, cancelar"]'::jsonb, 'opções: até 4, sem vazias';

-- Vendedor (Neto) não vê a pergunta ao técnico nem o crítico da Oficina
select pg_temp.como(:N);
insert into r select (select count(*) from public.chavinha_mensagens) = 0, 'vendedor não lê mensagens de outros (RLS)';
insert into r select jsonb_array_length(public.chavinha_caixa('todas') -> 'conversas') = 0, 'caixa do vendedor vem vazia';
insert into r select pg_temp.erro(format($$select public.chavinha_enviar('{"texto":"intrometido","fio_id":"%s"}')$$, (select id from ids where nome = 'pergunta'))) like 'Conversa não encontrada%', 'vendedor não responde conversa que não vê';
reset role;

-- Técnico vê as duas, ambas pendentes; o crítico vem primeiro
select pg_temp.como(:T);
insert into r select (select count(*) from public.chavinha_mensagens) = 2, 'técnico lê o que é dele e do setor dele';
insert into r select (public.chavinha_caixa() ->> 'nao_lidas')::int = 2, 'contador do técnico = 2';
insert into r select jsonb_array_length(public.chavinha_caixa() -> 'pendentes') = 2, 'duas pendências para o técnico';
insert into r select (public.chavinha_caixa() -> 'pendentes' -> 0 ->> 'nivel') = 'critico', 'crítico primeiro nas pendências';
insert into r select (select c ->> 'os_bling_id' from jsonb_array_elements(public.chavinha_caixa('para_mim') -> 'conversas') c where c ->> 'id' = (select id::text from ids where nome = 'pergunta')) = '555001', 'conversa traz a OS do Bling para abrir o resumo';
-- Responde com um toque
select public.chavinha_enviar(jsonb_build_object('fio_id', (select id from ids where nome = 'pergunta'), 'texto', 'Desgaste normal'));
select public.chavinha_marcar_lidas(array[(select id from ids where nome = 'pergunta')]);
insert into r select jsonb_array_length(public.chavinha_caixa() -> 'pendentes') = 1, 'respondida sai das pendências do técnico';
insert into r select (public.chavinha_caixa() ->> 'nao_lidas')::int = 1, 'contador do técnico baixa';
reset role;
insert into r select (select recebido_por from public.chavinha_mensagens where id = (select id from ids where nome = 'pergunta')) = :T, 'quem respondeu fica gravado';

-- A resposta volta para o gestor como não lida
select pg_temp.como(:G);
insert into r select (public.chavinha_caixa() ->> 'nao_lidas')::int = 1, 'resposta chega ao gestor (não lida)';
insert into r select exists (select 1 from jsonb_array_elements(public.chavinha_caixa('para_mim') -> 'conversas') c where c ->> 'id' = (select id::text from ids where nome = 'pergunta')), 'conversa com resposta nova aparece em "para mim" de quem perguntou';
insert into r select (select c -> 'respostas' -> 0 ->> 'texto' from jsonb_array_elements(public.chavinha_caixa('enviadas') -> 'conversas') c where c ->> 'id' = (select id::text from ids where nome = 'pergunta')) = 'Desgaste normal', 'resposta aparece no fio';
insert into r select jsonb_array_length(public.chavinha_caixa('todas', '98767') -> 'conversas') = 2, 'busca pelo nº da OS';
insert into r select jsonb_array_length(public.chavinha_caixa('todas', 'porta-escovas') -> 'conversas') = 1, 'busca por texto';
insert into r select jsonb_array_length(public.chavinha_caixa('todas', 'tecnico') -> 'conversas') >= 1, 'busca por nome';
-- Gestor ainda não recebe o crítico como pendência dele (não passou o prazo)
insert into r select not exists (select 1 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p where p ->> 'nivel' = 'critico'), 'crítico dentro do prazo não sobe ao gestor';
reset role;

-- Passa o prazo: crítico sem resposta (5 min) e normal sem resposta (30 min) sobem ao gestor
update public.chavinha_mensagens set criado_em = now() - interval '6 minutes' where id = (select id from ids where nome = 'critico');
select pg_temp.como(:PA);
insert into ids select 'normal', public.chavinha_enviar(jsonb_build_object('para_usuario', :N, 'texto', 'Neto, ligou o cliente da 98767?'));
reset role;
update public.chavinha_mensagens set criado_em = now() - interval '20 minutes' where id = (select id from ids where nome = 'normal');
select pg_temp.como(:G);
insert into r select exists (select 1 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p where p ->> 'nivel' = 'critico' and (p ->> 'escalado')::boolean), 'crítico vencido sobe ao gestor';
insert into r select not exists (select 1 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p where p ->> 'id' = (select id::text from ids where nome = 'normal')), 'normal com 20 min ainda não sobe (prazo 30)';
insert into r select jsonb_array_length(public.chavinha_caixa('pendencias') -> 'conversas') = 2, 'tela de pendências do gestor mostra todas sem resposta';
reset role;
update public.chavinha_mensagens set criado_em = now() - interval '31 minutes' where id = (select id from ids where nome = 'normal');
select pg_temp.como(:G);
insert into r select exists (select 1 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p where p ->> 'id' = (select id::text from ids where nome = 'normal')), 'normal vencido sobe ao gestor';
reset role;

-- Patricia (autora) vê a dela; não vê a do gestor ao técnico
select pg_temp.como(:PA);
insert into r select (select count(*) from public.chavinha_mensagens) = 2, 'autora vê só as próprias conversas';
reset role;
select pg_temp.como(:N);
insert into r select pg_temp.erro(format($$select public.chavinha_resolvido('%s')$$, (select id from ids where nome = 'critico'))) is not null, 'quem não é do setor nem autor não resolve';
reset role;
select pg_temp.como(:PA);
select public.chavinha_resolvido((select id from ids where nome = 'normal'));
insert into r select jsonb_array_length(public.chavinha_caixa('pendencias') -> 'conversas') = 1, 'resolvida pela autora sai das pendências (fica só o crítico)';
reset role;

-- Técnico resolve o crítico (vale como resposta)
select pg_temp.como(:T);
select public.chavinha_resolvido((select id from ids where nome = 'critico'));
insert into r select jsonb_array_length(public.chavinha_caixa() -> 'pendentes') = 0, 'sem pendências para o técnico';
reset role;
select pg_temp.como(:G);
insert into r select jsonb_array_length(public.chavinha_caixa() -> 'pendentes') = 0, 'sem pendências para o gestor';
reset role;
-- Setor automático
insert into r select exists (select 1 from public.setor_membros m join public.setores s on s.id = m.setor_id where s.nome = 'Vendas' and m.usuario_id = '00000000-0000-0000-0000-00000000000f'), 'pessoa ativa sem setor entrou em Vendas';
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000010', 'g2@exemplo.com', '{"perfil":"gestor"}', '{"nome":"Gestor Dois"}');
insert into r select exists (select 1 from public.setor_membros m join public.setores s on s.id = m.setor_id where s.nome = 'Gestor' and m.usuario_id = '00000000-0000-0000-0000-000000000010'), 'gestor novo entra sozinho no setor Gestor';
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000011', 'v3@exemplo.com', '{"nome":"Vendedor Tres"}');
insert into r select exists (select 1 from public.setor_membros m join public.setores s on s.id = m.setor_id where s.nome = 'Vendas' and m.usuario_id = '00000000-0000-0000-0000-000000000011'), 'vendedor novo entra sozinho em Vendas';

-- Perfil PCP: criado como vendedor (gatilho do login) e trocado para PCP pelo gestor
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000012', 'pcp@exemplo.com', '{"nome":"Henrique Teste"}');
update public.usuarios set perfil = 'pcp' where id = '00000000-0000-0000-0000-000000000012';
insert into r select (select array_agg(s.nome) from public.setor_membros m join public.setores s on s.id = m.setor_id where m.usuario_id = '00000000-0000-0000-0000-000000000012') = array['PCP'], 'virou PCP: sai de Vendas e entra no setor PCP';
select pg_temp.como('00000000-0000-0000-0000-000000000012');
insert into r select public.chavinha_enviar(jsonb_build_object('para_setor', (select id from public.setores where nome = 'Oficina'), 'texto', 'Qual a próxima da fila?')) is not null, 'PCP manda mensagem pela Chavinha';
reset role;

-- Prints: gestor cola imagem e manda ao técnico
select pg_temp.como(:G);
insert into storage.objects (bucket_id, name) values ('chavinha-anexos', '00000000-0000-0000-0000-00000000000a/print1.png');
insert into r select pg_temp.erro($$insert into storage.objects (bucket_id, name) values ('chavinha-anexos', '00000000-0000-0000-0000-00000000000b/alheio.png')$$) is not null, 'não envia imagem na pasta de outra pessoa';
insert into ids select 'print', public.chavinha_enviar(jsonb_build_object('para_usuario', :T, 'texto', '', 'anexos', jsonb_build_array('00000000-0000-0000-0000-00000000000a/print1.png')));
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"para_usuario":"00000000-0000-0000-0000-00000000000d","texto":"de novo","anexos":["00000000-0000-0000-0000-00000000000a/print1.png"]}')$$) like 'Imagem inválida%', 'mesma imagem não vale duas vezes';
insert into r select pg_temp.erro($$select public.chavinha_enviar('{"para_usuario":"00000000-0000-0000-0000-00000000000d","texto":"x","anexos":["00000000-0000-0000-0000-00000000000a/nao-existe.png"]}')$$) like 'Imagem inválida%', 'imagem que não foi enviada é recusada';
reset role;
insert into r select (select texto from public.chavinha_mensagens where id = (select id from ids where nome = 'print')) = '📷 Imagem', 'só o print, sem texto: vira "📷 Imagem"';
-- Neto (vendas) não vê a imagem; técnico vê
select pg_temp.como(:N);
insert into r select (select count(*) from storage.objects where name like '%print1.png') = 0, 'quem não é da conversa não vê a imagem';
reset role;
select pg_temp.como(:T);
insert into r select (select count(*) from storage.objects where name like '%print1.png') = 1, 'destinatário vê a imagem';
insert into r select (select c -> 'anexos' ->> 0 from jsonb_array_elements(public.chavinha_caixa('todas') -> 'conversas') c where c ->> 'id' = (select id::text from ids where nome = 'print')) like '%print1.png', 'caixa devolve o caminho da imagem';
insert into r select (select p -> 'anexos' ->> 0 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p where p ->> 'id' = (select id::text from ids where nome = 'print')) like '%print1.png', 'pendência (tela travada) também traz a imagem';
insert into storage.objects (bucket_id, name) values ('chavinha-anexos', '00000000-0000-0000-0000-00000000000d/resp.png');
select public.chavinha_enviar(jsonb_build_object('fio_id', (select id from ids where nome = 'print'), 'texto', 'olha aqui', 'anexos', jsonb_build_array('00000000-0000-0000-0000-00000000000d/resp.png')));
insert into r select (select c -> 'respostas' -> 0 -> 'anexos' ->> 0 from jsonb_array_elements(public.chavinha_caixa('todas') -> 'conversas') c where c ->> 'id' = (select id::text from ids where nome = 'print')) like '%resp.png', 'resposta também leva imagem';
reset role;
select pg_temp.como(:G);
insert into r select (select count(*) from storage.objects where name like '%resp.png') = 1, 'gestor vê a imagem da resposta';
insert into r select pg_temp.erro($$delete from storage.objects$$) is not null or (select count(*) from storage.objects) = 2, 'ninguém apaga imagem';
reset role;

-- Pedaço 1 (24/12/2026): Em aberto e Histórico
create function pg_temp.tem(p_filtro text, p_nome text, p_busca text default null, p_pessoa uuid default null) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.chavinha_caixa(p_filtro, p_busca, 60, p_pessoa) -> 'conversas') c
    where c ->> 'id' = (select id::text from ids where nome = p_nome)) $$;
select pg_temp.como(:G);
insert into r select pg_temp.tem('abertas', 'pergunta'), 'respondida e não resolvida continua em Em aberto';
insert into r select not pg_temp.tem('historico', 'pergunta'), 'respondida e não resolvida não vai ao Histórico';
insert into r select not pg_temp.tem('abertas', 'critico') and not pg_temp.tem('historico', 'critico'), 'conversa de outras pessoas não entra nas abas do gestor';
insert into r select pg_temp.tem('todas', 'critico'), 'gestor ainda acha a conversa dos outros em Todas';
insert into r select (public.chavinha_caixa('abertas') ->> 'total_abertas')::int = jsonb_array_length(public.chavinha_caixa('abertas') -> 'conversas'), 'total em aberto igual à lista';
reset role;
select pg_temp.como(:T);
insert into r select pg_temp.tem('historico', 'critico') and not pg_temp.tem('abertas', 'critico'), 'resolvida sai de Em aberto e vai ao Histórico';
insert into r select pg_temp.tem('historico', 'critico', 'ga7020'), 'Histórico: busca pela máquina da OS';
insert into r select pg_temp.tem('historico', 'critico', 'retirar'), 'Histórico: busca por palavra';
insert into r select not pg_temp.tem('historico', 'critico', 'furadeira'), 'Histórico: busca que não bate não traz nada';
insert into r select pg_temp.tem('historico', 'critico', null, :PA) and not pg_temp.tem('historico', 'critico', null, :N), 'Histórico: filtro por pessoa';
reset role;
select pg_temp.como(:N);
insert into r select pg_temp.erro(format($$select public.chavinha_reabrir('%s')$$, (select id from ids where nome = 'critico'))) like 'Sem permissão%', 'quem não participa não reabre';
insert into r select not pg_temp.tem('historico', 'critico') and not pg_temp.tem('todas', 'critico'), 'quem não participa não vê, em nenhuma aba';
insert into r select pg_temp.erro($$select public.chavinha_participo('00000000-0000-0000-0000-000000000001')$$) is not null, 'função interna não é chamada de fora';
reset role;
select pg_temp.como(:PA);
select public.chavinha_reabrir((select id from ids where nome = 'critico'));
select public.chavinha_reabrir((select id from ids where nome = 'critico'));
insert into r select pg_temp.tem('abertas', 'critico') and not pg_temp.tem('historico', 'critico'), 'reaberta volta para Em aberto';
insert into r select (select count(*) from public.chavinha_mensagens where fio_id = (select id from ids where nome = 'critico') and texto like '↩ Reabriu%Tecnico Teste%') = 1, 'fica escrito quem reabriu e quem tinha resolvido (uma vez só)';
reset role;
select pg_temp.como(:T);
insert into r select not exists (select 1 from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') x where x ->> 'nivel' = 'critico'), 'reabrir crítico não trava a tela de novo';
reset role;
select pg_temp.como(null);
insert into r select pg_temp.erro($$select public.chavinha_reabrir('00000000-0000-0000-0000-000000000001')$$) is not null, 'sem login não reabre';
reset role;
-- Limite pequeno: o assunto aberto mais antigo nunca fica escondido
select pg_temp.como(:G);
select public.chavinha_enviar(jsonb_build_object('para_usuario', :N, 'texto', 'recente ' || n)) from generate_series(1, 5) n;
insert into r select (public.chavinha_caixa('abertas', null, 1) -> 'conversas' -> 0 ->> 'id') = (select m.id::text from public.chavinha_mensagens m where m.fio_id is null and m.resolvido_em is null and (m.autor_id = :G or m.para_usuario_id = :G) order by m.criado_em limit 1), 'Em aberto: o mais antigo vem primeiro';
reset role;

-- Ninguém apaga nem altera direto
select pg_temp.como(:G);
insert into r select pg_temp.erro($$delete from public.chavinha_mensagens$$) is not null, 'gestor não apaga mensagens';
insert into r select pg_temp.erro($$update public.chavinha_mensagens set texto = 'x'$$) is not null, 'gestor não altera mensagens';
reset role;

\o
\pset tuples_only on
select case when ok then 'OK    ' else 'FALHA ' end || texto from r;
select format('%s de %s conferências OK', count(*) filter (where ok), count(*)) from r;
select case when bool_and(ok) then 'TUDO OK' else 'HÁ FALHAS' end from r;
SQL

# Prazos no horário comercial (26/12/2026). Duas vezes: pode rodar de novo sem problema.
P -c "insert into public.parametros_loja (chave, valor) values ('feriados', '[\"2026-12-25\", \"2027-01-01\"]') on conflict (chave) do update set valor = excluded.valor" >/dev/null
P -f supabase/migrations/20261226040000_chavinha_horario_comercial.sql >/dev/null
P -f supabase/migrations/20261226040000_chavinha_horario_comercial.sql >/dev/null 2>&1
P <<'SQL'
\o /dev/null
create temp table r (ok boolean, texto text);
grant all on r to public;
create function pg_temp.lim(p_min int, p_agora text) returns text language sql as $$
  select to_char(public.chavinha_limite(p_min, (p_agora || '-04')::timestamptz) at time zone 'America/Manaus', 'DD/MM HH24:MI') $$;
create function pg_temp.erro(sql text) returns text language plpgsql as $$
begin execute sql; return null; exception when others then return sqlerrm; end $$;
insert into r values
  (pg_temp.lim(60, '2026-12-22 10:00') = '22/12 09:00', 'dia normal: 60 min são 60 min'),
  (pg_temp.lim(60, '2026-12-23 08:59') = '22/12 16:59', 'manhã seguinte 8:59: a mensagem da noite ainda não venceu'),
  (pg_temp.lim(60, '2026-12-23 09:00') = '23/12 08:00', 'manhã seguinte 9:00: a mensagem da noite venceu'),
  (pg_temp.lim(60, '2026-12-22 22:00') = '22/12 16:00', 'à noite o relógio para às 17:00'),
  (pg_temp.lim(60, '2026-12-26 20:00') = '26/12 11:00', 'sábado para às 12:00'),
  (pg_temp.lim(60, '2026-12-28 08:30') = '26/12 11:30', 'segunda 8:30: sobra do sábado, sem o domingo'),
  (pg_temp.lim(60, '2026-12-26 08:30') = '24/12 16:30', 'Natal não conta'),
  (pg_temp.lim(5, '2026-12-28 07:00') = '26/12 11:55', 'crítico também espera a loja abrir'),
  (pg_temp.lim(1440, '2026-12-26 20:00') = '22/12 15:00', 'prazo de vários dias');
insert into r select public.chavinha_prazo_gestor('normal') = now() - public.chavinha_limite((public.chavinha_parametros() ->> 'pendente_gestor_minutos')::int, now()), 'o prazo usado na caixa vem do horário comercial';
insert into r select jsonb_typeof(public.chavinha_parametros() -> 'aberto') = 'boolean', 'a tela sabe se a loja está aberta';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false); set role authenticated;
insert into r select pg_temp.erro($$select public.feriado_marcar('2027-02-09', true)$$) like 'Só o gestor%', 'vendedor não muda feriado';
insert into r select pg_temp.erro($$select public.chavinha_limite(1, now())$$) is not null, 'função interna não é chamada de fora';
-- Na caixa de verdade: um minuto antes e um depois do limite, a qualquer hora do dia.
create temp table m as select public.chavinha_enviar('{"para_usuario":"00000000-0000-0000-0000-00000000000c","texto":"venceu"}') as velha, public.chavinha_enviar('{"para_usuario":"00000000-0000-0000-0000-00000000000c","texto":"no prazo"}') as nova;
grant select on m to public;
reset role;
update public.chavinha_mensagens set criado_em = now() - public.chavinha_prazo_gestor('normal') - interval '5 seconds' where id = (select velha from m);
update public.chavinha_mensagens set criado_em = now() - public.chavinha_prazo_gestor('normal') + interval '1 minute' where id = (select nova from m);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); set role authenticated;
insert into r select count(*) filter (where p ->> 'id' = (select velha::text from m)) = 1 and count(*) filter (where p ->> 'id' = (select nova::text from m)) = 0, 'ao gestor sobe só a que venceu'
  from jsonb_array_elements(public.chavinha_caixa() -> 'pendentes') p;
insert into r select public.feriado_marcar('2026-12-28', true) = '["2026-12-25", "2026-12-28", "2027-01-01"]'::jsonb, 'gestor põe feriado, em ordem';
insert into r select public.feriado_marcar('2026-12-28', true) = '["2026-12-25", "2026-12-28", "2027-01-01"]'::jsonb, 'repetir não duplica';
reset role;
insert into r select pg_temp.lim(60, '2026-12-28 15:00') = '26/12 11:00', 'feriado novo já vale no prazo';
set role authenticated;
insert into r select public.feriado_marcar('2026-12-28', false) = '["2026-12-25", "2027-01-01"]'::jsonb, 'gestor tira feriado';
insert into r select not public.chavinha_ajustar('{"lembrete_minutos": 7}') ? 'aberto', 'ajuste de minutos continua, sem guardar "aberto"';
reset role;
\o
\pset tuples_only on
select case when ok then 'OK    ' else 'FALHA ' end || texto from r;
select case when bool_and(ok) then 'TUDO OK (horário comercial)' else 'HÁ FALHAS' end from r;
SQL
