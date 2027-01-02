import "server-only";
import { cache } from "react";
import { clienteAdmin } from "@/lib/supabase/admin";
import { demolidorGrande, diaDe, esperaRemontar, filaDaSituacao, limite, minutoManaus, MOTIVO_COM_PECA, paraIso, porteDaMaquina, completa, tempoDe, type Quadro, type Tipo } from "@/lib/oficina";
import { dataOriginal, limiteOrcamento, type Feito, type MudancaData, type Prometido } from "@/lib/oficina-setor";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { CONTATO_TESTE, PESSOA_TESTE } from "@/lib/os-teste";

// O que a oficina já fez e o que tinha prometido (Visão do setor, 25/12/2026). Junta o que foi marcado aqui
// (oficina_trabalhos) com a troca de situação vista no Bling (os_bling_situacoes). Só leitura.

type Linha = Record<string, unknown>;
type Resposta = PromiseLike<{ data: unknown; error: { message: string } | null }>;
const PAGINA = 1000;

/** Lê tudo, de mil em mil (o banco devolve no máximo mil linhas por vez). */
async function tudo(ler: (de: number, ate: number) => Resposta): Promise<Linha[]> {
  const l: Linha[] = [];
  for (let i = 0; i < 40; i++) {
    const { data, error } = await ler(i * PAGINA, (i + 1) * PAGINA - 1);
    if (error) throw new Error(error.message);
    const parte = (data ?? []) as Linha[];
    l.push(...parte);
    if (parte.length < PAGINA) break;
  }
  return l;
}
async function porIds(ids: number[], ler: (lote: number[], de: number, ate: number) => Resposta): Promise<Linha[]> {
  const lotes: number[][] = [], r: Linha[] = [];
  for (let i = 0; i < ids.length; i += 150) lotes.push(ids.slice(i, i + 150));
  for (let i = 0; i < lotes.length; i += 6) r.push(...(await Promise.all(lotes.slice(i, i + 6).map((l) => tudo((de, ate) => ler(l, de, ate))))).flat());
  return r;
}

const semAcento = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** A troca de situação no Bling mostra um trabalho terminado? */
function feitoNoBling(antes: unknown, depois: unknown): Tipo | null {
  const d = semAcento(depois);
  if (/^remontado/.test(d)) return "r";
  if (/servico concluid/.test(d)) return "m";
  if (filaDaSituacao(String(antes ?? "")) === "orcar" && /^orcad|liberad[ao] (para|p\/) negocia|aguardando (consultor|aprovac)|^aprovad|^nao aprovad/.test(d)) return "o";
  return null;
}

export type Historico = { feitos: Feito[]; prometidos: Prometido[]; /** Dia em que o registro de cada processo começou. */ desde: Record<Tipo, number | null>; erro: boolean };
/** Antes do período ainda interessa quem ficou pronto adiantado. */
const FOLGA_DIAS = 45;

export const carregarHistorico = cache(async (deDia: number): Promise<Historico> => {
  const { q } = await quadroDaOficina();
  try { return await ler(q, deDia); } catch (e) {
    console.error("oficina historico", e instanceof Error ? e.message : e);
    return { feitos: [], prometidos: [], desde: { l: null, o: null, m: null, r: null }, erro: true };
  }
});

async function ler(q: Quadro, deDia: number): Promise<Historico> {
  const admin = clienteAdmin(), { x } = q, desdeIso = paraIso((deDia - FOLGA_DIAS) * 1440);
  const [trocas, trabalhos, ini1, ini2, testes] = await Promise.all([
    tudo((a, b) => admin.from("os_bling_situacoes").select("bling_id, situacao_anterior_nome, situacao_nome, visto_em").eq("origem", "mudanca").gte("visto_em", desdeIso)
      .or("situacao_nome.ilike.%conclu%,situacao_nome.ilike.remontado%,situacao_anterior_nome.ilike.%em aberto%").order("id").range(a, b)),
    tudo((a, b) => admin.from("oficina_trabalhos").select("id, bling_id, tipo, pessoa, fim").eq("resultado", "terminou").neq("pessoa", PESSOA_TESTE).gte("fim", desdeIso).order("id").range(a, b)),
    admin.from("os_bling_situacoes").select("visto_em").order("visto_em").limit(1).maybeSingle(),
    admin.from("oficina_trabalhos").select("fim").eq("tipo", "l").eq("resultado", "terminou").order("fim").limit(1).maybeSingle(),
    admin.from("os_bling").select("bling_id").eq("contato_bling_id", CONTATO_TESTE).order("bling_id", { ascending: false }).limit(1000),
  ]);
  // OS de teste não conta nos indicadores da oficina.
  const deTeste = new Set((testes.data ?? []).map((o) => Number(o.bling_id)));
  // Uma vez por OS e processo: vale o primeiro registro.
  const cru = new Map<string, { t: Tipo; id: number; fim: number; quem: string | null }>();
  const por = (t: Tipo, id: number, em: string, quem: string | null) => {
    const k = `${t}${id}`, fim = minutoManaus(em), ja = cru.get(k);
    if (!ja) cru.set(k, { t, id, fim, quem }); else cru.set(k, { ...ja, fim: Math.min(ja.fim, fim), quem: ja.quem ?? quem });
  };
  for (const y of trabalhos) por(y.tipo as Tipo, Number(y.bling_id), String(y.fim), String(y.pessoa));
  for (const y of trocas) { const t = feitoNoBling(y.situacao_anterior_nome, y.situacao_nome); if (t && !deTeste.has(Number(y.bling_id))) por(t, Number(y.bling_id), String(y.visto_em), null); }

  const abertas = new Map(x.os.map((o) => [o.id, o]));
  const ids = [...new Set([...[...cru.values()].map((f) => f.id), ...abertas.keys()])], fechadas = ids.filter((i) => !abertas.has(i));
  const [dados, nossas, fases, datas] = await Promise.all([
    porIds(fechadas, (l, a, b) => admin.from("os_bling").select("bling_id, numero, equipamento, data, data_prevista").in("bling_id", l).order("bling_id").range(a, b)),
    porIds(ids, (l, a, b) => admin.from("oficina_os").select("bling_id, na_oficina_em").not("na_oficina_em", "is", null).in("bling_id", l).order("bling_id").range(a, b)),
    porIds(ids, (l, a, b) => admin.from("os_bling_situacoes").select("bling_id, situacao_nome, visto_em, origem").in("bling_id", l).order("id").range(a, b)),
    porIds(ids, (l, a, b) => admin.from("os_bling_mudancas").select("bling_id, antes, depois, visto_em").eq("campo", "data_prevista").in("bling_id", l).order("id").range(a, b)),
  ]);
  const mDados = new Map(dados.map((d) => [Number(d.bling_id), d])), mNossas = new Map(nossas.map((d) => [Number(d.bling_id), minutoManaus(String(d.na_oficina_em))]));
  const mDatas = new Map<number, MudancaData[]>(), aprovou = new Map<number, number>(), recusou = new Map<number, number>(), entrou = new Map<number, number>();
  const texto = (v: unknown) => (v == null ? null : String(v));
  for (const d of datas) mDatas.set(Number(d.bling_id), [...(mDatas.get(Number(d.bling_id)) ?? []), { antes: texto(d.antes), depois: texto(d.depois), em: minutoManaus(String(d.visto_em)) }]);
  for (const f of fases) {
    const id = Number(f.bling_id), fila = filaDaSituacao(String(f.situacao_nome ?? "")), em = f.origem === "inicio_registro" ? 0 : minutoManaus(String(f.visto_em));
    if ((fila === "aprovada" || fila === "oficina") && !aprovou.has(id)) aprovou.set(id, em);
    if (fila === "remontar" && !recusou.has(id)) recusou.set(id, em);
    if (fila === "oficina" && !entrou.has(id)) entrou.set(id, em);
  }
  const maquina = (id: number) => {
    const o = abertas.get(id), d = mDados.get(id);
    if (o) return { n: o.n, maq: o.maq, porte: o.porte, demolidor: o.demolidor, entrada: o.entrada, saida: o.saida };
    const maq = String(d?.equipamento ?? "").split(/\r?\n/)[0].trim() || "Máquina sem nome", prev = texto(d?.data_prevista);
    return { n: String(d?.numero ?? ""), maq, porte: porteDaMaquina(maq), demolidor: demolidorGrande(maq), entrada: texto(d?.data), saida: prev && !prev.startsWith("0000") ? prev : null };
  };
  const feitos: Feito[] = [...cru.values()].map((f) => { const m = maquina(f.id); return { t: f.t, id: f.id, n: m.n, maq: m.maq, fim: f.fim, quem: f.quem, min: tempoDe(f.t, m, x.regras) }; });

  const prometidos: Prometido[] = [];
  const promete = (t: Tipo, id: number, fim: number | null) => {
    const m = maquina(id), o = abertas.get(id);
    if (t === "o") { const lim = limiteOrcamento(m.entrada, x.cal); if (lim != null) prometidos.push({ t, id, lim, fim, saida: null, porPeca: false }); return; }
    const saida = dataOriginal(m.saida, mDatas.get(id) ?? [], (t === "r" ? recusou : aprovou).get(id) || null), pronta = limite({ saida }, x.cal);
    if (pronta == null) return;
    // A lavagem precisa acabar a tempo de ainda montar.
    const montar = tempoDe("m", m, x.regras), lim = t === "l" ? pronta - montar : pronta;
    const chegou = mNossas.get(id) ?? entrou.get(id);
    const porPeca = t !== "m" ? false : o && fim == null
      ? o.st === "parada" ? MOTIVO_COM_PECA.has(o.parou?.motivo ?? "") : o.st === "separar" ? !(completa(o) || o.semPecaOk) : o.pecas.some((p) => p.sit !== "ok" && p.sit !== "")
      : chegou != null && chegou > pronta - montar;
    prometidos.push({ t, id, lim, fim, saida, porPeca });
  };
  const vistos = new Set<string>();
  for (const o of x.os) {
    const t: Tipo[] = o.st === "orcar" ? ["o"] : o.st === "separar" ? (o.limpa ? ["m"] : ["l", "m"]) : o.st === "oficina" || o.st === "parada" ? ["m"] : o.st === "remontar" && !esperaRemontar(o, x.agora) ? ["r"] : [];
    // Ainda aberta nesta fase: só o orçamento terminado aqui e não trocado no Bling já conta como feito.
    for (const y of t) { vistos.add(`${y}${o.id}`); promete(y, o.id, y === "o" ? cru.get(`o${o.id}`)?.fim ?? null : null); }
  }
  for (const [k, f] of cru) if (!vistos.has(k)) promete(f.t, f.id, f.fim);

  const bling = ini1.data ? diaDe(minutoManaus(String(ini1.data.visto_em))) : null, lavagem = ini2.data ? diaDe(minutoManaus(String(ini2.data.fim))) : diaDe(x.agora);
  return { feitos, prometidos, desde: { l: lavagem, o: bling, m: bling, r: bling }, erro: false };
}
