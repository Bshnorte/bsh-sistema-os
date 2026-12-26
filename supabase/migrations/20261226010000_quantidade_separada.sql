-- Quantidade a separar (gestor, 26/12/2026): a OS pede 2 e só há 1. A que existe fica na sacola e
-- só o restante vai para o lote de compra.
--
-- oficina_pecas.guardada: unidades tiradas do estoque quando não deu a quantidade inteira.
-- Vazio = a quantidade inteira da OS. Nada muda no que já está gravado.
--
-- Rodar ANTES de publicar o código. Desfazer:
--   alter table public.oficina_pecas drop column if exists guardada;

alter table public.oficina_pecas add column if not exists guardada numeric(12,3) check (guardada > 0);
comment on column public.oficina_pecas.guardada is 'Unidades do estoque na sacola quando não deu a quantidade inteira; vazio = todas.';
notify pgrst, 'reload schema';
