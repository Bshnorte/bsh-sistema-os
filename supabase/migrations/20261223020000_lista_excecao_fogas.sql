-- Lista de exceção: garante a SOCIEDADE FOGAS LTDA (contato do Bling 15721247454), incluída por
-- Marcus em 14/12/2026 nos robôs do Make. A migração 20261213010000 nasceu sem ela.
-- Rodar ANTES de mesclar a virada das boas-vindas. Pode rodar de novo: não repete o ID.
-- Desfazer:
--   update public.parametros_loja set valor = (select jsonb_agg(x) from jsonb_array_elements(valor) x
--     where x <> '15721247454'::jsonb) where chave = 'lista_excecao';
update public.parametros_loja
set valor = valor || '[15721247454]'::jsonb
where chave = 'lista_excecao' and not valor @> '[15721247454]'::jsonb;

select jsonb_array_length(valor) as empresas, valor @> '[15721247454]'::jsonb as fogas_na_lista
from public.parametros_loja where chave = 'lista_excecao';
