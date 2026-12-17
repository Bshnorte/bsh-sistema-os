-- Trava do REPROVADO (Marcus, 17/12/2026): REPROVADO (erro técnico) não vai ao cliente.
-- Para liberar, o consultor justifica CADA ponto bloqueado e a IA avalia cada justificativa.
-- Todas aceitas: o consultor libera e o gestor é avisado. Alguma não procede: só o gestor libera.
-- Guarda a justificativa (pontos, respostas, avaliação da IA, quem e quando) na própria revisão.
--
-- Rodar no SQL Editor do Supabase (bsh-os-dev) ANTES do merge. Sem este SQL, o sistema
-- não libera REPROVADO (a trava fica fechada) e avisa que falta o SQL.
--
-- Desfazer:
--   alter table public.revisoes_ia drop column if exists justificativa;

alter table public.revisoes_ia add column if not exists justificativa jsonb;
comment on column public.revisoes_ia.justificativa is
  'Trava do REPROVADO: justificativa ponto a ponto do consultor e avaliação da IA (aceita/recusada/sem_ia). Só o servidor lê e grava.';
