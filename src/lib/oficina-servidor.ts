import "server-only";
import { comVez } from "@/lib/vez-da-os";
import { cache } from "react";
import { clienteAdmin } from "@/lib/supabase/admin";
import { nomesDosClientes } from "@/lib/nomes-clientes";
import { geloVale, podeCongelar } from "@/lib/congelamento";
import { eventoDaSituacao, receberChegadas, type Chegada } from "@/lib/chegadas";
import { primeiraLinha, lerMarca } from "@/lib/padronizacao";
import { chaveDaPeca, montarPecas } from "@/lib/pecas-da-os";
import { relerUmaOs, SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { situacoesOs } from "@/lib/bling-gravacao";
import { blingEscrever } from "@/lib/bling";
import { baixaNativa } from "@/lib/baixa-nativa";
import { baixaRecusada, lancaEstoque } from "@/lib/estoque-os";
import { darSaida, desencontros, devolverSaida } from "@/lib/estoque-os-servidor";
import { decisaoDaOs, lerPagamento, taxaNoBling } from "@/lib/painel";
import { naLojaHoje, prioridadeDoOrcamento, type HistoricoOrc } from "@/lib/prioridade-orcamento";
import { roboId } from "@/lib/chavinha-aviso";
import {
  AGUARDANDO, ATIVA_NA_OFICINA, chaveAviso, CONSERTAR, dataVelha, deveAguardar, diaDe, diaDoIso, diaIso, fase, filaDaSituacao, demolidorGrande, IMPEDIDA, lerRegras, mesmaSituacao, alertasDoBling, mudaNoBling, porteDaMaquina, minutoManaus, montarQuadro, REGRAS_INICIAIS, sacolaLivre, semDataPrevista,
  type Calendario, type EmCurso, type Entrada, type Os, type Pessoa, type Quadro, type RegrasOficina, type Tipo, type Travas,
} from "@/lib/oficina";

// Leitura e gravação da Oficina e do PCP. As tabelas não têm política: só o servidor mexe, e cada
// ação confere antes se quem está logado é gestor ou PCP. A situação e a data de saída são as do Bling.

export type Admin = ReturnType<typeof clienteAdmin>;
type Linha = Record<string, unknown>;

export type Oficina = {
  /** O SQL desta entrega ainda não foi rodado. */
  semSql: boolean;
  erro: string | null;
  entrada: Entrada;
  ausencias: { pessoa: string; dia: string; motivo: string; horas: [number, number] | null }[];
  avisadas: number[];
  /** O SQL do congelamento (01/2027) ainda não foi rodado: a chave avisa em vez de gravar. */
  semGelo: boolean;
  /** O SQL da Programação nova (cadeado, falta de parte do dia, pedido) ainda não foi rodado. */
  semProgramacao: boolean;
  /** Venda nova ou data mudada que faria um cliente esperar: fora da conta até o gestor decidir. */
  chegadas: Map<number, Chegada>;
};

const tabelaFaltando = (e: { code?: string; message?: string } | null | undefined) =>
  Boolean(e) && (e!.code === "42P01" || e!.code === "PGRST205" || /schema cache|does not exist/i.test(e!.message ?? ""));

async function emLotes<T>(ids: number[], ler: (lote: number[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const partes: number[][] = [];
  for (let i = 0; i < ids.length; i += 150) partes.push(ids.slice(i, i + 150));
  const r = await Promise.all(partes.map((p) => ler(p)));
  return r.flatMap((x) => { if (x.error) throw new Error(x.error.message); return (x.data ?? []) as T[]; });
}

const vazia = (erro: string | null, semSql: boolean): Oficina => ({
  semSql, erro, ausencias: [], avisadas: [], semGelo: false, semProgramacao: false, chegadas: new Map(),
  entrada: { os: [], emCurso: [], equipe: [], cal: { feriados: new Set(), ausencias: new Map() }, regras: REGRAS_INICIAIS, agora: minutoManaus(new Date()), travas: {} },
});

export { chaveDaPeca };

/** O que o cliente de cada orçamento já decidiu, das OS dele no Bling. Sem conseguir ler, a ordem segue sem o histórico. */
async function historicoDoOrcamento(admin: Admin, l: { bling_id: unknown; contato_bling_id: unknown }[]): Promise<Map<number, HistoricoOrc>> {
  const r = new Map<number, HistoricoOrc>(), contatos = [...new Set(l.map((o) => Number(o.contato_bling_id)).filter((c) => c > 0))];
  if (!contatos.length) return r;
  const linhas = await emLotes<Linha>(contatos, (c) => admin.from("os_bling").select("contato_bling_id, situacao_nome, observacoes_internas").in("contato_bling_id", c).order("data", { ascending: false }).limit(1000)).catch((e) => { console.error("histórico do orçamento", e instanceof Error ? e.message : e); return []; });
  const por = new Map<number, HistoricoOrc>();
  for (const x of linhas) {
    const d = decisaoDaOs(x.situacao_nome as string);
    if (!d) continue;
    const k = Number(x.contato_bling_id), h = por.get(k) ?? { aprovadas: 0, recusadas: 0, antecipadas: 0 };
    if (d === "recusada") h.recusadas++; else { h.aprovadas++; if (lerPagamento(x.observacoes_internas as string | null).pago > 0) h.antecipadas++; }
    por.set(k, h);
  }
  for (const o of l) { const h = por.get(Number(o.contato_bling_id)); if (h) r.set(Number(o.bling_id), h); }
  return r;
}

export const carregarOficina = cache(async (): Promise<Oficina> => {
  const admin = clienteAdmin();
  try {
    const hojeMin = minutoManaus(new Date());
    const desde = new Date((Math.floor(hojeMin / 1440) - 7) * 86400000).toISOString().slice(0, 10);
    const [eq, osR, params, travasR, faltas, abertos, { data: presas }, gelos] = await Promise.all([
      admin.from("oficina_equipe").select("id, nome, papel, coordenador").eq("ativo", true).order("ordem"),
      admin.from("os_bling").select("bling_id, numero, data, data_prevista, situacao_nome, equipamento, cliente_id, contato_bling_id, observacoes_internas")
        .not("situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`)
        .or("situacao_nome.ilike.%aberto%,situacao_nome.ilike.aprovad%,situacao_nome.ilike.%picking%,situacao_nome.ilike.aguardando%,situacao_nome.ilike.%consertar%,situacao_nome.ilike.%andamento%,situacao_nome.ilike.%montar%,situacao_nome.ilike.impedid%")
        .order("bling_id", { ascending: false }).limit(1000),
      admin.from("parametros_loja").select("chave, valor").in("chave", ["oficina", "feriados"]),
      admin.from("oficina_travas").select("chave, pessoa, inicio, ate").limit(1000),
      admin.from("oficina_ausencias").select("*").gte("dia", desde).order("dia"),
      admin.from("oficina_trabalhos").select("bling_id, tipo, pessoa, inicio").is("fim", null),
      admin.from("oficina_os").select("bling_id").not("sacola", "is", null),
      admin.from("oficina_congelamentos").select("bling_id, ate, motivo, em, usuarios!oficina_congelamentos_por_fkey(nome)").is("liberada_em", null).limit(1000),
    ]);
    if (eq.error) return vazia(tabelaFaltando(eq.error) ? null : "Não consegui ler a oficina agora. Tente atualizar.", tabelaFaltando(eq.error));
    if (osR.error) throw new Error(osR.error.message);
    // Sem ler os congelamentos, uma congelada voltaria para a fila calada: melhor não mostrar nada.
    if (gelos.error && !tabelaFaltando(gelos.error)) throw new Error(gelos.error.message);
    const trabalhando = new Set((abertos.data ?? []).map((t) => Number(t.bling_id)));
    const gelo = new Map((gelos.data ?? []).filter((g) => geloVale(g.ate as string | null, hojeMin) && !trabalhando.has(Number(g.bling_id))).map((g) => [Number(g.bling_id), g]));
    const linhas = (osR.data ?? []).map((o) => ({ ...o, fila: filaDaSituacao(o.situacao_nome as string) })).filter((o) => o.fila);
    const ids = linhas.map((o) => Number(o.bling_id));
    const dataBoa = (v: unknown) => (v && !String(v).startsWith("0000") ? String(v) : null);
    const saidaDe = new Map(linhas.map((o) => [Number(o.bling_id), dataBoa(o.data_prevista)]));
    const [nosso, pecasR, estados, compras, padrao, hist, datas, obs, paradas, avisos, nomeDe] = await Promise.all([
      emLotes<Linha>(ids, (l) => admin.from("oficina_os").select("*").in("bling_id", l)),
      emLotes<Linha>(ids, (l) => admin.from("os_bling_itens").select("os_bling_id, ordem, codigo, nome, quantidade").eq("tipo", "peca").in("os_bling_id", l).order("ordem").limit(5000)),
      emLotes<Linha>(ids, (l) => admin.from("oficina_pecas").select("*").in("bling_id", l)),
      emLotes<Linha>(ids, (l) => admin.from("compras_itens").select("bling_id, chave, situacao, lote_id, prazo, decidido_em, codigo_usado, qtd, fornecedor, pedido_em").in("situacao", ["cotando", "marcus", "comprada"]).in("bling_id", l)),
      emLotes<Linha>(ids, (l) => admin.from("os_bling_padrao").select("os_bling_id, modelo, tensao, marca").in("os_bling_id", l)),
      emLotes<Linha>(ids, (l) => admin.from("os_bling_situacoes").select("bling_id, visto_em, origem, situacao_anterior_nome, situacao_nome").in("bling_id", l).order("visto_em", { ascending: false }).limit(3000)),
      emLotes<Linha>(ids, (l) => admin.from("os_bling_mudancas").select("bling_id, antes, visto_em").eq("campo", "data_prevista").gte("visto_em", new Date(Date.now() - 7 * 86400_000).toISOString()).in("bling_id", l).order("visto_em", { ascending: false }).limit(1000)),
      emLotes<Linha>(ids, (l) => admin.from("oficina_obs_pcp").select("bling_id").is("apagada_em", null).in("bling_id", l)),
      emLotes<Linha>(ids, (l) => admin.from("oficina_trabalhos").select("id, bling_id, pessoa, motivo, texto, peca_chave, fim").eq("resultado", "parou").is("resolvido_em", null).in("bling_id", l).order("fim", { ascending: false })),
      emLotes<Linha>(ids, (l) => admin.from("oficina_sugestoes").select("chave").in("chave", l.map((i) => chaveAviso(i, saidaDe.get(i))))),
      // Pelo servidor: a rotina também monta a programação, sem ninguém logado. Quem chama já conferiu o perfil.
      nomesDosClientes(admin, linhas),
    ]);
    const porId = (l: Linha[], k = "bling_id") => new Map(l.map((x) => [Number(x[k]), x]));
    const mNosso = porId(nosso), mPadrao = porId(padrao, "os_bling_id");
    const ultima = new Map<number, Linha>();
    for (const h of hist) if (!ultima.has(Number(h.bling_id))) ultima.set(Number(h.bling_id), h);
    const venda = new Map<number, string>(), data = new Map<number, Linha>();
    for (const h of hist) if (!venda.has(Number(h.bling_id)) && h.origem !== "inicio_registro" && eventoDaSituacao(h.situacao_anterior_nome as string, h.situacao_nome as string) === "venda") venda.set(Number(h.bling_id), String(h.visto_em));
    for (const d of datas) if (!data.has(Number(d.bling_id))) data.set(Number(d.bling_id), d);
    const qtdObs = new Map<number, number>();
    for (const o of obs) qtdObs.set(Number(o.bling_id), (qtdObs.get(Number(o.bling_id)) ?? 0) + 1);
    const mParada = new Map<number, Linha>();
    for (const p of paradas) if (!mParada.has(Number(p.bling_id))) mParada.set(Number(p.bling_id), p);
    const pecasDe = montarPecas(pecasR, estados, compras);
    const equipe = (eq.data ?? []) as Pessoa[];
    const nomePessoa = new Map(equipe.map((p) => [p.id, p.nome]));

    const os: Os[] = linhas.map((l) => {
      const id = Number(l.bling_id), h = ultima.get(id);
      let x = mNosso.get(id);
      // Voltou para Aprovada no Bling depois de terminada: é um conserto novo, começa do zero.
      if (x?.terminada_em && l.fila === "aprovada" && h && h.origem === "mudanca" && String(h.visto_em) > String(x.terminada_em)) x = { ...x, terminada_em: null, na_oficina_em: null, lavada_em: null };
      const par = mParada.get(id);
      const mandada = Boolean(x?.na_oficina_em);
      // A última novidade de prazo desta OS, e se a decisão registrada é depois dela.
      const vendaEm = venda.get(id), d = data.get(id), deData = d && (!vendaEm || String(d.visto_em) > vendaEm);
      const mudou: Os["mudou"] = deData ? { tipo: "data", em: String(d.visto_em), de: dataBoa(d.antes) } : vendaEm ? { tipo: "venda", em: vendaEm, de: null } : null;
      const decidido = Boolean(x?.prazo_decidido_em) && (!mudou || Date.parse(String(x!.prazo_decidido_em)) > Date.parse(mudou.em));
      // Nova data em conversa com o cliente: até o Bling mudar, a conta usa a proposta.
      const proposta = decidido && x?.prazo_proposto && saidaDe.get(id) ? diaIso(diaDe(minutoManaus(String(x.prazo_proposto)))) : null;
      // Mandada por aqui sem lavar: o Bling já diz Consertar equipamento, mas ela ainda espera o Gabriel.
      const limpa = Boolean(x?.lavada_em) || (l.fila === "oficina" && !mandada) || l.fila === "remontar";
      const st: Os["st"] = l.fila === "orcar" || l.fila === "impedida" ? l.fila : x?.terminada_em ? "pronta" : par && l.fila !== "remontar" ? "parada"
        : l.fila === "remontar" ? "remontar" : limpa && (l.fila === "oficina" || mandada) ? "oficina" : "separar";
      const pad = mPadrao.get(id), equip = primeiraLinha(l.equipamento as string);
      const o: Os = {
        id, n: String(l.numero), maq: equip || "Máquina sem nome", cli: nomeDe(l),
        // O que está escrito na OS vale mais: o nome padrão já veio "Bosch" num martelete Makita (28/12/2026).
        marca: lerMarca(equip) || (pad?.marca as string) || "", modelo: (pad?.modelo as string) || "", tensao: (pad?.tensao as string) || "", bling: String(l.situacao_nome ?? ""), st,
        entrada: (l.data as string) ?? null, saida: saidaDe.get(id) ?? null, minuto: x?.saida_minuto == null ? null : Number(x.saida_minuto),
        proposta: (x?.prazo_proposto as string) ?? null, limpa, prioridade: Boolean(x?.prioridade), sacola: x?.sacola == null ? null : Number(x.sacola),
        pecas: [...(pecasDe.get(id)?.values() ?? [])], esperaLavar: st === "separar" && mandada && !limpa, semPecaOk: Boolean(x?.liberada_sem_peca_em), porte: porteDaMaquina(`${equip} ${(pad?.modelo as string) || ""}`), demolidor: demolidorGrande(`${equip} ${(pad?.modelo as string) || ""}`),
        obs: qtdObs.get(id) ?? 0,
        parou: par ? { trabalho: Number(par.id), quem: nomePessoa.get(par.pessoa as string) ?? "", motivo: String(par.motivo ?? ""), texto: String(par.texto ?? ""), peca: (par.peca_chave as string) ?? null } : null,
        taxaOk: l.fila !== "remontar" || taxaNoBling(l.observacoes_internas as string | null),
        prazoDecidido: decidido, mudou, ...(proposta && mudou && proposta !== saidaDe.get(id) ? { dataFila: proposta } : {}), lavarAntes: Boolean(x?.lavar_antes), novaEm: l.fila === "aprovada" && h?.origem !== "inicio_registro" ? ((h?.visto_em as string) ?? null) : null,
        mudarNoBling: st === "pronta" ? (l.fila === "remontar" ? "Remontado sem conserto" : "Serviço concluído") : mandada && l.fila === "aprovada" ? CONSERTAR : null,
      };
      // Venceu há mais de 5 dias: fora da conta até haver nova data, combinada pelo consultor (gestor, 26/12).
      if (dataVelha(o, hojeMin)) { const nova = proposta && diaDoIso(proposta) >= diaDe(hojeMin) ? proposta : null; o.dataFila = nova; if (nova) o.novaData = nova; }
      if (!o.mudarNoBling && deveAguardar(o)) o.mudarNoBling = AGUARDANDO;
      // Congelada (gestor, 01/01/2027): sai de tudo o que olha a fase, e guarda a fase para onde volta.
      const g = gelo.get(id);
      if (g && podeCongelar(o.st)) { o.gelo = { st: o.st, ate: g.ate as string | null, motivo: String(g.motivo), por: ((g.usuarios as unknown as { nome?: string } | null)?.nome ?? "").trim().split(" ")[0], em: String(g.em) }; o.st = "congelada"; o.mudarNoBling = null; }
      return o;
    });
    // A OS saiu da fila: sacola vazia fica livre; com peça, espera o PCP desfazer (sacolas-servidor.ts).
    const soltas = (presas ?? []).map((p) => Number(p.bling_id)).filter((i) => !os.some((o) => o.id === i && ATIVA_NA_OFICINA.has(fase(o))));
    if (soltas.length) {
      const cheias = await admin.from("oficina_pecas").select("bling_id").eq("situacao", "ok").in("bling_id", soltas);
      const vazias = cheias.error ? [] : soltas.filter((i) => !cheias.data.some((c) => Number(c.bling_id) === i));
      if (vazias.length) await admin.from("oficina_os").update({ sacola: null }).in("bling_id", vazias);
    }

    const p = new Map((params.data ?? []).map((v) => [v.chave as string, v.valor as unknown]));
    const cal: Calendario = {
      feriados: new Set(Array.isArray(p.get("feriados")) ? (p.get("feriados") as unknown[]).map(String) : []),
      ausencias: new Map((faltas.data ?? []).map((a) => [`${a.pessoa}|${a.dia}`, a.de_min == null ? String(a.motivo) : [Number(a.de_min), Number(a.ate_min)] as const])),
    };
    const histOrc = await historicoDoOrcamento(admin, linhas.filter((l) => l.fila === "orcar"));
    for (const o of os) if (o.st === "orcar") o.orc = prioridadeDoOrcamento(o, histOrc.get(o.id) ?? { aprovadas: 0, recusadas: 0, antecipadas: 0 }, naLojaHoje(mNosso.get(o.id)?.na_loja_em as string | null, hojeMin), hojeMin, cal);
    const travas: Travas = Object.fromEntries((travasR.data ?? []).map((t) => [String(t.chave), { q: String(t.pessoa), s: minutoManaus(String(t.inicio)), ate: t.ate ? diaDoIso(String(t.ate)) : null }]));
    const vivos = new Set(ids);
    const emCurso: EmCurso[] = (abertos.data ?? []).filter((t) => vivos.has(Number(t.bling_id)))
      .map((t) => ({ id: Number(t.bling_id), t: t.tipo as Tipo, pessoa: String(t.pessoa), inicio: minutoManaus(String(t.inicio)) }));
    const entrada: Entrada = { os, emCurso, equipe, cal, regras: lerRegras(p.get("oficina")), agora: hojeMin, travas };
    const { os: osNaFila, chegadas } = receberChegadas(entrada, Date.now());
    return {
      semSql: false, erro: null, chegadas, semProgramacao: tabelaFaltando(travasR.error), semGelo: tabelaFaltando(gelos.error),
      ausencias: (faltas.data ?? []).filter((a) => diaDoIso(String(a.dia)) >= Math.floor(hojeMin / 1440)).map((a) => ({ pessoa: String(a.pessoa), dia: String(a.dia), motivo: String(a.motivo), horas: a.de_min == null ? null : [Number(a.de_min), Number(a.ate_min)] })),
      avisadas: avisos.map((a) => Number(String(a.chave).split(":")[1])),
      entrada: { ...entrada, os: osNaFila },
    };
  } catch (e) {
    console.error("oficina", e instanceof Error ? e.message : e);
    return vazia("Não consegui ler a oficina agora. Tente atualizar.", false);
  }
});

/** O quadro inteiro (programação real e previsão), uma vez por pedido. */
export const quadroDaOficina = cache(async (): Promise<{ of: Oficina; q: Quadro }> => {
  const of = await carregarOficina();
  return { of, q: montarQuadro(of.entrada) };
});

export async function gravarOs(admin: Admin, id: number, campos: Linha): Promise<void> {
  const { error } = await admin.from("oficina_os").upsert({ bling_id: id, ...campos, atualizado_em: new Date().toISOString() }, { onConflict: "bling_id" });
  if (error) throw new Error(error.message);
}

/** Dá a sacola de menor número livre à OS (ou devolve a que ela já tem). */
export async function darSacola(admin: Admin, id: number): Promise<number> {
  for (let i = 0; i < 6; i++) {
    const { data } = await admin.from("oficina_os").select("bling_id, sacola").not("sacola", "is", null);
    const minha = (data ?? []).find((x) => Number(x.bling_id) === id);
    if (minha) return Number(minha.sacola);
    const n = sacolaLivre((data ?? []).map((x) => Number(x.sacola)));
    const { error } = await admin.from("oficina_os").upsert({ bling_id: id, sacola: n, atualizado_em: new Date().toISOString() }, { onConflict: "bling_id" });
    if (!error) return n;
    if (error.code !== "23505") throw new Error(error.message); // outra pessoa pegou o mesmo número: tenta o próximo
  }
  throw new Error("Não consegui reservar uma sacola.");
}

export async function registrar(admin: Admin, autor: string, texto: string, m: { id?: number | null; chave?: string | null; lote?: number | null } = {}): Promise<void> {
  await admin.from("oficina_eventos").insert({ bling_id: m.id ?? null, chave: m.chave ?? null, lote_id: m.lote ?? null, texto: texto.slice(0, 1000), autor });
}

/** A troca em si, sem perguntar se pode: quem chama já conferiu. `erro` vazio = mudou; `alertas` = o que o Bling não fez. */
export async function mudarSituacao(o: Pick<Os, "id">, nome: string): Promise<{ erro: string; alertas: string }> {
  let alertas = "";
  try {
    const s = (await situacoesOs()).find((x) => mesmaSituacao(x.nome, nome));
    if (!s) return { erro: `Não achei a situação "${nome}" no Bling. Mude à mão.`, alertas };
    alertas = alertasDoBling((await comVez(o.id, () => blingEscrever("PATCH", `/ordens/servico/${o.id}/situacoes/${s.id}`))).json);
  } catch (e) {
    console.error("oficina situacao", o.id, e instanceof Error ? e.message : e);
    return { erro: `Não tive a confirmação de "${nome}" no Bling. Confira lá e, se precisar, mude à mão.`, alertas };
  }
  // Traz a situação nova para o nosso banco na hora; se falhar, a releitura de sempre traz.
  await relerUmaOs(o.id).catch(() => false);
  return { erro: "", alertas };
}

/**
 * Troca a situação no Bling pelo nome. Só as situações liberadas pelo gestor, uma a uma, em
 * parametros_loja.oficina.bling_situacao (nenhuma até o teste controlado). Devolve o recado para a tela:
 * vazio quando mudou, o pedido de mudar à mão, ou o motivo quando mudou sem a ação automática (a baixa do estoque).
 */
export async function trocarNoBling(regras: RegrasOficina, o: Pick<Os, "id" | "n">, nome: string): Promise<string> {
  if (!mudaNoBling(regras, o.n, nome)) return `No Bling, mude para "${nome}".`;
  const { erro, alertas } = await mudarSituacao(o, nome);
  if (erro) return erro;
  // Com a baixa nativa, quem mexe no estoque é o robô: nunca os dois na mesma OS.
  if (lancaEstoque(regras, o.n) && !baixaNativa(regras, o.n)) {
    const doSistema = mesmaSituacao(nome, CONSERTAR) && baixaRecusada(alertas) ? "saida" : mesmaSituacao(nome, IMPEDIDA) ? "volta" : null;
    const recado = doSistema ? await moverEstoque(o, doSistema) : null;
    if (recado != null) return recado;
  }
  if (!alertas) return "";
  await registrar(clienteAdmin(), "Bling", `Mudou para "${nome}", com aviso: ${alertas}`, { id: o.id }).catch(() => {});
  return `Mudou para "${nome}" no Bling, mas ele avisou: ${alertas} Confira o estoque desta OS lá.`;
}

/**
 * O Bling não baixa pela API: o sistema lança a saída das peças, ou devolve as que ele mesmo tirou. Devolve o
 * recado para a tela, ou null quando não havia nada do sistema para devolver. O que ficou pendente vai para a Patricia.
 */
async function moverEstoque(o: Pick<Os, "id" | "n">, tipo: "saida" | "volta"): Promise<string | null> {
  const admin = clienteAdmin(), verbo = tipo === "saida" ? "Saiu do estoque" : "Voltou ao estoque";
  let r: Awaited<ReturnType<typeof darSaida>>;
  try {
    r = await (tipo === "saida" ? darSaida : devolverSaida)(o, "BSH Flow");
  } catch (e) {
    console.error("oficina estoque", o.id, e instanceof Error ? e.message : e);
    r = { feitos: [], pendentes: ["não consegui ler ou lançar o estoque"] };
  }
  if (!r.feitos.length && !r.pendentes.length) return tipo === "volta" ? null : "Nenhuma peça nova para baixar no estoque.";
  const partes = [r.feitos.length ? `${verbo}: ${r.feitos.join(", ")}.` : "", r.pendentes.length ? `Estoque a conferir no Bling: ${r.pendentes.join("; ")}.` : ""].filter(Boolean).join(" ");
  await registrar(admin, "BSH Flow", partes, { id: o.id }).catch(() => {});
  if (r.pendentes.length) await avisarEquipe("patricia", `OS ${o.n}: ${partes}`, { os: o.n, id: o.id });
  return partes;
}

/** Depois de cada leitura do Bling: peça que o sistema tirou e a OS voltou por lá. Avisa uma vez por situação. */
export async function avisarEstoqueNaoBate(): Promise<number> {
  try {
    const admin = clienteAdmin();
    const { data: p } = await admin.from("parametros_loja").select("valor").eq("chave", "oficina").maybeSingle();
    if (!lerRegras(p?.valor).bling_estoque) return 0;
    let avisadas = 0;
    for (const d of await desencontros()) {
      const { data: minha } = await admin.from("oficina_sugestoes").upsert({ chave: d.chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
      if (!minha?.length) continue; // já avisada
      const texto = `OS ${d.n}: está em "${d.situacao}" no Bling, mas a peça que o sistema tirou do estoque não voltou (${d.pecas.join(", ")}). Confira antes de mudar a OS para "${CONSERTAR}" na tela do Bling, para não baixar duas vezes.`;
      const quem = [...await avisarEquipe("pcp", texto, { os: d.n, id: d.id }), ...await avisarEquipe("patricia", texto, { os: d.n, id: d.id })];
      if (!quem.length) { await admin.from("oficina_sugestoes").delete().eq("chave", d.chave); continue; }
      await registrar(admin, "BSH Flow", `Estoque não bate com a situação "${d.situacao}", avisado: ${[...new Set(quem)].join(", ")}`, { id: d.id });
      avisadas++;
    }
    return avisadas;
  } catch (e) {
    console.error("oficina estoque nao bate", e instanceof Error ? e.message : e);
    return 0;
  }
}

/**
 * OS em Aprovada sem data prevista (gestor, 25/12): a data é a base da programação. Roda depois de cada
 * leitura do Bling e avisa o consultor da OS uma vez só. A chave é a mesma do botão "Avisar" do PCP.
 */
export async function avisarAprovadasSemData(): Promise<number> {
  try {
    const admin = clienteAdmin();
    const { data, error } = await admin.from("os_bling").select("bling_id, numero, equipamento, data_prevista").ilike("situacao_nome", "aprovad%").order("bling_id", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    let avisadas = 0;
    for (const o of (data ?? []).filter((x) => semDataPrevista(x.data_prevista)).slice(0, 20)) {
      const id = Number(o.bling_id), n = String(o.numero), chave = chaveAviso(id, null);
      const { data: minha } = await admin.from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
      if (!minha?.length) continue; // já avisada
      const quem = await avisarEquipe("consultor", `OS ${n}, ${primeiraLinha(o.equipamento as string) || "máquina sem nome"}: foi aprovada sem data prevista. Combine a data com o cliente e ponha a Data prevista no Bling; sem ela a OS vai para o fim da fila da oficina.`, { os: n, id });
      // Ninguém recebeu: solta a chave para tentar na próxima leitura.
      if (!quem.length) { await admin.from("oficina_sugestoes").delete().eq("chave", chave); continue; }
      await registrar(admin, "BSH Flow", `Aprovada sem data prevista, avisado: ${quem.join(", ")}`, { id });
      avisadas++;
    }
    return avisadas;
  } catch (e) {
    console.error("oficina sem data", e instanceof Error ? e.message : e);
    return 0;
  }
}

// ───────────── Chavinha ─────────────

export type Destino = "gestores" | "pcp" | "consultor" | "patricia" | "neto";
type Meta = { os?: string | null; id?: number; tela?: string; nivel?: "normal" | "critico" };
/** Mensagem interna do sistema. Melhor esforço: nunca derruba a ação. Devolve quem recebeu. */
export const avisarEquipe = async (para: Destino, texto: string, m: Meta = {}): Promise<string[]> => (await avisarEquipeIds(para, texto, m)).map((x) => x.nome);
/** O mesmo, com o id de cada mensagem, para o sistema poder encerrá-la depois. */
export async function avisarEquipeIds(para: Destino, texto: string, m: Meta = {}): Promise<{ id: string; nome: string }[]> {
  try {
    const admin = clienteAdmin();
    const { data } = await admin.from("usuarios").select("id, nome, perfil").eq("ativo", true);
    const todos = (data ?? []) as { id: string; nome: string; perfil: string }[];
    const gestores = todos.filter((u) => u.perfil === "gestor");
    let quem = para === "gestores" ? gestores : para === "pcp" ? todos.filter((u) => u.perfil === "pcp") : para === "patricia" ? todos.filter((u) => /^patr[ií]cia\b/i.test(u.nome.trim())) : para === "neto" ? todos.filter((u) => /\bneto\b/i.test(u.nome)) : [];
    if (para === "consultor" && m.id) {
      // O vendedor da OS no Bling; sem ele, o Neto.
      const { data: o } = await admin.from("os_bling").select("vendedor:bruto->vendedor->id").eq("bling_id", m.id).maybeSingle();
      const cod = Number((o as { vendedor?: unknown } | null)?.vendedor ?? 0);
      const { data: v } = cod ? await admin.from("vendedores_bling").select("usuario_id").eq("codigo", cod).maybeSingle() : { data: null };
      quem = todos.filter((u) => u.id === v?.usuario_id);
      if (!quem.length) quem = todos.filter((u) => /\bneto\b/i.test(u.nome));
    }
    // Sem ninguém com esse papel cadastrado, o gestor recebe: o aviso não se perde.
    if (!quem.length) quem = gestores;
    if (!quem.length) return [];
    const robo = await roboId(admin);
    const r = await Promise.all(quem.map(async (u) => {
      const { data: id, error } = await admin.rpc("chavinha_aviso_sistema", { p_robo: robo, p_para: u.id, p_texto: texto.slice(0, 1000), p_nivel: m.nivel ?? "normal", p_os: m.os ?? null, p_tela: m.tela ?? (para === "gestores" || para === "pcp" ? "/pcp" : null) });
      return error ? null : { id: String(id), nome: u.nome };
    }));
    return r.filter((x): x is { id: string; nome: string } => Boolean(x));
  } catch (e) {
    console.error("oficina aviso", e instanceof Error ? e.message : e);
    return [];
  }
}
