-- Gravar OS no Bling fora do modo teste (gestor, 16/12/2026). Só acrescenta:
--   * ordens_servico.vendedor_bling_id: vendedor do Bling escolhido no Atendimento
--     (em branco = rodízio Marcus/Neto na hora de gravar).
--   * nomes_equipamento_bling: tabela ajustável "tipo do catálogo -> nome da loja"
--     para o campo Equipamento ("MARTELOS 2-4 KG" -> "MARTELETE").
-- Desfazer:
--   drop table if exists public.nomes_equipamento_bling;
--   alter table public.ordens_servico drop column if exists vendedor_bling_id;

alter table public.ordens_servico
  add column if not exists vendedor_bling_id bigint check (vendedor_bling_id is null or vendedor_bling_id > 0);

-- Escolhido no rascunho, como os outros campos do Atendimento.
grant update (vendedor_bling_id) on public.ordens_servico to authenticated;

create table if not exists public.nomes_equipamento_bling (
  de             text primary key check (char_length(de) between 2 and 80 and de = upper(de)),
  para           text not null check (char_length(btrim(para)) between 2 and 80),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid references public.usuarios (id) on delete set null
);

comment on table public.nomes_equipamento_bling is
  'Nome do tipo de máquina no campo Equipamento do Bling. "de" = tipo do catálogo, maiúsculo e sem acento; "para" = como a loja escreve.';

alter table public.nomes_equipamento_bling enable row level security;
revoke all on table public.nomes_equipamento_bling from anon;
revoke all on table public.nomes_equipamento_bling from authenticated;
grant select, insert, update, delete on table public.nomes_equipamento_bling to authenticated;
grant select on table public.nomes_equipamento_bling to service_role;

create policy "usuario ativo le nomes de equipamento" on public.nomes_equipamento_bling
  for select to authenticated using ((select public.eh_usuario_ativo()));
create policy "gestor inclui nomes de equipamento" on public.nomes_equipamento_bling
  for insert to authenticated with check ((select public.eh_gestor()));
create policy "gestor altera nomes de equipamento" on public.nomes_equipamento_bling
  for update to authenticated using ((select public.eh_gestor())) with check ((select public.eh_gestor()));
create policy "gestor tira nomes de equipamento" on public.nomes_equipamento_bling
  for delete to authenticated using ((select public.eh_gestor()));

-- Ponto de partida, pelo jeito que a loja escreve nas OS do Bling (16/12/2026).
insert into public.nomes_equipamento_bling (de, para) values
  ('MARTELOS 2-4 KG', 'MARTELETE'),
  ('MARTELO 4 KG', 'MARTELETE'),
  ('MARTELO', 'MARTELETE'),
  ('MARTELETE SDS PLUS', 'MARTELETE'),
  ('MARTELETE PERFURADOR DEMOLID', 'MARTELETE'),
  ('MARTELO DE DEMOLICAO', 'MARTELO DEMOLIDOR'),
  ('ESMERIL RETO', 'RETIFICA'),
  ('ESMERILHA', 'ESMERILHADEIRA'),
  ('ESMERILHADEIRA ANGULAR', 'ESMERILHADEIRA'),
  ('FURADEIRA /PARAFUSADEIRA', 'PARAFUSADEIRA'),
  ('FURADEIRA/PARAFUSADEIRA', 'PARAFUSADEIRA'),
  ('PARAFUSADEIRA COM FIO', 'PARAFUSADEIRA'),
  ('FURADEIRA IMPACTO', 'FURADEIRA DE IMPACTO'),
  ('SERRA TICO TICO', 'SERRA TICO-TICO'),
  ('SERR CIRCU', 'SERRA CIRCULAR'),
  ('APIRADOR DE PO', 'ASPIRADOR DE PO'),
  ('VIBRADOR DE CONCXRETO', 'VIBRADOR DE CONCRETO'),
  ('LIXDEIRA', 'LIXADEIRA')
on conflict (de) do nothing;
