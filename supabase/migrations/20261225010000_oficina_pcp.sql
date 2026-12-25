-- Oficina e PCP (gestor, 25/12/2026: "programar tudo", "oficina", "pcp"), conforme o protótipo V7.
--
-- Tabelas novas, todas com RLS ligado e SEM política: só o servidor lê e grava, depois de conferir o
-- perfil de quem está logado (gestor ou PCP). Nada das tabelas atuais muda e nada vai ao Bling.
-- Pode rodar de novo sem problema.
--
-- Desfazer (apaga o que foi registrado nestas telas):
--   drop table if exists public.compras_cotacoes, public.compras_itens, public.compras_lotes, public.fornecedores,
--     public.pecas_compativeis, public.oficina_eventos, public.oficina_anotacoes, public.oficina_sugestoes,
--     public.oficina_obs_pcp, public.oficina_plano, public.oficina_ausencias, public.oficina_trabalhos,
--     public.oficina_pecas, public.oficina_os, public.oficina_equipe, public.oficina_separacoes;
--   delete from public.parametros_loja where chave = 'oficina';

begin;

create table if not exists public.oficina_equipe (
  id text primary key check (id ~ '^[a-z]{2,30}$'),
  nome text not null,
  papel text not null check (papel in ('tecnico', 'auxiliar')),
  coordenador boolean not null default false,
  ativo boolean not null default true,
  ordem smallint not null default 0
);
insert into public.oficina_equipe (id, nome, papel, coordenador, ordem) values
  ('janderson', 'Janderson', 'tecnico', true, 1),
  ('adayan', 'Adayan', 'tecnico', false, 2),
  ('gabriel', 'Gabriel', 'auxiliar', false, 3)
on conflict (id) do nothing;

-- O que só o nosso sistema sabe de cada OS. A data de saída continua sendo a "Data prevista" do Bling.
create table if not exists public.oficina_os (
  bling_id bigint primary key references public.os_bling (bling_id) on delete cascade,
  saida_minuto smallint check (saida_minuto between 0 and 1439),
  prioridade boolean not null default false,
  sacola smallint check (sacola between 1 and 999),
  lavada_em timestamptz,
  lavada_por text,
  na_oficina_em timestamptz,
  na_oficina_por uuid references public.usuarios (id),
  liberada_sem_peca_em timestamptz,
  liberada_sem_peca_por uuid references public.usuarios (id),
  terminada_em timestamptz,
  terminada_por text,
  local text check (char_length(local) <= 20),
  prazo_decidido_em timestamptz,
  prazo_proposto timestamptz,
  atualizado_em timestamptz not null default now()
);
-- Uma sacola (S1, S2...) não pode estar em duas OS.
create unique index if not exists oficina_os_sacola on public.oficina_os (sacola) where sacola is not null;

create table if not exists public.oficina_pecas (
  bling_id bigint not null references public.os_bling (bling_id) on delete cascade,
  chave text not null check (char_length(chave) between 1 and 80),
  situacao text not null check (situacao in ('ok', 'falta')),
  origem text,
  codigo_usado text,
  preco numeric(12,2),
  sem_nota boolean not null default false,
  em timestamptz not null default now(),
  por uuid references public.usuarios (id),
  primary key (bling_id, chave)
);

-- Trabalho começado: orçamento (o), montagem (m), lavagem (l) ou remontagem (r).
create table if not exists public.oficina_trabalhos (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete cascade,
  tipo text not null check (tipo in ('o', 'm', 'l', 'r')),
  pessoa text not null references public.oficina_equipe (id),
  inicio timestamptz not null default now(),
  fim timestamptz,
  resultado text check (resultado in ('terminou', 'parou')),
  motivo text,
  texto text check (char_length(texto) <= 1000),
  peca_chave text,
  acessorios jsonb,
  resolvido_em timestamptz,
  resolvido_por uuid references public.usuarios (id),
  solucao text,
  por uuid references public.usuarios (id)
);
create unique index if not exists oficina_trabalhos_um_por_pessoa on public.oficina_trabalhos (pessoa) where fim is null;
create unique index if not exists oficina_trabalhos_um_por_os on public.oficina_trabalhos (bling_id) where fim is null;
create index if not exists oficina_trabalhos_os on public.oficina_trabalhos (bling_id, inicio desc);

-- Só a exceção: quem não veio ou não vem. "loja" = fechada no dia.
create table if not exists public.oficina_ausencias (
  pessoa text not null,
  dia date not null,
  motivo text not null check (char_length(motivo) between 1 and 200),
  em timestamptz not null default now(),
  por uuid references public.usuarios (id),
  primary key (pessoa, dia)
);

-- Ordem mudada à mão (arrastar). Uma linha só; ordem vazia = o sistema organiza.
create table if not exists public.oficina_plano (
  id smallint primary key default 1 check (id = 1),
  ordem jsonb,
  minimos jsonb not null default '{}'::jsonb,
  versao integer not null default 0,
  em timestamptz not null default now(),
  por uuid references public.usuarios (id)
);
insert into public.oficina_plano (id) values (1) on conflict (id) do nothing;

-- Observação do PCP para ele mesmo: não aparece para técnico nem consultor.
create table if not exists public.oficina_obs_pcp (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete cascade,
  texto text not null check (char_length(btrim(texto)) between 1 and 1000),
  autor text not null,
  em timestamptz not null default now(),
  apagada_em timestamptz
);
create index if not exists oficina_obs_pcp_os on public.oficina_obs_pcp (bling_id) where apagada_em is null;

-- Desde quando uma sugestão urgente está sem atendimento (1 hora = a Chavinha avisa o gestor, uma vez).
create table if not exists public.oficina_sugestoes (
  chave text primary key,
  vista_em timestamptz not null default now(),
  avisada_em timestamptz
);

-- Anotação do técnico numa peça da vista explodida: vale para toda máquina igual.
create table if not exists public.oficina_anotacoes (
  id bigint generated always as identity primary key,
  modelo text not null,
  posicao text not null check (char_length(posicao) between 1 and 30),
  texto text not null check (char_length(btrim(texto)) between 1 and 500),
  autor text not null,
  em timestamptz not null default now(),
  apagada_em timestamptz
);
create index if not exists oficina_anotacoes_modelo on public.oficina_anotacoes (modelo) where apagada_em is null;

create table if not exists public.fornecedores (
  nome text primary key,
  contato text,
  canal text not null default 'Kommo',
  ativo boolean not null default true
);
insert into public.fornecedores (nome, contato, canal) values
  ('Makita', null, 'Portal'), ('TV Lar', 'Jairo', 'Kommo'), ('Xavier', 'Carlos', 'Kommo'), ('ABA', 'Rogerio', 'Kommo'),
  ('Gama', 'Bia', 'Kommo'), ('ATD', 'Tales', 'Kommo'), ('Santos', 'Santos Ferramentas', 'Kommo'), ('Internet', null, 'Site')
on conflict (nome) do nothing;

create table if not exists public.compras_lotes (
  id bigint generated always as identity primary key,
  situacao text not null default 'cotando' check (situacao in ('cotando', 'marcus', 'comprado', 'fim')),
  urgente boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid references public.usuarios (id),
  enviado_em timestamptz,
  enviado_por uuid references public.usuarios (id),
  decidido_em timestamptz,
  decidido_por uuid references public.usuarios (id)
);

create table if not exists public.compras_itens (
  id bigint generated always as identity primary key,
  lote_id bigint not null references public.compras_lotes (id),
  bling_id bigint references public.os_bling (bling_id) on delete cascade,
  chave text not null,
  codigo text not null,
  nome text not null default '',
  marca text not null default '',
  qtd numeric(12,3) not null check (qtd > 0),
  -- Peça compatível aprovada, no lugar da original.
  codigo_usado text,
  situacao text not null default 'cotando' check (situacao in ('cotando', 'marcus', 'comprada', 'chegou', 'passou', 'tirada')),
  fornecedor text,
  preco numeric(12,2),
  prazo text,
  hunter_os bigint,
  cliente_aceitou_em timestamptz,
  origem text not null default 'pcp' check (origem in ('pcp', 'ia')),
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  chegou_em timestamptz
);
-- A mesma peça da mesma OS nunca está em dois lotes ao mesmo tempo.
create unique index if not exists compras_itens_uma_vez on public.compras_itens (bling_id, chave)
  where bling_id is not null and situacao in ('cotando', 'marcus', 'comprada');
create unique index if not exists compras_itens_estoque on public.compras_itens (lote_id, chave)
  where bling_id is null and situacao in ('cotando', 'marcus', 'comprada');
create index if not exists compras_itens_lote on public.compras_itens (lote_id);

-- Uma linha por peça do lote e fornecedor: marcado, pedido enviado e a resposta.
create table if not exists public.compras_cotacoes (
  lote_id bigint not null references public.compras_lotes (id) on delete cascade,
  grupo text not null,
  fornecedor text not null references public.fornecedores (nome),
  marcado boolean not null default true,
  escolhido boolean not null default false,
  qtd_pedida numeric(12,3),
  enviado_em timestamptz,
  respondido_em timestamptz,
  nao_tem boolean not null default false,
  preco numeric(12,2) check (preco > 0),
  qtd_tem numeric(12,3),
  prazo text,
  primary key (lote_id, grupo, fornecedor)
);

create table if not exists public.pecas_compativeis (
  id bigint generated always as identity primary key,
  original text not null,
  original_chave text not null,
  compativel text not null,
  compativel_chave text not null,
  nome text not null default '',
  marca text not null default '',
  motivo text not null check (char_length(btrim(motivo)) between 1 and 500),
  sugerida_por text not null,
  situacao text not null default 'janderson' check (situacao in ('janderson', 'marcus', 'aprovada', 'nao_serve')),
  criado_em timestamptz not null default now(),
  tecnico_em timestamptz,
  decidido_em timestamptz,
  decidido_por uuid references public.usuarios (id),
  unique (original_chave, compativel_chave)
);

-- Cada separação de várias OS juntas (supermercado): o número vai impresso na folha e nos pickings.
create table if not exists public.oficina_separacoes (
  id bigint generated always as identity primary key,
  os bigint[] not null,
  em timestamptz not null default now(),
  por uuid references public.usuarios (id)
);

-- Tudo o que foi feito em cada OS e lote (nunca apagado).
create table if not exists public.oficina_eventos (
  id bigint generated always as identity primary key,
  bling_id bigint,
  chave text,
  lote_id bigint,
  texto text not null,
  autor text not null,
  em timestamptz not null default now()
);
create index if not exists oficina_eventos_os on public.oficina_eventos (bling_id, em desc);

-- Tempos médios supostos (o gestor ainda não confirmou) e a troca de situação no Bling, DESLIGADA.
insert into public.parametros_loja (chave, valor, descricao) values
  ('oficina', '{"montagem_min":90,"orcamento_min":40,"remontagem_min":60,"lavagem_min":30,"lavagem_grande_min":50,"bling_situacao":false}'::jsonb,
   'Oficina e PCP: tempos em minutos; bling_situacao = muda a situação da OS no Bling sozinho (só com OK do gestor)')
on conflict (chave) do nothing;

do $$
declare t text;
begin
  foreach t in array array['oficina_equipe','oficina_os','oficina_pecas','oficina_trabalhos','oficina_ausencias','oficina_plano',
    'oficina_obs_pcp','oficina_sugestoes','oficina_anotacoes','fornecedores','compras_lotes','compras_itens','compras_cotacoes',
    'pecas_compativeis','oficina_eventos','oficina_separacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
-- O histórico não se apaga nem se altera.
revoke update, delete on public.oficina_eventos from service_role;

commit;
notify pgrst, 'reload schema';
