-- Retirada parada há mais de 2 horas: aviso interno pela Chavinha (especificação do gestor, fase 3, 02/01/2027).
--
-- urgencia_em: quando a Chavinha avisou; garante um aviso só por retirada, mesmo conferindo a cada 5 minutos.
-- urgencia_avisos: as mensagens enviadas, para o sistema encerrá-las quando a retirada acabar.
-- Só duas colunas novas. Nenhum dado muda. Pode rodar de novo. Sem este SQL o Painel funciona, sem o aviso das 2 horas.
--
-- Desfazer: alter table public.retiradas drop column if exists urgencia_em, drop column if exists urgencia_avisos;

begin;
alter table public.retiradas add column if not exists urgencia_em timestamptz, add column if not exists urgencia_avisos uuid[];
comment on column public.retiradas.urgencia_em is 'Quando a Chavinha avisou que a retirada passou de 2 horas de loja aberta sem encerrar.';
comment on column public.retiradas.urgencia_avisos is 'Mensagens da Chavinha ainda abertas sobre esta retirada; vazio depois que o sistema as encerra.';
commit;
notify pgrst, 'reload schema';
