-- Mensagens (WhatsApp) da OS para uma pessoa de contato do cliente (Marcus, 16/12/2026).
-- Caso: ENGEPRO (OS 95040) com o contato PEDRO marcado "recebe mensagens"; a boas-vindas
-- foi para o celular do cadastro, porque nada da pessoa de contato ia para o Bling.
-- Agora a OS guarda quem recebe as mensagens; ao gravar no Bling o sistema escreve
-- "WHATSAPP: <celular> (<nome>)" nas observações internas, e o Make passa a usar esse número.
--
-- Desfazer:
--   alter table public.ordens_servico drop column if exists mensagens_contato_id;

alter table public.ordens_servico
  add column if not exists mensagens_contato_id uuid references public.contatos_cliente (id);

comment on column public.ordens_servico.mensagens_contato_id is
  'Pessoa de contato do cliente que recebe as mensagens (WhatsApp) desta OS; vazio = celular do cadastro do cliente.';

grant update (mensagens_contato_id) on public.ordens_servico to authenticated;
