-- Cliente esperando o orçamento na loja (gestor, 01/01/2027, "Evolução do PCP", item 5: prioridade zero). Vale só no dia
-- em que foi marcado. Só acrescenta uma coluna; nada vai ao Bling. Pode rodar de novo sem problema.
-- Desfazer: alter table public.oficina_os drop column if exists na_loja_em;

begin;
alter table public.oficina_os add column if not exists na_loja_em timestamptz;
comment on column public.oficina_os.na_loja_em is 'Quando marcaram que o cliente espera o orçamento na loja. Vale só naquele dia.';
commit;
notify pgrst, 'reload schema';
