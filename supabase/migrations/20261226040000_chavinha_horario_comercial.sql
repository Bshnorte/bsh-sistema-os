-- Chavinha: prazos só no horário comercial (gestor, 26/12/2026: "de segunda a sexta das 8 às 17,
-- sábado das 8 às 12", "fora feriado"). Hora de Manaus.
--
-- * chavinha_prazo_gestor: os minutos até aparecer ao gestor passam a contar só com a loja aberta. As
--   comparações da caixa ("criado_em < agora - prazo") continuam iguais: muda só o tamanho do prazo.
-- * chavinha_parametros: devolve também "aberto" (loja aberta agora?), para a tela calar os lembretes.
-- * feriado_marcar: o gestor põe ou tira um feriado de parametros_loja.feriados, a MESMA lista do
--   Painel, da agenda de orçamento e da oficina.
--
-- Nenhuma tabela muda e nada é apagado. Pode rodar de novo sem problema.
-- Desfazer: rodar de novo chavinha_parametros, chavinha_prazo_gestor e chavinha_ajustar da migração
--   20261216020000 (com "create or replace") e
--   drop function if exists public.feriado_marcar(date, boolean), public.chavinha_limite(int, timestamptz), public.loja_expediente(date);

begin;

-- Abre e fecha neste dia; sem linha = loja fechada (domingo ou feriado). O mesmo horário está em
-- src/lib/horario-comercial.ts: mudar nos dois.
create or replace function public.loja_expediente(p_dia date)
returns table (abre timestamp, fecha timestamp)
language sql
stable
security definer
set search_path = ''
as $$
  select p_dia + time '08:00', p_dia + case when extract(dow from p_dia) = 6 then time '12:00' else time '17:00' end
  where extract(dow from p_dia) <> 0
    and not coalesce((select valor ? to_char(p_dia, 'YYYY-MM-DD') from public.parametros_loja where chave = 'feriados'), false);
$$;

-- O momento que ficou p_minutos de loja aberta antes de p_agora. O que é anterior a ele passou do prazo.
create or replace function public.chavinha_limite(p_minutos int, p_agora timestamptz)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_agora timestamp := p_agora at time zone 'America/Manaus';
  v_falta interval := make_interval(mins => p_minutos);
  v_tem interval;
  v_fim timestamp;
  e record;
begin
  for i in 0..60 loop
    select * into e from public.loja_expediente(v_agora::date - i);
    continue when not found;
    v_fim := least(e.fecha, v_agora);
    v_tem := v_fim - e.abre;
    continue when v_tem <= interval '0';
    if v_tem >= v_falta then return (v_fim - v_falta) at time zone 'America/Manaus'; end if;
    v_falta := v_falta - v_tem;
  end loop;
  return p_agora - interval '60 days';
end;
$$;

create or replace function public.chavinha_parametros()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'critico_minutos', greatest(1, least(240, coalesce((v ->> 'critico_minutos')::int, 5))),
    'lembrete_minutos', greatest(1, least(240, coalesce((v ->> 'lembrete_minutos')::int, 10))),
    'pendente_gestor_minutos', greatest(5, least(1440, coalesce((v ->> 'pendente_gestor_minutos')::int, 60))),
    'aberto', exists (select 1 from public.loja_expediente((now() at time zone 'America/Manaus')::date) e
                      where (now() at time zone 'America/Manaus') >= e.abre and (now() at time zone 'America/Manaus') < e.fecha))
  from (select coalesce((select valor from public.parametros_loja where chave = 'chavinha'), '{}'::jsonb) as v) x;
$$;

create or replace function public.chavinha_prazo_gestor(p_nivel text)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select now() - public.chavinha_limite(case when p_nivel = 'critico'
    then (p ->> 'critico_minutos')::int
    else (p ->> 'pendente_gestor_minutos')::int end, now())
  from (select public.chavinha_parametros() as p) x;
$$;

-- Igual à de 16/12, sem guardar "aberto", que é calculado na hora.
create or replace function public.chavinha_ajustar(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_novo jsonb := public.chavinha_parametros() - 'aberto';
  v int;
begin
  if not public.eh_gestor() then raise exception 'Só o gestor muda este ajuste.'; end if;
  if p ? 'critico_minutos' then
    v := (p ->> 'critico_minutos')::int;
    if v is null or v < 1 or v > 240 then raise exception 'Crítico ao gestor: de 1 a 240 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('critico_minutos', v);
  end if;
  if p ? 'lembrete_minutos' then
    v := (p ->> 'lembrete_minutos')::int;
    if v is null or v < 1 or v > 240 then raise exception 'Lembrete: de 1 a 240 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('lembrete_minutos', v);
  end if;
  if p ? 'pendente_gestor_minutos' then
    v := (p ->> 'pendente_gestor_minutos')::int;
    if v is null or v < 5 or v > 1440 then raise exception 'Pendência ao gestor: de 5 a 1440 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('pendente_gestor_minutos', v);
  end if;
  update public.parametros_loja set valor = v_novo, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'chavinha';
  return v_novo;
end;
$$;

-- Põe (true) ou tira (false) um dia da lista de feriados. Devolve a lista em ordem.
create or replace function public.feriado_marcar(p_dia date, p_fechado boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dia text := to_char(p_dia, 'YYYY-MM-DD');
  v jsonb;
begin
  if not public.eh_gestor() then raise exception 'Só o gestor muda os feriados.'; end if;
  if p_dia is null or p_fechado is null then raise exception 'Escolha o dia.'; end if;
  if p_dia not between date '2025-01-01' and date '2050-12-31' then raise exception 'Data fora do esperado.'; end if;
  insert into public.parametros_loja (chave, valor, descricao)
    values ('feriados', '[]'::jsonb, 'Dias em que a loja não abre.') on conflict (chave) do nothing;
  select valor into v from public.parametros_loja where chave = 'feriados' for update;
  if jsonb_typeof(v) <> 'array' then raise exception 'A lista de feriados está com formato errado.'; end if;
  v := v - v_dia;
  if p_fechado then v := v || to_jsonb(v_dia); end if;
  select coalesce(jsonb_agg(d order by d), '[]'::jsonb) into v from jsonb_array_elements_text(v) d;
  update public.parametros_loja set valor = v, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'feriados';
  return v;
end;
$$;

revoke execute on function
  public.loja_expediente(date), public.chavinha_limite(int, timestamptz), public.feriado_marcar(date, boolean)
from public, anon, authenticated;
grant execute on function public.feriado_marcar(date, boolean) to authenticated;

commit;

-- A API do Supabase relê as funções na hora.
notify pgrst, 'reload schema';
