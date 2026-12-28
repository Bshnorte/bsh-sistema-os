-- Central de Fechamento: mandar mensagem também pela ficha do cliente, sem OS nem venda aberta (gestor, 28/12/2026:
-- "quando puxo meu contato, não aparece a tela").
--
-- A mensagem passa a poder ser ligada direto ao cliente. Só acrescenta uma coluna e troca a conferência
-- "OS ou venda" por "OS, venda ou cliente, exatamente um". Pode rodar de novo.
-- Precisa do 20261231020000. Sem este SQL a ficha mostra a conversa, mas não deixa mandar por ela.
--
-- Desfazer: alter table public.fechamento_mensagens drop column if exists cliente_id;

begin;

alter table public.fechamento_mensagens add column if not exists cliente_id uuid references public.clientes (id);

do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.fechamento_mensagens'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%venda_id%' loop
    execute format('alter table public.fechamento_mensagens drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.fechamento_mensagens add constraint fechamento_mensagens_de_quem check (num_nonnulls(bling_id, venda_id, cliente_id) = 1);

commit;
notify pgrst, 'reload schema';
