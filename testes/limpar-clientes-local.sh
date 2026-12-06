#!/usr/bin/env bash
# Apaga clientes, máquinas e eventos do banco LOCAL (supabase start) para
# os testes do pedaço 2 começarem do zero (nomes parecidos de rodadas
# anteriores disparam o aviso de cliente semelhante). Nunca use em outro banco.
set -euo pipefail
psql -q postgresql://postgres:postgres@127.0.0.1:54322/postgres -c "
alter table public.eventos disable trigger eventos_sem_alteracao;
delete from public.eventos;
alter table public.eventos enable trigger eventos_sem_alteracao;
delete from public.contatos_cliente; delete from public.maquinas; delete from public.clientes;"
