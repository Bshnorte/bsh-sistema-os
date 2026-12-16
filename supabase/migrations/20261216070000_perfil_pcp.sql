-- Perfil PCP (programador da produção) e setor PCP na Chavinha (gestor, 16/12/2026).
--
-- * Novo perfil "pcp" em usuarios. Nesta primeira etapa a pessoa PCP só usa a
--   Chavinha e "Minha conta": as outras telas do sistema não abrem para ela, e as
--   funções de preço da Biblioteca já recusam quem não é gestor/vendedor.
-- * Setor "PCP" na Chavinha. Pessoa nova entra no setor do perfil (Gestor, PCP ou
--   Vendas); ao mudar o perfil, troca do setor padrão antigo para o novo.
--
-- Desfazer (o valor 'pcp' do tipo não sai; basta não usar):
--   drop trigger if exists usuario_muda_setor on public.usuarios;
--   (chavinha_setor_do_perfil volta com a migração 20261216060000)
--   drop function if exists public.chavinha_setor_padrao(text);
--   update public.setores set ativo = false where nome = 'PCP';

alter type public.perfil_usuario add value if not exists 'pcp';

insert into public.setores (nome, ordem)
select 'PCP', 35 where not exists (select 1 from public.setores where lower(btrim(nome)) = 'pcp');

create or replace function public.chavinha_setor_padrao(p_perfil text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_perfil when 'gestor' then 'Gestor' when 'pcp' then 'PCP' else 'Vendas' end;
$$;

create or replace function public.chavinha_setor_do_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Mudou o perfil: sai do setor padrão antigo e entra no novo.
    delete from public.setor_membros m
      using public.setores s
      where s.id = m.setor_id and m.usuario_id = new.id
        and s.nome = public.chavinha_setor_padrao(old.perfil::text);
    insert into public.setor_membros (setor_id, usuario_id)
      select s.id, new.id from public.setores s
      where s.ativo and s.nome = public.chavinha_setor_padrao(new.perfil::text)
      on conflict do nothing;
  elsif new.ativo and not exists (select 1 from public.setor_membros m where m.usuario_id = new.id) then
    insert into public.setor_membros (setor_id, usuario_id)
      select s.id, new.id from public.setores s
      where s.ativo and s.nome = public.chavinha_setor_padrao(new.perfil::text)
      on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.chavinha_setor_do_perfil() from public, anon, authenticated;

drop trigger if exists usuario_muda_setor on public.usuarios;
create trigger usuario_muda_setor
  after update of perfil on public.usuarios
  for each row when (old.perfil is distinct from new.perfil)
  execute function public.chavinha_setor_do_perfil();
