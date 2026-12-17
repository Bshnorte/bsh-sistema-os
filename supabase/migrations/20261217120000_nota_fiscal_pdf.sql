-- Nota fiscal em PDF (Marcus, 17/12/2026: "vamos aceitar PDF").
-- A nota baixada do site/e-mail vem em PDF. O armazenamento das fotos passa a
-- aceitar PDF, mas só no tipo "Nota fiscal" (a função abaixo confere).
-- Continua sem apagar nem trocar: nota nova entra junto com a antiga.
--
-- Desfazer:
--   update storage.buckets set allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'fotos-os';
--   (e recriar registrar_foto como em 20261207000000_atendimento_taxa_fotos.sql)

update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
 where id = 'fotos-os';

create or replace function public.registrar_foto(p_ordem uuid, p_caminho text, p_origem text, p_categoria text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_id uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if p_caminho is null or p_caminho not like 'os/' || p_ordem::text || '/%' then
    raise exception 'Caminho da foto inválido';
  end if;
  -- PDF só na nota fiscal.
  if lower(p_caminho) like '%.pdf' and p_categoria is distinct from 'nota_fiscal' then
    raise exception 'PDF só é aceito como nota fiscal';
  end if;
  if not exists (
    select 1 from storage.objects s
    where s.bucket_id = 'fotos-os' and s.name = p_caminho and s.owner_id = (select auth.uid())::text
  ) then
    raise exception 'Foto não encontrada no armazenamento';
  end if;

  insert into public.fotos (ordem_id, caminho, origem, categoria, da_entrada, criado_por)
  values (p_ordem, p_caminho, p_origem, p_categoria, o.situacao = 'rascunho', (select auth.uid()))
  returning id into v_id;

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values (case when o.situacao = 'rascunho' then 'foto_anexada' else 'foto_adicionada_depois' end,
          o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('categoria', p_categoria, 'origem', p_origem));
  return v_id;
end;
$$;
revoke execute on function public.registrar_foto(uuid, text, text, text) from public, anon;
grant execute on function public.registrar_foto(uuid, text, text, text) to authenticated;
