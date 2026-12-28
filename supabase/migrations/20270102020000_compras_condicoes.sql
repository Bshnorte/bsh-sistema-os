-- Condição de pagamento de cada fornecedor (gestor, 28/12/2026): o que sai do caixa hoje e o que vence depois.
-- Só acrescenta colunas; pode rodar mais de uma vez.
begin;

alter table public.fornecedores
  add column if not exists condicao text,
  add column if not exists prazo_dias smallint;
comment on column public.fornecedores.condicao is 'Como a loja paga, ex.: Pix na retirada, boleto. Vazio = não informada.';
comment on column public.fornecedores.prazo_dias is 'Dias até vencer; 0 = paga na hora. Vazio = não informado: a tela avisa e não soma nem hoje nem depois.';

commit;
notify pgrst, 'reload schema';
