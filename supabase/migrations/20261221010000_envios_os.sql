-- Diário de envios da entrada da OS (pedaço 1 do BSH Flow sem o Make, aprovado por Marcus em
-- 21/12/2026 a partir do modelo "Confirmar e gravar com luzes").
--
-- envios_os: uma linha por OS (boas-vindas da entrada), com as 4 luzes: Bling, Etiqueta,
-- Mensagem e Entrega (cinza = não se aplica / ainda não, amarela = em andamento, verde = ok,
-- vermelha = falhou). Até a virada, só OS do cliente TESTE BSH entram aqui; as reais seguem
-- pelo botão do Make. Todos os usuários ativos leem; só o servidor grava.
--
-- Desfazer:
--   drop table if exists public.envios_os;

create table public.envios_os (
  id                 uuid primary key default gen_random_uuid(),
  ordem_id           uuid references public.ordens_servico (id),
  bling_id           bigint not null,
  numero             text not null,
  cliente            text,
  tipo               text not null default 'boas_vindas' check (tipo in ('boas_vindas')),
  formato            text check (formato in ('normal', 'garantia')),
  kommo_contato_id   bigint,
  lead_id            bigint,
  luz_bling          text not null default 'verde' check (luz_bling in ('cinza', 'amarela', 'verde', 'vermelha')),
  detalhe_bling      text check (char_length(detalhe_bling) <= 500),
  luz_etiqueta       text not null default 'cinza' check (luz_etiqueta in ('cinza', 'amarela', 'verde', 'vermelha')),
  detalhe_etiqueta   text check (char_length(detalhe_etiqueta) <= 500),
  etiqueta_id        uuid,
  luz_mensagem       text not null default 'cinza' check (luz_mensagem in ('cinza', 'amarela', 'verde', 'vermelha')),
  detalhe_mensagem   text check (char_length(detalhe_mensagem) <= 500),
  luz_entrega        text not null default 'cinza' check (luz_entrega in ('cinza', 'amarela', 'verde', 'vermelha')),
  detalhe_entrega    text check (char_length(detalhe_entrega) <= 500),
  enviado_em         timestamptz,
  envios             integer not null default 0,
  avisado_a_mao_por  text,
  avisado_a_mao_em   timestamptz,
  criado_por         uuid references public.usuarios (id),
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  unique (bling_id, tipo)
);
comment on table public.envios_os is 'Diário de envios da entrada da OS (boas-vindas e etiqueta pelo BSH Flow), com as 4 luzes.';
create index envios_os_criado_idx on public.envios_os (criado_em desc);

alter table public.envios_os enable row level security;
revoke all on public.envios_os from anon, authenticated, public, service_role;
grant select on public.envios_os to authenticated;
grant select, insert, update on public.envios_os to service_role;
create policy "usuarios ativos leem os envios" on public.envios_os for select to authenticated
  using ((select public.eh_usuario_ativo()));
