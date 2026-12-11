-- Painel de OS, pedaço 2 (visão operacional; autorizado pelo gestor em 11/12/2026).
--
-- * parametros_loja: valores que o gestor pode mudar sem programação (spec v0.3,
--   "Valores iniciais"): limites 🟡/🔴 por situação, feriados e estadia.
--   Já nasce com os valores iniciais aprovados. A tela de ajustes é o pedaço 4.
-- * vendedores_bling: nome de cada código de vendedor do Bling (bruto->vendedor->id)
--   e, se quiser, o usuário do sistema que é esse vendedor (chip "Minhas").
--
-- Leitura: qualquer usuário ativo. Gravação: só o servidor, depois de conferir que
-- quem pediu é gestor. Nada muda no Bling.
--
-- Desfazer:
--   (a retirada de gravação do servidor no histórico não precisa ser desfeita)
--   drop table if exists public.vendedores_bling;
--   drop table if exists public.parametros_loja;

create table public.parametros_loja (
  chave          text primary key,
  valor          jsonb not null,
  descricao      text,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid references public.usuarios (id)
);
comment on table public.parametros_loja is 'Parâmetros da loja que o gestor ajusta sem programação (limites do painel, feriados, estadia). Só o servidor grava.';

alter table public.parametros_loja enable row level security;
revoke all on public.parametros_loja from anon, authenticated, public, service_role;
grant select on public.parametros_loja to authenticated;
grant select, insert, update on public.parametros_loja to service_role;
create policy "usuario ativo le parametros da loja" on public.parametros_loja for select to authenticated
  using ((select public.eh_usuario_ativo()));

create table public.vendedores_bling (
  codigo         bigint primary key,
  nome           text not null check (length(trim(nome)) between 1 and 60),
  usuario_id     uuid references public.usuarios (id),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid references public.usuarios (id)
);
create unique index vendedores_bling_usuario on public.vendedores_bling (usuario_id) where usuario_id is not null;
comment on table public.vendedores_bling is 'Nome dado pelo gestor a cada código de vendedor do Bling. Só o servidor grava.';

alter table public.vendedores_bling enable row level security;
revoke all on public.vendedores_bling from anon, authenticated, public, service_role;
grant select on public.vendedores_bling to authenticated;
grant select, insert, update, delete on public.vendedores_bling to service_role;
create policy "usuario ativo le vendedores" on public.vendedores_bling for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- Histórico de situações (pedaço 1): só o gatilho grava. No banco local o servidor
-- ganhava insert/update/delete por padrão; aqui fica igual ao hospedado (só leitura).
revoke insert, update, delete, truncate on public.os_bling_situacoes from service_role;

-- Valores iniciais (spec v0.3, aprovados em 11/12/2026). Dias corridos, exceto
-- "uteis": true (Aprovada e Em andamento contam dias úteis desde a aprovação).
insert into public.parametros_loja (chave, valor, descricao) values
('painel_limites', '{
  "em_aberto":            {"amarelo": 1,  "vermelho": 2},
  "orcada":               {"amarelo": 1,  "vermelho": 1},
  "aguardando_aprovacao": {"amarelo": 2,  "vermelho": 5},
  "conserto":             {"amarelo": 3,  "vermelho": 4, "uteis": true},
  "aguardando_peca":      {"amarelo": 7,  "vermelho": 10},
  "aguardando_componentes": {"amarelo": 10, "vermelho": 15},
  "servico_concluido":    {"amarelo": 5,  "vermelho": 7},
  "nao_aprovada":         {"amarelo": 3,  "vermelho": 5},
  "remontado":            {"amarelo": 5,  "vermelho": 7}
}'::jsonb, 'Limites 🟡 (vencendo a partir de) e 🔴 (atrasada a partir de) por situação, em dias.'),
('feriados', '[
  "2026-09-05", "2026-09-07", "2026-10-12", "2026-10-24", "2026-11-02", "2026-11-15", "2026-11-20",
  "2026-12-08", "2026-12-25",
  "2027-01-01", "2027-03-26", "2027-04-21", "2027-05-01", "2027-09-05", "2027-09-07",
  "2027-10-12", "2027-10-24", "2027-11-02", "2027-11-15", "2027-11-20", "2027-12-08", "2027-12-25"
]'::jsonb, 'Dias em que a loja não abre (nacionais, Amazonas e Manaus). Não contam como dia útil.'),
('estadia', '{"valor_dia": 2, "a_partir_do_dia": 8}'::jsonb, 'Estadia: R$ por dia, contada da conclusão do serviço, a partir do dia indicado.');
