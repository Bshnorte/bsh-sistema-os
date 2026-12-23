-- Aviso de falha de envio na Chavinha (gestor, 23/12/2026: "chavinha não indicou nada", OS 95092).
--
-- Causa: a tabela usuarios nunca deu acesso ao servidor (service_role). Sem ler a lista, o sistema
-- não achava Marcus nem Neto e o aviso não era criado. Pelo mesmo motivo também não chegavam os
-- avisos da revisão da IA, nem funcionavam mudar perfil e desativar/reativar na tela Usuários.
--
-- * usuarios: o servidor passa a LER e ALTERAR (nunca apagar). Quem está logado continua só lendo,
--   com o mesmo RLS; visitante continua sem nada.
-- * chavinha_aviso_sistema: aviso com remetente do sistema e a tela de origem. É a mesma função da
--   migração 20261217220000 (que ainda não foi rodada no bsh-os-dev); aqui só ela, sem a rotina
--   dos avisos do Mapa vivo, que continua desligada.
--
-- Pode rodar de novo sem problema. Desfazer:
--   revoke select, update on public.usuarios from service_role;
--   drop function if exists public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text);

grant select, update on public.usuarios to service_role;

create or replace function public.chavinha_aviso_sistema(p_robo uuid, p_para uuid, p_texto text, p_nivel text, p_os text, p_tela text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_nivel not in ('normal', 'urgente', 'critico') then raise exception 'Nível inválido.'; end if;
  insert into public.chavinha_mensagens (autor_id, para_usuario_id, nivel, texto, os_numero, tela)
  values (p_robo, p_para, p_nivel, left(btrim(p_texto), 1000),
          nullif(regexp_replace(coalesce(p_os, ''), '[^0-9]', '', 'g'), ''), left(nullif(btrim(coalesce(p_tela, '')), ''), 200))
  returning id into v_id;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_id, p_robo) on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text) to service_role;
