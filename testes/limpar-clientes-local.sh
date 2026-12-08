#!/usr/bin/env bash
# Apaga atendimentos, fotos, clientes, máquinas e eventos do banco LOCAL
# (supabase start) para os testes começarem do zero (nomes parecidos de
# rodadas anteriores disparam o aviso de cliente semelhante). Os arquivos
# de foto do armazenamento local ficam. Nunca use em outro banco.
set -euo pipefail
psql -q postgresql://postgres:postgres@127.0.0.1:54322/postgres -c "
alter table public.eventos disable trigger eventos_sem_alteracao;
alter table public.fotos disable trigger fotos_sem_alteracao;
delete from public.eventos;
delete from public.fotos;
alter table public.eventos enable trigger eventos_sem_alteracao;
alter table public.fotos enable trigger fotos_sem_alteracao;
delete from public.ordens_servico;
delete from public.clientes_bling_tentativas;
delete from public.os_bling; delete from public.notas_cliente; delete from public.contatos_cliente; delete from public.maquinas; delete from public.clientes;
delete from public.os_bling; delete from public.contatos_bling; delete from public.servicos_bling;"
