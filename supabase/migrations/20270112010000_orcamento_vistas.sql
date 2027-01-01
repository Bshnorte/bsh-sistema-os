-- Orçamento técnico: conferência da vista explodida e OS de teste fora da programação (especificação do gestor, 01/01/2027).
--
-- Cria o histórico de conferência das vistas e a pessoa "Teste", inativa, que só existe para o cronômetro das OS TESTE BSH.
-- Não muda nenhuma tabela atual e não liga nada. Pode rodar de novo sem problema.
--
-- Desfazer:
--   drop table if exists public.vistas_conferidas;
--   delete from public.oficina_trabalhos where pessoa = 'teste'; delete from public.oficina_equipe where id = 'teste';

begin;

-- Uma linha por conferência, nunca alterada: a última de cada OS, e de cada modelo com a tensão, é a que vale.
create table if not exists public.vistas_conferidas (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  -- Modelo e tensão como a máquina foi descrita na entrada: é por aqui que a próxima igual acha a vista.
  maquina_chave text not null check (char_length(maquina_chave) between 1 and 200),
  -- Número técnico da plaqueta, quando informado.
  codigo_maquina text check (char_length(codigo_maquina) <= 40),
  versao_id uuid references public.biblioteca_versoes (id) on delete set null,
  versao_nome text not null default '' check (char_length(versao_nome) <= 200),
  situacao text not null check (situacao in ('correta', 'incompativel', 'indisponivel')),
  -- A vista que estava associada antes desta conferência.
  anterior_id uuid references public.biblioteca_versoes (id) on delete set null,
  autor text not null,
  usuario_id uuid references public.usuarios (id),
  em timestamptz not null default now()
);
create index if not exists vistas_conferidas_maquina on public.vistas_conferidas (maquina_chave, em desc);
create index if not exists vistas_conferidas_os on public.vistas_conferidas (bling_id, em desc);
alter table public.vistas_conferidas enable row level security;
revoke all on public.vistas_conferidas from anon, authenticated, public;
grant select, insert on public.vistas_conferidas to service_role;

-- Inativa: não entra na equipe, na programação nem nos indicadores.
insert into public.oficina_equipe (id, nome, papel, coordenador, ativo, ordem) values ('teste', 'Teste', 'tecnico', false, false, 99) on conflict (id) do nothing;

commit;
