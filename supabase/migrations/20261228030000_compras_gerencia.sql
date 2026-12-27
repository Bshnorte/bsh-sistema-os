-- Aprovação da compra na Gerência (gestor, 26/12/2026: "pode programar", compra de peças, parte 3 de 4).
--
-- compras_lotes.motivo: o que o gestor pediu para rever ao devolver a compra.
-- compras_itens.recusada_em: quando o gestor não aprovou a peça. Ela guarda o preço e só volta para ele quando a OS
-- puder ficar completa.
--
-- Nada do que está gravado muda. Pode rodar de novo. Rodar ANTES do merge.
-- Desfazer: alter table public.compras_lotes drop column if exists motivo; alter table public.compras_itens drop column if exists recusada_em;

alter table public.compras_lotes add column if not exists motivo text check (char_length(motivo) <= 300);
alter table public.compras_itens add column if not exists recusada_em timestamptz;
comment on column public.compras_lotes.motivo is 'O que o gestor pediu para rever quando devolveu a compra.';
comment on column public.compras_itens.recusada_em is 'O gestor não aprovou: volta para ele quando a OS puder ficar completa.';
notify pgrst, 'reload schema';
