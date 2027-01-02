import "server-only";
import { randomBytes } from "node:crypto";
import { comVez } from "@/lib/vez-da-os";
import { anular, autorizar, bloqueiosDaLiberacao, podeLiberarOrc } from "@/lib/autorizacao-orcamento";
import { impressao, lerConfigOrc, lerOrc } from "@/lib/orcamento-tecnico-servidor";
import { canonicoDaOs, type OsDoBling } from "@/lib/orcamento-tecnico";
import { blingEscrever, blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { limitesValidos, NOME_ESTADO, type EstadoAcao, type LimitesRisco } from "@/lib/riscos-revisao";
import { pausa } from "@/lib/bling-importacao";
import { esperarQuemSalva } from "@/lib/bling-prioridade";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { situacoesOs } from "@/lib/bling-gravacao";
import { CATEGORIA_GARANTIA } from "@/lib/os-para-bling";
import { chaveCodigo } from "@/lib/makita";
import { consultarDePara } from "@/lib/de-para-servidor";
import { chaveDePara, textoDePara } from "@/lib/de-para";
import { notaVista, vistaDaMaquina } from "@/lib/ia-casos";
import { perguntarIA } from "@/lib/ia-porta";
import { semDadosPessoais } from "@/lib/ia-precos";
import { primeiraLinha, lerTensao } from "@/lib/padronizacao";
import { modelosBoschNoTexto } from "@/lib/biblioteca";
import { acharChave, type Estimativa } from "@/lib/estimativa-modelo";
import { carregarParadas, comPecas } from "@/app/(sistema)/hunter/dados";
import { chaveModelo as chaveHunter } from "@/lib/hunter";
import { gerarPdfRevisao } from "@/lib/revisao-ia-pdf";
import { lerDocumentoAtual } from "@/lib/revisao-ia-documento";
import {
  instrucoesComDocumento, instrucoesComEnsinamentos, type Ensinamento, alertasFixos, osEmGarantia, calcularPeca, limparLinhaObs, linhasInviavel, obsComInviavel, calcularTotais, escolherMaquinaNova, faixaDaOs, INSTRUCOES_REVISAO, lerParecer, linhaObs,
  NOME_COR, obsComRevisao, piorCor, SITUACAO_AGUARDANDO_CONSULTOR, SITUACAO_LIBERADO_NEGOCIACAO, SITUACAO_ORCADA,
  textoParaIA, oQueCorrigir, seloGarantia, type Calculo, type Cor, type Doadora, type FornecedorPeca, ajustarParecer, garantiaDeFabricante, type Historico, type MaquinaNova, type InfoMakita, type Parecer, type PecaCalc, precoSugeridoMakita,
  INSTRUCOES_JUSTIFICATIVA, lerAvaliacao, linhaLiberadaComJustificativa, linhaLiberadaPeloGestor, MIN_MOTIVO_GESTOR, MIN_JUSTIFICATIVA, podeLiberar, pontosBloqueio, resultadoDaAvaliacao,
  textoJustificativa, type Justificativa,
} from "@/lib/revisao-ia";
import { deOutras, livre, type Reservas, textoReservas } from "@/lib/reservas";
import { carregarReservas } from "@/lib/reservas-servidor";
import { linkKommoDoCliente } from "@/lib/kommo";

// Revisão da IA das OS orçadas (gestor, 17/12/2026). Ver src/lib/revisao-ia.ts.
// Escrita no Bling (autorizada pelo gestor nesta tarefa):
//  - linha "REVISÃO IA <cor> dd/mm hh:mm · relatório: <link>" nas OBSERVAÇÕES INTERNAS
//    (PUT da OS inteira, relida antes e conferida depois: peças, serviços e total iguais);
//  - situação: Orçada → Aguardando consultor (automático); Liberar → Liberado para
//    negociação; Devolver → Em aberto. Nunca apaga OS. Nada é anexado na OS (custo/margem).
//  - Nenhuma mensagem a cliente sai daqui (o Make só age em "Liberado para negociação").

type Admin = ReturnType<typeof clienteAdmin>;
type Lista<T> = { data?: T[] };

export const BUCKET = "revisoes-ia";
/** Modelo usado enquanto o gestor não escolhe o provedor da tarefa "Revisão de orçamento" na tela IA. */
export const IA_PADRAO = { provedor: "anthropic" as const, modelo: "claude-opus-5-5" };
const TENTATIVAS = 3;

/** inviavel: botão "Não vale a pena" visível (só depois que o robô de Orçamento do Make sabe tratar a marca). */
/** documento_mestre: a revisão manda junto o documento mestre do gestor (tela IA). Começa desligado (20/12/2026). */
export type ConfigRevisao = { ligada: boolean; desde: string | null; mover: boolean; gravar_obs: boolean; devolver_para: string; inviavel: boolean; documento_mestre: boolean };
const CONFIG_PADRAO: ConfigRevisao = { ligada: false, desde: null, mover: true, gravar_obs: true, devolver_para: "Em aberto", inviavel: false, documento_mestre: false };

export async function lerConfigRevisao(admin: Admin = clienteAdmin()): Promise<ConfigRevisao> {
  const { data } = await admin.from("parametros_loja").select("valor").eq("chave", "revisao_ia").maybeSingle();
  const v = (data?.valor ?? {}) as Partial<ConfigRevisao>;
  return {
    ligada: v.ligada === true,
    desde: typeof v.desde === "string" ? v.desde : null,
    mover: v.mover !== false,
    gravar_obs: v.gravar_obs !== false,
    devolver_para: typeof v.devolver_para === "string" && v.devolver_para.trim() ? v.devolver_para.trim() : CONFIG_PADRAO.devolver_para,
    inviavel: v.inviavel === true,
    documento_mestre: v.documento_mestre === true,
  };
}

export type TesteDocumento = {
  numero: string; versaoRevisao: number; revisadaEm: string | null; versaoDocumento: number;
  antes: { cor: Cor; parecer: Parecer }; depois: { cor: Cor; parecer: Parecer } | null;
  erro?: string; custoUSD: number; modelo: string;
};

/**
 * Teste do documento mestre (gestor, 20/12/2026): pega a última revisão boa da OS, com os MESMOS
 * dados (cálculo guardado), e pergunta de novo à IA com o documento mestre atual. Nada é gravado:
 * nem no Bling, nem nova revisão, nem PDF. Só o gasto da IA é anotado (origem "teste").
 */
export async function testarDocumentoMestre(numero: string, usuarioId: string): Promise<{ erro?: string; teste?: TesteDocumento }> {
  const admin = clienteAdmin();
  const n = numero.replace(/\D/g, "");
  if (!n) return { erro: "Informe o número da OS." };
  const { doc, erro: eDoc } = await lerDocumentoAtual();
  if (eDoc) return { erro: `Não consegui ler o documento mestre: ${eDoc}` };
  if (!doc) return { erro: "Salve o documento mestre antes de testar." };
  const { data } = await admin.from("revisoes_ia").select("versao, calculo, parecer, cor, concluido_em")
    .eq("numero", n).eq("situacao", "ok").order("versao", { ascending: false }).limit(1).maybeSingle();
  if (!data?.calculo || !data.parecer) return { erro: `A OS ${n} não tem revisão concluída para comparar.` };
  const calculo = data.calculo as Calculo;
  const r = await perguntarIA({
    tarefa: "revisao", instrucoes: instrucoesComDocumento(INSTRUCOES_REVISAO, doc), texto: textoParaIA(calculo, semDadosPessoais),
    usuarioId, padrao: IA_PADRAO, origem: "teste",
  });
  const bruto = r.ok ? lerParecer(r.texto) : null;
  const ajustado = bruto ? ajustarParecer(bruto, calculo) : null;
  return {
    teste: {
      numero: n, versaoRevisao: Number(data.versao), revisadaEm: (data.concluido_em as string | null) ?? null, versaoDocumento: doc.versao,
      antes: { cor: data.cor as Cor, parecer: data.parecer as Parecer },
      depois: ajustado ? { cor: piorCor(ajustado.cor, calculo.corMinima), parecer: ajustado } : null,
      erro: ajustado ? undefined : (r.ok ? "A IA respondeu fora do formato combinado." : r.erro ?? "A IA não respondeu."),
      custoUSD: r.custoUSD, modelo: r.modelo,
    },
  };
}

/** Gestor liga ou desliga o uso do documento mestre nas revisões (tela IA). */
export async function usarDocumentoMestre(usar: boolean, usuarioId: string): Promise<string | null> {
  const admin = clienteAdmin();
  const atual = await lerConfigRevisao(admin);
  const { error } = await admin.from("parametros_loja").upsert({ chave: "revisao_ia", valor: { ...atual, documento_mestre: usar }, atualizado_em: new Date().toISOString(), atualizado_por: usuarioId });
  return error ? error.message : null;
}

/** Gestor liga ou desliga. Ao ligar, "desde" vira agora (OS antigas em Orçada não entram). */
export async function ligarRevisao(ligada: boolean, usuarioId: string): Promise<string | null> {
  const admin = clienteAdmin();
  const atual = await lerConfigRevisao(admin);
  const valor = { ...atual, ligada, desde: ligada && !atual.ligada ? new Date().toISOString() : atual.desde };
  const { error } = await admin.from("parametros_loja").upsert({ chave: "revisao_ia", valor, atualizado_em: new Date().toISOString(), atualizado_por: usuarioId });
  return error ? error.message : null;
}

/** Endereço público do sistema (link do relatório nas observações internas). */
export function enderecoSistema(): string {
  const v = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return v.replace(/\/+$/, "");
}
export const linkRelatorio = (blingId: number) => `${enderecoSistema()}/revisao-ia/${blingId}`;

// ───────────────────────── leitura (Bling e banco) ─────────────────────────

type ProdutoApi = { id: number; codigo?: string; nome?: string; preco?: number; precoCusto?: number; estoque?: { saldoVirtualTotal?: number } };
type Produto = { id: number; codigo: string; nome: string; preco: number; custo: number | null; saldo: number };

/** Produtos do Bling por código (saldo, preço e custo do fornecedor padrão), 50 por pedido. */
async function produtosPorCodigo(codigos: string[]): Promise<Map<string, Produto>> {
  const saida = new Map<string, Produto>();
  const lista = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 40) {
    const parte = lista.slice(i, i + 40);
    const variantes = [...new Set(parte.flatMap((c) => [c, c.replace(/[^0-9A-Za-z]/g, "")]))];
    await pausa();
    const r = await blingGet<Lista<ProdutoApi>>("/produtos", { "codigos[]": variantes, limite: 100, pagina: 1 });
    for (const p of r.data ?? []) {
      const k = chaveCodigo(p.codigo ?? "");
      if (!k) continue;
      const atual = saida.get(k);
      const saldo = Number(p.estoque?.saldoVirtualTotal ?? 0);
      const custo = Number(p.precoCusto ?? 0) > 0 ? Number(p.precoCusto) : null;
      if (atual) {
        atual.saldo += saldo;
        if (!atual.preco && p.preco) atual.preco = Number(p.preco);
        if (atual.custo == null && custo != null) atual.custo = custo;
      } else saida.set(k, { id: p.id, codigo: p.codigo ?? "", nome: p.nome ?? "", preco: Number(p.preco ?? 0) || 0, custo, saldo });
    }
  }
  return saida;
}

/**
 * Planilhas Makita ativas (tabela de peças, de máquinas/acessórios e saldo de segunda)
 * por chave do código. Só leitura das tabelas makita_* (cópia das planilhas enviadas).
 */
export async function makitaPorCodigo(admin: Admin, codigos: string[]): Promise<Map<string, InfoMakita>> {
  const chaves = [...new Set(codigos.map(chaveCodigo).filter((k) => k.length >= 3))];
  const saida = new Map<string, InfoMakita>();
  if (!chaves.length) return saida;
  const { data: lotes } = await admin.from("makita_lotes").select("id, tipo").eq("situacao", "ativo");
  const lote = (t: string) => (lotes ?? []).find((l) => l.tipo === t)?.id as string | undefined;
  const custos = new Map<string, number>();
  for (const t of ["maquinas", "pecas"]) {
    const id = lote(t);
    if (!id) continue;
    const { data } = await admin.from("makita_itens").select("chave, preco").eq("lote_id", id).in("chave", chaves);
    for (const r of data ?? []) if (Number(r.preco) > 0) custos.set(r.chave as string, Number(r.preco));
  }
  const saldos = new Map<string, number>();
  const le = lote("estoque");
  if (le) {
    const { data } = await admin.from("makita_estoque").select("chave, saldo").eq("lote_id", le).in("chave", chaves);
    for (const r of data ?? []) saldos.set(r.chave as string, (saldos.get(r.chave as string) ?? 0) + Number(r.saldo ?? 0));
  }
  for (const k of chaves) {
    if (!custos.has(k) && !saldos.has(k)) continue;
    const custo = custos.get(k) ?? null;
    saida.set(k, { saldo: saldos.has(k) ? saldos.get(k)! : null, custo, precoSugerido: precoSugeridoMakita(custo) });
  }
  return saida;
}

/** Limites do radar de riscos (gestor edita na tela IA; padrão = proposta em LIMITES_PADRAO). */
export async function lerLimitesRisco(admin: Admin = clienteAdmin()): Promise<LimitesRisco> {
  const { data } = await admin.from("parametros_loja").select("valor").eq("chave", "revisao_ia_riscos").maybeSingle();
  return limitesValidos(data?.valor ?? null);
}

export async function salvarLimitesRisco(valores: Record<string, unknown>, usuarioId: string): Promise<{ ok: true } | { erro: string }> {
  const limites = limitesValidos(valores);
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: "revisao_ia_riscos", valor: limites, descricao: "Limites do radar de riscos da revisão da IA (financeiro, prazo, fechamento).",
    atualizado_em: new Date().toISOString(), atualizado_por: usuarioId,
  });
  return error ? { erro: error.message } : { ok: true };
}

/** Estado atual de cada ação do plano da OS (linha mais recente por chave). faltaSql = tabela ainda não criada. */
export async function lerEstadosAcoes(blingId: number): Promise<{ estados: Map<string, { estado: EstadoAcao; por: string | null; em: string; nota: string | null }>; faltaSql: boolean }> {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("revisao_ia_acoes").select("chave, estado, nota, criado_por, criado_em").eq("bling_id", blingId).order("criado_em", { ascending: false }).limit(200);
  const estados = new Map<string, { estado: EstadoAcao; por: string | null; em: string; nota: string | null }>();
  if (error) return { estados, faltaSql: /revisao_ia_acoes|does not exist|schema cache|42P01|PGRST205/.test(error.message) };
  const ids = [...new Set((data ?? []).map((r) => r.criado_por as string | null).filter(Boolean))] as string[];
  const nomes = new Map<string, string>();
  if (ids.length) { const { data: us } = await admin.from("usuarios").select("id, nome").in("id", ids); for (const u of us ?? []) nomes.set(u.id as string, String(u.nome ?? "")); }
  for (const r of data ?? []) {
    if (estados.has(r.chave as string)) continue;
    estados.set(r.chave as string, { estado: r.estado as EstadoAcao, por: r.criado_por ? nomes.get(r.criado_por as string) ?? null : null, em: String(r.criado_em), nota: (r.nota as string | null) ?? null });
  }
  return { estados, faltaSql: false };
}

export async function salvarEstadoAcao(d: { blingId: number; revisaoId: number | null; chave: string; texto: string; responsavel: string; estado: EstadoAcao; nota: string | null }, usuarioId: string): Promise<{ ok: true } | { erro: string }> {
  if (!(d.estado in NOME_ESTADO)) return { erro: "Estado inválido." };
  const { error } = await clienteAdmin().from("revisao_ia_acoes").insert({
    bling_id: d.blingId, revisao_id: d.revisaoId, chave: d.chave.slice(0, 40), texto: d.texto.slice(0, 300), responsavel: d.responsavel.slice(0, 40) || "Consultor",
    estado: d.estado, nota: d.nota ? d.nota.slice(0, 300) : null, criado_por: usuarioId,
  });
  return error ? { erro: error.message } : { ok: true };
}

// ───────────── Ensinar à IA (BSH Flow v1.0, seção 5) ─────────────

const faltaTabelaEnsino = (m: string) => /revisao_ia_ensinamentos|does not exist|schema cache|42P01|PGRST205/.test(m);

export async function ensinamentosParaRevisao(admin: Admin, equipamento: string): Promise<Ensinamento[]> {
  const modelo = modeloDoEquipamento(equipamento).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const { data, error } = await admin.from("revisao_ia_ensinamentos").select("tipo, escopo, modelo, decisao, motivo, recomendacao")
    .eq("validado", true).in("escopo", ["modelo", "regra_geral"]).order("criado_em", { ascending: false }).limit(200);
  if (error) return [];
  return (data ?? []).filter((e) => e.escopo === "regra_geral" || (modelo.length >= 3 && String(e.modelo ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") === modelo))
    .slice(0, 15) as Ensinamento[];
}

export type EnsinamentoLinha = Ensinamento & { id: number; bling_id: number | null; validado: boolean; criado_em: string; autor: string | null };

export async function listarEnsinamentos(): Promise<{ lista: EnsinamentoLinha[]; faltaSql: boolean }> {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("revisao_ia_ensinamentos").select("id, bling_id, tipo, escopo, modelo, decisao, motivo, recomendacao, validado, criado_em, criado_por")
    .order("criado_em", { ascending: false }).limit(100);
  if (error) return { lista: [], faltaSql: faltaTabelaEnsino(error.message) };
  const ids = [...new Set((data ?? []).map((r) => r.criado_por as string | null).filter(Boolean))] as string[];
  const nomes = new Map<string, string>();
  if (ids.length) { const { data: us } = await admin.from("usuarios").select("id, nome").in("id", ids); for (const u of us ?? []) nomes.set(u.id as string, String(u.nome ?? "")); }
  return { lista: (data ?? []).map((r) => ({ ...(r as unknown as EnsinamentoLinha), autor: r.criado_por ? nomes.get(r.criado_por as string) ?? null : null })), faltaSql: false };
}

export async function salvarEnsinamento(d: { blingId: number; revisaoId: number | null; equipamento: string; tipo: string; escopo: string; recomendacao: string; decisao: string; motivo: string }, usuario: { id: string; perfil: string }): Promise<{ ok: string } | { erro: string }> {
  if (!["tecnico", "comercial", "estrategico"].includes(d.tipo)) return { erro: "Escolha o tipo." };
  if (!["esta_os", "modelo", "regra_geral"].includes(d.escopo)) return { erro: "Escolha onde vale." };
  if (!d.decisao.trim() || !d.motivo.trim()) return { erro: "Escreva a decisão e o motivo." };
  const gestor = usuario.perfil === "gestor";
  const modelo = modeloDoEquipamento(d.equipamento).slice(0, 80) || null;
  const { error } = await clienteAdmin().from("revisao_ia_ensinamentos").insert({
    bling_id: d.blingId, revisao_id: d.revisaoId, modelo, tipo: d.tipo, escopo: d.escopo,
    recomendacao: d.recomendacao.trim().slice(0, 600) || null, decisao: d.decisao.trim().slice(0, 600), motivo: d.motivo.trim().slice(0, 1000),
    validado: gestor && d.escopo !== "esta_os", validado_por: gestor ? usuario.id : null, validado_em: gestor ? new Date().toISOString() : null, criado_por: usuario.id,
  });
  if (error) return { erro: faltaTabelaEnsino(error.message) ? "Falta rodar o SQL do BSH Flow no Supabase." : error.message };
  return { ok: d.escopo === "esta_os" ? "Registrado como exceção desta OS." : gestor ? "Registrado e validado: entra nas próximas revisões." : "Registrado: entra nas revisões depois que o gestor validar." };
}

export async function validarEnsinamento(id: number, validar: boolean, usuarioId: string): Promise<string | null> {
  const { error } = await clienteAdmin().from("revisao_ia_ensinamentos").update({ validado: validar, validado_por: validar ? usuarioId : null, validado_em: validar ? new Date().toISOString() : null }).eq("id", id).neq("escopo", "esta_os");
  return error?.message ?? null;
}

/** Planilha de saldo Makita em uso: data (Manaus), vigência e idade em dias. null = nenhuma carregada. */
export async function planilhaEstoqueMakita(): Promise<{ data: string; vigencia: string; dias: number } | null> {
  const { data: lote } = await clienteAdmin().from("makita_lotes").select("ativado_em, criado_em, vigencia").eq("tipo", "estoque").eq("situacao", "ativo").maybeSingle();
  const quando = (lote?.ativado_em ?? lote?.criado_em) as string | undefined;
  if (!quando) return null;
  return {
    data: new Date(quando).toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" }),
    vigencia: String(lote?.vigencia ?? ""),
    dias: Math.floor((Date.now() - Date.parse(quando)) / 86400000),
  };
}

/** OS de máquina Makita: marca escrita no equipamento ou modelo no padrão Makita (sem modelo Bosch). */
export function osMakita(equipamento: string): boolean {
  const t = equipamento.toUpperCase();
  if (/\bMAKITA\b/.test(t)) return true;
  if (/\b(BOSCH|DREMEL|SKIL|DEWALT)\b/.test(t)) return false;
  return !modelosBoschNoTexto(primeiraLinha(equipamento))[0] && /\b[A-Z]{1,4}\d{3,5}[A-Z]{0,4}\b/.test(primeiraLinha(equipamento).toUpperCase());
}

/** Modelo da máquina escrito no equipamento: Bosch ("GBH 2-24 D") ou código Makita ("HR2470"). */
export function modeloDoEquipamento(equipamento: string): string {
  const linha = primeiraLinha(equipamento);
  const bosch = modelosBoschNoTexto(linha)[0];
  if (bosch) return bosch;
  const makita = linha.toUpperCase().match(/\b([A-Z]{1,4}\d{3,5}[A-Z]{0,4})\b/);
  return makita ? makita[1] : "";
}

/** Máquina nova igual no Bling, pela busca por nome (produtos ativos). */
async function maquinaNovaNoBling(modelo: string, tensao: "127V" | "220V" | null): Promise<{ escolhida: MaquinaNova | null; candidatas: MaquinaNova[] }> {
  if (modelo.replace(/[^A-Za-z0-9]/g, "").length < 3) return { escolhida: null, candidatas: [] };
  await pausa();
  const r = await blingGet<Lista<ProdutoApi>>("/produtos", { nome: modelo, criterio: 2, tipo: "P", limite: 100, pagina: 1 }).catch(() => ({ data: [] as ProdutoApi[] }));
  const candidatas: MaquinaNova[] = (r.data ?? [])
    .filter((p) => Number(p.preco ?? 0) >= 100)
    .map((p) => ({ nome: p.nome ?? "", codigo: p.codigo ?? "", preco: Number(p.preco ?? 0), saldo: p.estoque?.saldoVirtualTotal ?? null }));
  return { escolhida: escolherMaquinaNova(candidatas, chaveHunter(modelo), tensao), candidatas: candidatas.slice(0, 8) };
}

/** Aprovação histórica do modelo (tabela estimativas_modelo, recalculada toda madrugada). */
async function historicoDoModelo(admin: Admin, equipamento: string, total: number): Promise<Historico | null> {
  const { data: chaves, error } = await admin.from("estimativas_modelo").select("chave");
  if (error) return null;
  const chave = acharChave((chaves ?? []).map((c) => String(c.chave)), primeiraLinha(equipamento));
  if (!chave) return null;
  const { data } = await admin.from("estimativas_modelo").select("dados").eq("chave", chave).maybeSingle();
  const e = data?.dados as Estimativa | undefined;
  if (!e || e.aprovadas + e.recusadas < 5) return null;
  return {
    modelo: e.modelo, aprovadas: e.aprovadas, recusadas: e.recusadas, aprovacao: e.aprovacao, mediana: e.mediana,
    faixas: e.faixas ?? [], faixaDaOs: faixaDaOs(total, e.faixas ?? []),
  };
}

/** Máquinas iguais paradas na loja e o que foi orçado para troca em cada uma (Hunter). */
async function doadorasDoModelo(modelo: string, blingId: number): Promise<{ textos: string[]; info: Doadora[] }> {
  const k = chaveHunter(modelo);
  if (k.length < 4) return { textos: [], info: [] };
  const { paradas } = await carregarParadas();
  const iguais = paradas.filter((p) => p.os !== blingId && (chaveHunter(p.modelo).includes(k) || k.includes(chaveHunter(p.modelo))) && chaveHunter(p.modelo).length >= 4);
  if (!iguais.length) return { textos: [], info: [] };
  const { maquinas, usadas } = await comPecas(iguais.slice(0, 12));
  // Tirada ou reservada para outra OS: a máquina não tem mais esta peça para dar.
  const semEstas = (os: number) => [...usadas].filter((u) => u.startsWith(`${os}|`)).map((u) => u.slice(u.indexOf("|") + 1));
  const porOs = new Map(iguais.map((p) => [p.os, p]));
  const info: Doadora[] = maquinas.map((m) => ({
    os: m.os, numero: String(m.numero), modelo: porOs.get(m.os)?.modelo ?? "", tensao: m.tensao || "", situacao: m.situacao,
    dias: m.dias ?? null, trocas: [...m.pecas.map((x) => String(x.codigo ?? "")).filter(Boolean), ...semEstas(m.os)],
  }));
  const textos = maquinas.map((m) => {
    const p = porOs.get(m.os);
    return `- [OS ${m.numero}] ${p?.modelo ?? ""} ${m.tensao || "tensão?"} | ${m.situacao} | parada há ${m.dias ?? "?"} dias | orçadas para troca: ${m.pecas.map((x) => `${x.codigo} ${x.nome}`).join("; ") || "nenhuma"}${semEstas(m.os).length ? ` | já tiradas ou reservadas para outra OS: ${semEstas(m.os).join(", ")}` : ""}`;
  });
  return { textos, info };
}

// Fornecedores conhecidos (IDs dos contatos no Bling, conferidos em 15/12/2026).
const NOMES_FORNECEDOR: Record<string, string> = {
  "14069594315": "BOSCH", "14131578480": "JT (Xavier)", "15975027270": "ABA", "14131570524": "Gama", "17120089097": "TV Lar",
};
const nomesContato = new Map<string, string>();
type FornecedorApi = { precoCompra?: number; precoCusto?: number; padrao?: boolean; fornecedor?: { id?: number | string; nome?: string } };

/** Fornecedores da peça no cadastro do Bling (preço de compra do cadastro). Falha = lista vazia. */
async function fornecedoresDoProduto(idProduto: number): Promise<FornecedorPeca[]> {
  await pausa();
  const r = await blingGet<Lista<FornecedorApi>>("/produtos/fornecedores", { idProduto, limite: 100, pagina: 1 });
  const saida: FornecedorPeca[] = [];
  for (const f of r.data ?? []) {
    const id = String(f.fornecedor?.id ?? "");
    let nome = f.fornecedor?.nome || NOMES_FORNECEDOR[id] || nomesContato.get(id) || "";
    if (!nome && id && nomesContato.size < 40) {
      await pausa();
      const c = await blingGet<{ data?: { nome?: string; fantasia?: string } }>(`/contatos/${id}`).catch(() => null);
      nome = String(c?.data?.fantasia || c?.data?.nome || "").trim();
      if (nome) nomesContato.set(id, nome);
    }
    const preco = Number(f.precoCompra ?? 0) > 0 ? Number(f.precoCompra) : Number(f.precoCusto ?? 0) > 0 ? Number(f.precoCusto) : null;
    saida.push({ nome: nome || `fornecedor ${id || "?"}`, preco, padrao: f.padrao === true });
  }
  return saida;
}

type OsCopia = {
  bling_id: number; numero: string; data: string | null; situacao_id: number | null; situacao_nome: string | null; equipamento: string | null;
  problema: string | null; observacoes_servico: string | null; observacoes: string | null; observacoes_internas: string | null; total: number | string | null;
  bruto: { desconto?: { valor?: number }; categoria?: { id?: number | string } } | null;
};
type ItemCopia = { tipo: string; codigo: string | null; nome: string | null; quantidade: number | string | null; valor_unitario: number | string | null; desconto: number | string | null };

/** Cálculo fixo da OS (sem IA). Lê a cópia já relida do Bling, o cadastro dos produtos e o histórico. */
/** Custo de cada peça, na mesma ordem da revisão: planilha Makita, cadastro do Bling, código atual. null = sem custo. */
export async function custosDasPecas(admin: Admin, codigos: string[], equipamento: string): Promise<(number | null)[]> {
  const dePara = await consultarDePara(codigos, equipamento).catch(() => new Map());
  const atuais = codigos.map((c) => dePara.get(chaveDePara(c))?.atual as string | undefined), todos = [...codigos, ...atuais.filter((x): x is string => Boolean(x))];
  const [produtos, makita] = await Promise.all([produtosPorCodigo(todos), makitaPorCodigo(admin, todos).catch(() => new Map<string, InfoMakita>())]);
  return codigos.map((c, i) => {
    const k = chaveCodigo(c), a = chaveCodigo(atuais[i] ?? "");
    return !k ? null : (makita.get(k) ?? makita.get(a))?.custo ?? produtos.get(k)?.custo ?? produtos.get(a)?.custo ?? null;
  });
}

export async function calcularOs(admin: Admin, blingId: number): Promise<Calculo> {
  const { data: os } = await admin.from("os_bling")
    .select("bling_id, numero, data, situacao_id, situacao_nome, equipamento, problema, observacoes_servico, observacoes, observacoes_internas, total, bruto")
    .eq("bling_id", blingId).maybeSingle<OsCopia>();
  if (!os) throw new Error("OS não encontrada na cópia do Bling.");
  const { data: itensBrutos } = await admin.from("os_bling_itens")
    .select("tipo, codigo, nome, quantidade, valor_unitario, desconto").eq("os_bling_id", blingId).order("tipo").order("ordem");
  const itens = (itensBrutos ?? []) as ItemCopia[];
  const pecasOs = itens.filter((i) => i.tipo === "peca");
  const servicos = itens.filter((i) => i.tipo === "servico").map((s) => ({
    nome: s.nome ?? "Serviço",
    valor: Math.round(Number(s.valor_unitario ?? 0) * (Number(s.quantidade) || 1) * (1 - (Number(s.desconto) || 0) / 100) * 100) / 100,
  }));
  const equipamento = os.equipamento ?? "";
  const modelo = modeloDoEquipamento(equipamento);
  const tensaoLida = lerTensao(equipamento);
  const tensao = tensaoLida === "127V" || tensaoLida === "220V" ? tensaoLida : null;

  const dePara = await consultarDePara(pecasOs.map((p) => p.codigo ?? ""), equipamento).catch(() => new Map());
  const atuais = pecasOs.map((p) => dePara.get(chaveDePara(p.codigo))?.atual as string | undefined).filter((x): x is string => Boolean(x));
  const produtos = await produtosPorCodigo([...pecasOs.map((p) => p.codigo ?? ""), ...atuais]);
  const vista = await vistaDaMaquina(equipamento).catch(() => null);
  // Planilha Makita para TODA OS (gestor, 18/12/2026, OS 95049): a marca escrita no equipamento pode estar
  // errada ("4100NH3 ... BOSCH"); se o código da peça está na planilha Makita, é peça Makita (saldo e custo de lá).
  const makita = await makitaPorCodigo(admin, [...pecasOs.map((p) => p.codigo ?? ""), ...atuais]).catch(() => new Map<string, InfoMakita>());

  // A peça na sacola de outra OS não serve para esta (gestor, 26/12). Sem a leitura, vale o saldo inteiro, como antes.
  const reservas = await carregarReservas().catch((e) => { console.error("reservas", e instanceof Error ? e.message : e); return {} as Reservas; });
  const daLoja = (c: string, prod: Produto | undefined) => {
    const outras = deOutras(reservas[chaveCodigo(c)], String(os.numero));
    return prod ? { livre: livre(prod.saldo, outras), sacolas: outras.length ? `estoque ${prod.saldo}, ${textoReservas(outras)}` : "" } : { livre: null, sacolas: "" };
  };

  const pecas: PecaCalc[] = pecasOs.map((p) => {
    const codigo = (p.codigo ?? "").trim();
    const prod = produtos.get(chaveCodigo(codigo));
    const r = dePara.get(chaveDePara(codigo));
    const atual = r?.atual && chaveDePara(r.atual) !== chaveDePara(codigo) ? String(r.atual) : null;
    const prodAtual = atual ? produtos.get(chaveCodigo(atual)) : undefined;
    const unit = Number(p.valor_unitario ?? 0) * (1 - (Number(p.desconto) || 0) / 100);
    const notas: string[] = [];
    const dp = r ? textoDePara(r) : "";
    if (dp) notas.push(`[De/para] ${dp}`);
    if (vista && codigo) {
      const n = notaVista(vista, codigo, p.nome, r?.atual).replace(/^ \| /, "");
      if (n) notas.push(n);
    }
    const mk = makita.get(chaveCodigo(codigo)) ?? (atual ? makita.get(chaveCodigo(atual)) : undefined) ?? null;
    const custoBling = prod?.custo ?? prodAtual?.custo ?? null;
    const custoUnitario = mk?.custo ?? custoBling;
    const loja = daLoja(codigo, prod), lojaAtual = daLoja(atual ?? "", prodAtual);
    const sacolas = [loja.sacolas, lojaAtual.sacolas].filter(Boolean).join("; ");
    return calcularPeca({
      codigo, nome: (p.nome ?? "").trim(), quantidade: Number(p.quantidade) || 1, unitario: Math.round(unit * 100) / 100,
      custoUnitario, makita: mk, origemCusto: mk?.custo != null ? "makita" : custoBling != null ? "bling" : null,
      saldo: loja.livre, ...(sacolas ? { sacolas } : {}), cadastrada: Boolean(prod), precoCadastro: prod?.preco || null,
      codigoAtual: atual, saldoAtual: lojaAtual.livre, notas,
    });
  });
  const textoGarantia = [equipamento, os.problema, os.observacoes, os.observacoes_internas, os.observacoes_servico].join(" | ");
  const garantia = osEmGarantia(textoGarantia, Number(os.bruto?.categoria?.id) === CATEGORIA_GARANTIA);
  // Logística (18/12/2026): peça que falta na loja e na Makita mostra os fornecedores do cadastro do Bling.
  if (!garantia) {
    for (const [i, p] of pecas.entries()) {
      if (i >= 15) break;
      const faltaLoja = (p.saldo ?? 0) < p.quantidade && (p.saldoAtual ?? 0) < p.quantidade;
      if (!faltaLoja || (p.makita?.saldo ?? 0) >= p.quantidade) continue;
      const prod = produtos.get(chaveCodigo(p.codigo)) ?? (p.codigoAtual ? produtos.get(chaveCodigo(p.codigoAtual)) : undefined);
      if (!prod) continue;
      p.fornecedores = await fornecedoresDoProduto(prod.id).catch(() => []);
    }
  }
  const total = Number(os.total ?? 0) || 0;
  const desconto = Number(os.bruto?.desconto?.valor ?? 0) || 0;
  const totais = calcularTotais(pecas, servicos, total, desconto);
  const nova = await maquinaNovaNoBling(modelo, tensao);
  const historico = await historicoDoModelo(admin, equipamento, totais.total).catch(() => null);
  const hunter = garantia ? { textos: [], info: [] } : await doadorasDoModelo(modelo, blingId).catch(() => ({ textos: [] as string[], info: [] as Doadora[] }));
  const garantiaFabricante = garantia && garantiaDeFabricante(textoGarantia);
  const base = { pecas, totais, maquinaNova: nova.escolhida, historico, garantia, servicos };
  const fixos = alertasFixos(base);
  return {
    os: {
      blingId, numero: os.numero, equipamento, situacao: os.situacao_nome ?? "?", entrada: os.data,
      problema: os.problema ?? "", obsServico: os.observacoes_servico ?? "", total: totais.total, desconto, garantia, garantiaFabricante,
    },
    pecas, servicos, totais, maquinaNova: nova.escolhida, candidatasNova: nova.candidatas,
    historico,
    vista: vista?.nome ?? null, doadoras: hunter.textos, doadorasInfo: hunter.info, alertas: fixos.alertas, corMinima: fixos.cor, confirmarFixos: fixos.confirmar,
  };
}

// ───────────────────────── escrita no Bling ─────────────────────────

type OsBling = Record<string, unknown> & {
  id?: number; numero?: string | number; total?: number; situacao?: { id?: number }; observacoesInternas?: string;
  pecas?: { produto?: { id?: number; codigo?: string }; quantidade?: number }[];
  servicos?: { produto?: { id?: number }; quantidade?: number; horas?: number }[];
};

async function lerOsBling(blingId: number): Promise<OsBling> {
  await pausa();
  const d = (await blingGet<{ data?: OsBling }>(`/ordens/servico/${blingId}`)).data;
  if (!d) throw new ErroBling("NAO_ENCONTRADO", "O Bling não encontrou a OS.");
  return d;
}

const READONLY = new Set(["id", "situacao", "idNotaFiscal", "idNotaServico", "idOrigem"]);
/** Corpo do PUT: a OS como o Bling devolveu, sem os campos só de leitura e sem datas vazias. */
export function corpoParaPut(os: OsBling, observacoesInternas: string): Record<string, unknown> {
  const corpo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(os)) {
    if (READONLY.has(k)) continue;
    if (typeof v === "string" && /^0000-00-00/.test(v)) continue;
    corpo[k] = v;
  }
  // O GET pode trazer os técnicos como objetos; o PUT espera só os IDs.
  if (Array.isArray(corpo.tecnicos)) corpo.tecnicos = (corpo.tecnicos as unknown[]).map((t) => (t && typeof t === "object" ? (t as { id?: number }).id : t)).filter((t) => t != null);
  corpo.observacoesInternas = observacoesInternas;
  return corpo;
}

const assinaturaItens = (os: OsBling) => JSON.stringify({
  p: (os.pecas ?? []).map((i) => [i.produto?.id ?? i.produto?.codigo ?? null, Number(i.quantidade ?? 0)]),
  s: (os.servicos ?? []).map((i) => [i.produto?.id ?? null, Number(i.horas ?? i.quantidade ?? 0)]),
  t: Math.round(Number(os.total ?? 0) * 100),
});

/**
 * Grava a linha da revisão nas observações internas: relê a OS, troca só a linha
 * "REVISÃO IA" (ou acrescenta), manda a OS inteira e confere depois. Devolve o erro (ou null).
 * `dataPrevista` (AAAA-MM-DD) muda junto a data de saída: usada só na data da remontagem.
 */
export async function gravarObs(blingId: number, linha: (atual: string) => string, conferir: string, dataPrevista?: string): Promise<string | null> {
  // Ler, mudar e gravar é uma coisa só: ninguém mais do sistema grava nesta OS enquanto isso (orçamento técnico, 01/01/2027).
  try { return await comVez(blingId, () => gravarObsNaVez(blingId, linha, conferir, dataPrevista)); } catch (e) { return e instanceof Error ? e.message : "erro ao gravar a observação"; }
}
async function gravarObsNaVez(blingId: number, linha: (atual: string) => string, conferir: string, dataPrevista?: string): Promise<string | null> {
  try {
    const antes = await lerOsBling(blingId);
    const nova = linha(String(antes.observacoesInternas ?? ""));
    if (nova === String(antes.observacoesInternas ?? "") && (!dataPrevista || antes.dataPrevista === dataPrevista)) return null;
    await pausa();
    await blingEscrever("PUT", `/ordens/servico/${blingId}`, { ...corpoParaPut(antes, nova), ...(dataPrevista ? { dataPrevista } : {}) });
    const depois = await lerOsBling(blingId);
    if (assinaturaItens(depois) !== assinaturaItens(antes)) {
      await avisar(
        `CONFERIR A OS ${antes.numero ?? blingId} NO BLING: ao gravar a linha da revisão da IA nas observações internas, as peças, os serviços ou o total ficaram diferentes do que eram. Confira a OS e me avise (desligue a revisão na tela Consultor se acontecer de novo).`,
        String(antes.numero ?? ""), "critico",
      );
      return "Peças/serviços/total mudaram depois de gravar a observação (aviso crítico enviado).";
    }
    if (!String(depois.observacoesInternas ?? "").includes(conferir)) return "O Bling não guardou a linha nas observações internas.";
    if (dataPrevista && String(depois.dataPrevista ?? "").slice(0, 10) !== dataPrevista) return "O Bling não guardou a data prevista.";
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "erro ao gravar a observação";
  }
}

async function mudarSituacao(blingId: number, situacaoId: number): Promise<void> {
  await comVez(blingId, async () => { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${blingId}/situacoes/${situacaoId}`); });
}

// ───────────────────────── Chavinha ─────────────────────────

const ROBO_EMAIL = "robo-revisao-ia@sistema-os.invalid";

/** Usuário-robô (sem login) que assina os avisos automáticos. Criado na 1ª vez. */
async function roboId(admin: Admin): Promise<string | null> {
  const { data } = await admin.from("usuarios").select("id").eq("email", ROBO_EMAIL).maybeSingle();
  if (data?.id) return String(data.id);
  const criado = await admin.auth.admin.createUser({ email: ROBO_EMAIL, password: randomBytes(32).toString("base64url"), email_confirm: true });
  const id = criado.data.user?.id;
  if (!id) return null;
  const { error } = await admin.from("usuarios").insert({ id, nome: "Robô da revisão IA", email: ROBO_EMAIL, perfil: "vendedor", ativo: false });
  return error ? null : id;
}

/** Aviso da Chavinha para cada gestor ativo. Nunca lança erro. */
export async function avisar(texto: string, os: string | null, nivel: "normal" | "urgente" | "critico" = "urgente"): Promise<void> {
  try {
    const admin = clienteAdmin();
    const robo = await roboId(admin);
    if (!robo) return;
    const { data: gestores } = await admin.from("usuarios").select("id").eq("perfil", "gestor").eq("ativo", true);
    for (const g of gestores ?? []) {
      await admin.rpc("chavinha_aviso_robo", { p_robo: robo, p_para: g.id, p_texto: texto, p_nivel: nivel, p_os: os });
    }
  } catch {
    // aviso é melhor esforço
  }
}

// ───────────────────────── a revisão ─────────────────────────

export type ResultadoRevisao =
  | { ok: true; id: number; versao: number; cor: Cor; movida: boolean; avisos: string[] }
  | { ok: false; erro: string; id?: number };

const quandoManaus = (d = new Date()) => d.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

/**
 * Revisa uma OS: relê do Bling, calcula, pede o parecer à IA, gera o PDF, grava a linha nas
 * observações internas e, se a OS está em Orçada, move para Aguardando consultor.
 * Se a IA falhar: nada muda no Bling (a OS fica em Orçada) e o gestor é avisado.
 */
export async function revisarOs(blingId: number, opcoes: { origem: "auto" | "manual"; usuarioId?: string | null; erroAnterior?: number }): Promise<ResultadoRevisao> {
  const admin = clienteAdmin();
  const config = await lerConfigRevisao(admin);
  const { data: ult } = await admin.from("revisoes_ia").select("versao").eq("bling_id", blingId).order("versao", { ascending: false }).limit(1);
  const versao = Number(ult?.[0]?.versao ?? 0) + 1;
  const { data: linha, error: eIns } = await admin.from("revisoes_ia")
    .insert({ bling_id: blingId, versao, origem: opcoes.origem, pedido_por: opcoes.usuarioId ?? null }).select("id").single();
  if (eIns || !linha) return { ok: false, erro: eIns?.code === "23505" ? "Já há uma revisão desta OS em andamento." : `Não consegui registrar a revisão: ${eIns?.message ?? "?"}` };
  const id = Number(linha.id);
  const falhar = async (erro: string): Promise<ResultadoRevisao> => {
    await admin.from("revisoes_ia").update({ situacao: "erro", erro: erro.slice(0, 500), concluido_em: new Date().toISOString() }).eq("id", id);
    return { ok: false, erro, id };
  };

  let calculo: Calculo;
  try {
    const achou = await relerUmaOs(blingId);
    if (!achou) return falhar("O Bling não encontrou esta OS.");
    calculo = await calcularOs(admin, blingId);
  } catch (e) {
    return falhar(`Não consegui ler a OS: ${e instanceof Error ? e.message : e}`);
  }
  await admin.from("revisoes_ia").update({ numero: calculo.os.numero, calculo }).eq("id", id);
  // À parte: a coluna só existe depois do SQL do orçamento técnico (20270111010000).
  const { data: copia } = await admin.from("os_bling").select("bruto").eq("bling_id", blingId).maybeSingle();
  if (copia?.bruto) await admin.from("revisoes_ia").update({ impressao: impressao(canonicoDaOs(copia.bruto as OsDoBling)) }).eq("id", id);

  // Documento mestre do gestor: só quando ligado na tela IA. Falha ao ler = segue sem ele.
  const doc = config.documento_mestre ? (await lerDocumentoAtual().catch(() => ({ doc: null }))).doc : null;
  if (doc) await admin.from("revisoes_ia").update({ documento_versao: doc.versao }).eq("id", id);
  // Ensinar à IA: só ensinamentos validados (modelo desta OS ou regra geral). Falha = segue sem eles.
  const ensinamentos = calculo.os.garantia ? [] : await ensinamentosParaRevisao(admin, calculo.os.equipamento).catch(() => []);
  const r = await perguntarIA({
    tarefa: "revisao", instrucoes: instrucoesComEnsinamentos(instrucoesComDocumento(INSTRUCOES_REVISAO, doc), ensinamentos), texto: textoParaIA(calculo, semDadosPessoais),
    usuarioId: opcoes.usuarioId ?? null, padrao: IA_PADRAO,
  });
  const lidoBruto: Parecer | null = r.ok ? lerParecer(r.texto) : null;
  // Regras fixas sobre o parecer (garantia e código antigo com estoque não bloqueiam).
  const lido: Parecer | null = lidoBruto ? ajustarParecer(lidoBruto, calculo) : null;
  // Garantia: o pedido de confirmar a cobertura vem do sistema, sempre, antes do que a IA pediu.
  const parecer: Parecer | null = lido && calculo.confirmarFixos?.length
    ? { ...lido, confirmar: [...calculo.confirmarFixos, ...lido.confirmar.filter((x) => !/garantia/i.test(x))].slice(0, 8) }
    : lido;
  if (!parecer) {
    const erro = r.ok ? "A IA respondeu fora do formato combinado." : r.erro ?? "A IA não respondeu.";
    const res = await falhar(erro);
    await admin.from("revisoes_ia").update({ provedor: r.provedor, modelo: r.modelo, custo_usd: r.custoUSD }).eq("id", id);
    const tentativa = (opcoes.erroAnterior ?? 0) + 1;
    if (opcoes.origem === "auto" && (tentativa === 1 || tentativa >= TENTATIVAS)) {
      await avisar(
        tentativa >= TENTATIVAS
          ? `Revisão da IA da OS ${calculo.os.numero} falhou ${TENTATIVAS} vezes (${erro}). A OS continua em Orçada. Revise à mão na tela Consultor ou mude a situação no Bling.`
          : `Revisão da IA da OS ${calculo.os.numero} falhou (${erro}). A OS continua em Orçada; vou tentar de novo em 5 minutos.`,
        calculo.os.numero,
      );
    }
    return res;
  }

  const cor = piorCor(parecer.cor, calculo.corMinima);
  const avisos: string[] = [];
  const agora = new Date();
  let pdfCaminho: string | null = `${blingId}/v${versao}.pdf`;
  try {
    const pdf = await gerarPdfRevisao({ calculo, parecer, cor, versao, geradoEm: agora, modeloIA: r.modelo, limites: await lerLimitesRisco(admin).catch(() => undefined) });
    const { error } = await admin.storage.from(BUCKET).upload(pdfCaminho, pdf, { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(error.message);
  } catch (e) {
    pdfCaminho = null;
    avisos.push(`PDF não foi guardado: ${e instanceof Error ? e.message : e}`);
  }

  await admin.from("revisoes_ia").update({
    situacao: "ok", cor, erro_tecnico: parecer.erroTecnico, resumo: parecer.resumo, parecer, pdf_caminho: pdfCaminho,
    provedor: r.provedor, modelo: r.modelo, custo_usd: r.custoUSD, concluido_em: new Date().toISOString(),
  }).eq("id", id);

  // Observações internas do Bling.
  let obsErro: string | null = null;
  if (config.gravar_obs) {
    const linhaNova = linhaObs(cor, agora, linkRelatorio(blingId));
    obsErro = await gravarObs(blingId, (atual) => obsComRevisao(atual, linhaNova), linhaNova);
    if (obsErro) avisos.push(`Observação interna: ${obsErro}`);
    await admin.from("revisoes_ia").update({ obs_gravada: !obsErro, obs_erro: obsErro }).eq("id", id);
  }

  // Orçada → Aguardando consultor (mesmo com erro técnico, 1ª fase).
  let movida = false;
  if (config.mover) {
    try {
      const atual = await lerOsBling(blingId);
      const falta = (await lerOrc(admin, blingId).catch(() => null))?.pendencias ?? 0;
      if (falta) avisos.push(`A OS continua em Orçada: ${falta === 1 ? "falta resolver 1 peça pendente" : `faltam ${falta} pendências`} do orçamento técnico.`);
      else if (Number(atual.situacao?.id) === SITUACAO_ORCADA) {
        await mudarSituacao(blingId, SITUACAO_AGUARDANDO_CONSULTOR);
        movida = true;
        await admin.from("revisoes_ia").update({ movida_em: new Date().toISOString(), mover_erro: null }).eq("id", id);
      }
    } catch (e) {
      const erro = e instanceof Error ? e.message : "erro";
      avisos.push(`Não mudei a situação: ${erro}`);
      await admin.from("revisoes_ia").update({ mover_erro: erro.slice(0, 500) }).eq("id", id);
      if (opcoes.origem === "auto") {
        await avisar(`Revisão da IA da OS ${calculo.os.numero} pronta (${NOME_COR[cor]}), mas não consegui mudar para Aguardando consultor (${erro}). Mude à mão no Bling.`, calculo.os.numero);
      }
    }
  }
  await relerUmaOs(blingId).catch(() => false);
  return { ok: true, id, versao, cor, movida, avisos };
}

/** Rotina automática (de 5 em 5 min): revisa as OS que entraram em Orçada depois de ligar. */
export async function rodadaAutomatica(): Promise<string> {
  const admin = clienteAdmin();
  const config = await lerConfigRevisao(admin);
  if (!config.ligada || !config.desde) return "desligada";
  // Revisão que travou no meio (servidor caiu) vira erro e pode ser tentada de novo.
  await admin.from("revisoes_ia").update({ situacao: "erro", erro: "Interrompida (passou de 10 minutos).", concluido_em: new Date().toISOString() })
    .eq("situacao", "rodando").lt("criado_em", new Date(Date.now() - 10 * 60_000).toISOString());
  const { data, error } = await admin.rpc("revisao_ia_pendentes", { p_desde: config.desde, p_limite: 30 });
  if (error) return `erro: ${error.message}`;
  // Com peça sem cadastro ou sem preço, a OS espera em Orçada: a IA só revisa o orçamento completo.
  const { data: paradas } = await admin.from("orcamentos_tecnicos").select("bling_id").or("pendencias.gt.0,envio.neq.confirmado").limit(1000);
  const esperam = new Set((paradas ?? []).map((x) => Number(x.bling_id)));
  const inicio = Date.now();
  const feitas: string[] = [];
  for (const p of ((data ?? []) as { bling_id: number; erros: number }[]).filter((x) => !esperam.has(Number(x.bling_id))).slice(0, 5)) {
    if (Date.now() - inicio > 150_000) break; // deixa folga para a última terminar dentro do limite
    await esperarQuemSalva();
    const r = await revisarOs(Number(p.bling_id), { origem: "auto", erroAnterior: Number(p.erros) || 0 });
    feitas.push(r.ok ? `${p.bling_id}:${r.cor}${r.movida ? "→consultor" : ""}` : `${p.bling_id}:erro`);
  }
  return feitas.length ? feitas.join(", ") : "nada pendente";
}

// ───────────────────────── decisão do consultor ─────────────────────────

export type ResultadoDecisao = { ok: true; msg: string } | { ok: false; erro: string };

async function ultimaRevisao(admin: Admin, blingId: number) {
  const { data } = await admin.from("revisoes_ia").select("*").eq("bling_id", blingId).eq("situacao", "ok")
    .order("versao", { ascending: false }).limit(1).maybeSingle();
  return data as { id: number; versao: number; numero: string | null; cor: Cor | null; impressao?: string | null } | null;
}

type Usuario = { id: string; nome: string; perfil?: string };

/**
 * Justificativa do REPROVADO gravada na revisão. colunaOk = false quando o SQL da trava
 * (20261217040000) ainda não rodou: aí o REPROVADO fica travado e a tela avisa.
 */
async function lerJustificativa(admin: Admin, revId: number): Promise<{ colunaOk: boolean; j: Justificativa | null }> {
  const { data, error } = await admin.from("revisoes_ia").select("justificativa").eq("id", revId).maybeSingle();
  if (error) return { colunaOk: false, j: null };
  return { colunaOk: true, j: (data?.justificativa as Justificativa | null) ?? null };
}

const SEM_SQL_TRAVA = "Falta rodar o SQL da trava do REPROVADO (20261217040000) no Supabase. Até lá, REPROVADO não é liberado pelo sistema.";

/**
 * Registra a autorização e só então muda a situação: o robô do Make pode ver a OS no mesmo segundo. Se a mudança
 * falhar, a autorização cai. Sem a proteção ligada, não registrar não impede de liberar (é como era antes).
 */
async function liberarComAutorizacao(blingId: number, protegida: boolean, revisaoId: number | null, usuario: Usuario): Promise<void> {
  const lida = (await lerOsBling(blingId)) as OsDoBling;
  if (Number(lida.situacao?.id) !== SITUACAO_AGUARDANDO_CONSULTOR) throw new Error("A OS mudou de situação no Bling agora. Atualize a tela.");
  try { await autorizar(blingId, lida, revisaoId, usuario); } catch (e) { if (protegida) throw e; }
  try { await mudarSituacao(blingId, SITUACAO_LIBERADO_NEGOCIACAO); } catch (e) {
    // Resposta que se perdeu: se o Bling mudou mesmo assim, a liberação vale.
    const mudou = await lerOsBling(blingId).then((o) => Number(o.situacao?.id) === SITUACAO_LIBERADO_NEGOCIACAO).catch(() => false);
    if (!mudou) { await anular(blingId, "A mudança para Liberado para negociação não foi confirmada."); throw e; }
  }
}
const SO_CONSULTOR = "Só o gestor e o consultor liberam para negociação.";

/** Liberar: Aguardando consultor → Liberado para negociação (o Make manda o orçamento ao cliente). */
export async function liberarOs(blingId: number, usuario: Usuario, motivoGestor = ""): Promise<ResultadoDecisao> {
  const admin = clienteAdmin();
  try {
    const configOrc = await lerConfigOrc(admin);
    if (!podeLiberarOrc(configOrc, usuario)) return { ok: false, erro: SO_CONSULTOR };
    const rev = await ultimaRevisao(admin, blingId);
    // Trava do REPROVADO (Marcus, 17/12): só com justificativa ponto a ponto avaliada pela IA.
    let just: Justificativa | null = null;
    if (rev?.cor === "vermelho") {
      const lido = await lerJustificativa(admin, rev.id);
      if (!lido.colunaOk) return { ok: false, erro: SEM_SQL_TRAVA };
      just = lido.j;
      // Gestor pode liberar sem justificar ponto a ponto, com um motivo curto (gestor, 22/12/2026).
      const direto = !just && usuario.perfil === "gestor";
      if (direto && motivoGestor.trim().length < MIN_MOTIVO_GESTOR) return { ok: false, erro: "Escreva o motivo da liberação (vai nas observações da OS)." };
      const regra = direto ? { pode: true } : podeLiberar(rev.cor, just, usuario.perfil ?? "");
      if (!regra.pode) return { ok: false, erro: (regra as { motivo?: string }).motivo ?? "REPROVADO travado." };
    }
    const os = await lerOsBling(blingId);
    if (Number(os.situacao?.id) !== SITUACAO_AGUARDANDO_CONSULTOR) {
      await relerUmaOs(blingId).catch(() => false);
      return { ok: false, erro: "A OS não está mais em Aguardando consultor no Bling (alguém já mudou). Atualizei a tela." };
    }
    // Pendência, rascunho, soma errada ou mudança depois da revisão: a proposta não sai.
    const tecnico = await lerOrc(admin, blingId).catch((e) => { if (configOrc.protecao) throw e; return null; });
    if (configOrc.protecao || tecnico) {
      const bloqueios = await bloqueiosDaLiberacao(blingId, os as OsDoBling, rev && { impressao: rev.impressao ?? null });
      if (bloqueios.length) return { ok: false, erro: `Ainda não dá para liberar. ${bloqueios.join(" ")}` };
    }
    const peloGestor = usuario.perfil === "gestor";
    let obsErro: string | null = null;
    if (rev?.cor === "vermelho" && just) {
      // A marca vai para a OS antes de mudar a situação: se não gravar, não libera.
      const linha = linhaLiberadaComJustificativa(usuario.nome, quandoManaus(), just, peloGestor);
      obsErro = await gravarObs(blingId, (atual) => (atual.trim() ? `${atual.replace(/\s+$/, "")}\n${linha}` : linha), linha);
      if (obsErro) return { ok: false, erro: `Não consegui gravar a justificativa na OS (${obsErro}). Nada foi mandado ao cliente.` };
    }
    if (rev?.cor === "vermelho" && !just && peloGestor) {
      const linha = linhaLiberadaPeloGestor(usuario.nome, quandoManaus(), motivoGestor);
      obsErro = await gravarObs(blingId, (atual) => (atual.trim() ? `${atual.replace(/\s+$/, "")}\n${linha}` : linha), linha);
      if (obsErro) return { ok: false, erro: `Não consegui gravar o motivo na OS (${obsErro}). Nada foi mandado ao cliente.` };
    }
    await liberarComAutorizacao(blingId, configOrc.protecao, rev?.id ?? null, usuario);
    if (rev) {
      await admin.from("revisoes_ia").update({
        decisao: "liberada", decidido_por: usuario.id, decidido_em: new Date().toISOString(), decisao_erro: null,
        ...(rev.cor === "vermelho" ? { decisao_motivo: just ? `REPROVADO liberado com justificativa (${just.resultado === "aceita" ? "IA aceitou" : "pelo gestor"})` : `REPROVADO liberado pelo gestor sem justificativa: ${motivoGestor.trim().slice(0, 300)}` } : {}),
      }).eq("id", rev.id);
    }
    if (rev?.cor === "vermelho" && !peloGestor) {
      await avisar(`OS ${os.numero ?? blingId} (REPROVADO) foi liberada ao cliente por ${usuario.nome.split(" ")[0]}, com justificativa aceita pela IA. Confira: ${linkRelatorio(blingId)}`, os.numero == null ? null : String(os.numero), "normal");
    }
    await relerUmaOs(blingId).catch(() => false);
    return { ok: true, msg: `OS ${os.numero ?? blingId} liberada para negociação: o robô do Make manda o orçamento ao cliente.` };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "erro" };
  }
}

/**
 * Justificar um REPROVADO: o consultor escreve uma justificativa para cada ponto bloqueado, a IA
 * avalia cada uma e o resultado fica gravado na revisão. Não muda nada no Bling. Avisa o gestor.
 */
/** Relê a OS no Bling e diz se total ou peças (código e quantidade) mudaram desde o cálculo guardado. */
async function osMudouNoBling(admin: Admin, blingId: number, calculo: Calculo): Promise<boolean> {
  const achou = await relerUmaOs(blingId).catch(() => false);
  if (!achou) return false;
  const { data: os } = await admin.from("os_bling").select("total").eq("bling_id", blingId).maybeSingle<{ total: number | string | null }>();
  const { data: itens } = await admin.from("os_bling_itens").select("codigo, quantidade").eq("os_bling_id", blingId).eq("tipo", "peca");
  const assinatura = (lista: { codigo: string | null; quantidade: number | string | null }[]) =>
    lista.map((x) => `${String(x.codigo ?? "").trim().toUpperCase()}x${Number(x.quantidade) || 0}`).sort().join(",");
  const totalMudou = Math.abs((Number(os?.total ?? 0) || 0) - (Number(calculo.os.total) || 0)) > 0.009;
  return totalMudou || assinatura((itens ?? []) as ItemCopia[]) !== assinatura(calculo.pecas);
}

export async function justificarOs(blingId: number, respostas: string[], usuario: Usuario): Promise<ResultadoDecisao & { resultado?: Justificativa["resultado"] }> {
  const admin = clienteAdmin();
  const rev = await ultimaRevisao(admin, blingId);
  if (!rev || rev.cor !== "vermelho") return { ok: false, erro: "Esta OS não está REPROVADA: não precisa de justificativa." };
  const lido = await lerJustificativa(admin, rev.id);
  if (!lido.colunaOk) return { ok: false, erro: SEM_SQL_TRAVA };
  const { data } = await admin.from("revisoes_ia").select("calculo, parecer").eq("id", rev.id).maybeSingle();
  const calculo = (data?.calculo as Calculo | null) ?? null;
  const pontos = pontosBloqueio((data?.parecer as Parecer | null) ?? null);
  const limpas = pontos.map((_, i) => String(respostas[i] ?? "").replace(/\s+/g, " ").trim().slice(0, 600));
  const faltando = limpas.findIndex((r) => r.length < MIN_JUSTIFICATIVA);
  if (faltando >= 0) return { ok: false, erro: `Justifique o ponto ${faltando + 1} (pelo menos ${MIN_JUSTIFICATIVA} letras). Cada ponto precisa da sua explicação.` };

  // A justificativa é avaliada sobre a revisão guardada. Se a OS mudou no Bling depois dela
  // (ex.: valores zerados para garantia, peça trocada), revisa de novo com os dados atuais.
  if (calculo && await osMudouNoBling(admin, blingId, calculo)) {
    const nova = await revisarOs(blingId, { origem: "manual", usuarioId: usuario.id });
    return nova.ok
      ? { ok: true, msg: "A OS mudou no Bling depois da revisão. Fiz uma revisão nova com os valores atuais: confira o resultado." }
      : { ok: false, erro: `A OS mudou no Bling e a revisão nova falhou: ${nova.erro ?? "erro"}. Tente "Revisar de novo".` };
  }

  const itensBase = pontos.map((ponto, i) => ({ ponto, resposta: limpas[i] }));
  const r = await perguntarIA({
    tarefa: "revisao", instrucoes: INSTRUCOES_JUSTIFICATIVA,
    texto: textoJustificativa(calculo ? textoParaIA(calculo, semDadosPessoais) : "(dados da OS indisponíveis)", itensBase),
    usuarioId: usuario.id, padrao: IA_PADRAO,
  });
  const av = r.ok ? lerAvaliacao(r.texto, pontos.length) : null;
  const just: Justificativa = {
    itens: itensBase.map((it, i) => ({ ...it, procede: av ? av[i].procede : null, comentario: av ? av[i].comentario : "" })),
    por: { id: usuario.id, nome: usuario.nome },
    em: new Date().toISOString(),
    resultado: resultadoDaAvaliacao(av),
    modelo: r.modelo ?? null,
    custoUSD: r.custoUSD ?? null,
    erroIA: av ? null : r.ok ? "A IA respondeu fora do formato." : r.erro ?? "A IA não respondeu.",
  };
  const { error } = await admin.from("revisoes_ia").update({ justificativa: just }).eq("id", rev.id);
  if (error) return { ok: false, erro: `Não consegui guardar a justificativa: ${error.message}` };
  await refazerPdfComJustificativa(admin, rev.id, just);

  const numero = rev.numero ?? String(blingId);
  const quem = usuario.nome.split(" ")[0];
  const naoProcede = just.itens.filter((x) => x.procede === false).length;
  if (just.resultado === "aceita") {
    if (usuario.perfil !== "gestor") await avisar(`OS ${numero} (REPROVADO): ${quem} justificou ponto a ponto e a IA aceitou. O consultor pode liberar. ${linkRelatorio(blingId)}`, numero, "normal");
    return { ok: true, resultado: just.resultado, msg: "A IA aceitou todas as justificativas. Já pode liberar." };
  }
  if (usuario.perfil !== "gestor") {
    await avisar(
      just.resultado === "sem_ia"
        ? `OS ${numero} (REPROVADO): ${quem} justificou, mas a IA não conseguiu avaliar. Só você pode liberar. ${linkRelatorio(blingId)}`
        : `OS ${numero} (REPROVADO): ${quem} justificou, mas a IA não aceitou ${naoProcede} de ${just.itens.length} pontos. Só você pode liberar. ${linkRelatorio(blingId)}`,
      numero, "urgente",
    );
  }
  return {
    ok: true, resultado: just.resultado,
    msg: just.resultado === "sem_ia"
      ? `A IA não conseguiu avaliar (${just.erroIA}). ${usuario.perfil === "gestor" ? "Como gestor, você pode liberar." : "Só o gestor pode liberar; ele foi avisado."}`
      : `A IA não aceitou ${naoProcede} de ${just.itens.length} pontos. ${usuario.perfil === "gestor" ? "Como gestor, você pode liberar mesmo assim." : "Só o gestor pode liberar; ele foi avisado."}`,
  };
}

/** Regrava o PDF da revisão (mesmo arquivo) já com a justificativa e a avaliação da IA. Melhor esforço. */
async function refazerPdfComJustificativa(admin: Admin, revId: number, just: Justificativa): Promise<void> {
  try {
    const { data } = await admin.from("revisoes_ia").select("bling_id, versao, cor, calculo, parecer, modelo, concluido_em, pdf_caminho").eq("id", revId).maybeSingle();
    if (!data?.calculo || !data.cor) return;
    const caminho = (data.pdf_caminho as string | null) ?? `${data.bling_id}/v${data.versao}.pdf`;
    const pdf = await gerarPdfRevisao({
      calculo: data.calculo as Calculo, parecer: (data.parecer as Parecer | null) ?? null, cor: data.cor as Cor, versao: Number(data.versao),
      geradoEm: data.concluido_em ? new Date(String(data.concluido_em)) : new Date(), modeloIA: (data.modelo as string | null) ?? null, justificativa: just,
      limites: await lerLimitesRisco(admin).catch(() => undefined),
    });
    const { error } = await admin.storage.from(BUCKET).upload(caminho, pdf, { contentType: "application/pdf", upsert: true });
    if (!error && !data.pdf_caminho) await admin.from("revisoes_ia").update({ pdf_caminho: caminho }).eq("id", revId);
  } catch {
    // o PDF antigo continua valendo
  }
}

export type Trava = { cor: Cor; pontos: string[]; just: Justificativa | null; colunaOk: boolean; corrigir: string[] };

/** Trava do REPROVADO das OS (última revisão boa de cada uma). Só entram as vermelhas. */
export async function travasDasOs(ids: number[]): Promise<Map<number, Trava>> {
  const mapa = new Map<number, Trava>();
  if (!ids.length) return mapa;
  const admin = clienteAdmin();
  for (let i = 0; i < ids.length; i += 200) {
    const lote = ids.slice(i, i + 200);
    let colunaOk = true;
    let r = await admin.from("revisoes_ia").select("id, bling_id, versao, cor, parecer, justificativa").eq("situacao", "ok").in("bling_id", lote).order("versao", { ascending: true });
    if (r.error) {
      colunaOk = false;
      r = await admin.from("revisoes_ia").select("id, bling_id, versao, cor, parecer").eq("situacao", "ok").in("bling_id", lote).order("versao", { ascending: true }) as typeof r;
    }
    const ultima = new Map<number, { cor: Cor | null; parecer: Parecer | null; justificativa?: Justificativa | null }>();
    for (const x of (r.data ?? []) as { bling_id: number; cor: Cor | null; parecer: Parecer | null; justificativa?: Justificativa | null }[]) ultima.set(Number(x.bling_id), x);
    for (const [id, x] of ultima) {
      if (x.cor !== "vermelho") continue;
      mapa.set(id, { cor: x.cor, pontos: pontosBloqueio(x.parecer), just: x.justificativa ?? null, colunaOk, corrigir: (x.parecer?.bloqueia ?? []).filter(Boolean) });
    }
  }
  return mapa;
}

export type Cabecalho = { cliente: string | null; celular: string | null; kommo: string | null; entrada: string | null };

/** Cabeçalho do relatório: cliente, contato e Kommo (só para a tela; nada disso vai à IA). */
export async function cabecalhoDaOs(blingId: number): Promise<Cabecalho> {
  const admin = clienteAdmin();
  const { data: os } = await admin.from("os_bling").select("contato_bling_id, data").eq("bling_id", blingId).maybeSingle();
  const vazio: Cabecalho = { cliente: null, celular: null, kommo: null, entrada: (os?.data as string | null) ?? null };
  const contato = Number(os?.contato_bling_id);
  if (!contato) return vazio;
  const { data: cli } = await admin.from("clientes").select("id, nome, celular, kommo_contato_id").eq("bling_contato_id", contato).maybeSingle();
  if (cli) {
    return { ...vazio, cliente: String(cli.nome ?? "") || null, celular: (cli.celular as string | null) ?? null, kommo: linkKommoDoCliente({ id: String(cli.id), kommo_contato_id: cli.kommo_contato_id as number | null, celular: cli.celular as string | null }) };
  }
  const { data: cb } = await admin.from("contatos_bling").select("nome, celular, telefone").eq("bling_id", contato).maybeSingle();
  if (!cb) return vazio;
  const cel = (cb.celular as string | null) || (cb.telefone as string | null) || null;
  return { ...vazio, cliente: String(cb.nome ?? "") || null, celular: cel, kommo: linkKommoDoCliente({ celular: cel }) };
}

/** Devolver: volta para o técnico (situação configurada, padrão "Em aberto") e anota o motivo na OS. */
export async function devolverOs(blingId: number, motivo: string, usuario: { id: string; nome: string }): Promise<ResultadoDecisao> {
  const admin = clienteAdmin();
  const texto = motivo.replace(/\s+/g, " ").trim().slice(0, 300);
  if (texto.length < 3) return { ok: false, erro: "Escreva o motivo (o técnico vai ler no Bling)." };
  try {
    const config = await lerConfigRevisao(admin);
    const alvo = (await situacoesOs()).find((s) => s.nome.trim().toLowerCase() === config.devolver_para.toLowerCase());
    if (!alvo) return { ok: false, erro: `Não achei a situação "${config.devolver_para}" no Bling.` };
    const os = await lerOsBling(blingId);
    if (Number(os.situacao?.id) !== SITUACAO_AGUARDANDO_CONSULTOR) {
      await relerUmaOs(blingId).catch(() => false);
      return { ok: false, erro: "A OS não está mais em Aguardando consultor no Bling (alguém já mudou). Atualizei a tela." };
    }
    const linha = `DEVOLVIDA AO TÉCNICO ${quandoManaus()} (${usuario.nome.split(" ")[0]}): ${texto}`;
    const obsErro = await gravarObs(blingId, (atual) => (atual.trim() ? `${atual.replace(/\s+$/, "")}\n${linha}` : linha), linha);
    try {
      await mudarSituacao(blingId, alvo.id);
    } catch (e) {
      return { ok: false, erro: `O Bling não deixou voltar para "${alvo.nome}" (${e instanceof Error ? e.message : e}). Mude à mão no Bling.` };
    }
    const rev = await ultimaRevisao(admin, blingId);
    if (rev) await admin.from("revisoes_ia").update({ decisao: "devolvida", decisao_motivo: texto, decidido_por: usuario.id, decidido_em: new Date().toISOString(), decisao_erro: obsErro }).eq("id", rev.id);
    await relerUmaOs(blingId).catch(() => false);
    return { ok: true, msg: `OS ${os.numero ?? blingId} devolvida ao técnico (${alvo.nome}).${obsErro ? ` O motivo não entrou nas observações internas: ${obsErro}` : " O motivo está nas observações internas."}` };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "erro" };
  }
}

/**
 * Não vale a pena (conserto inviável): grava "CONSERTO INVIAVEL: motivo" (e "MAQUINA NOVA: ..." quando a
 * revisão achou uma igual no Bling) nas observações internas e libera para negociação. O robô de
 * Orçamento do Make vê a marca e manda o aviso de conserto inviável (com a taxa de análise) no lugar do
 * orçamento, e leva a OS para Aguardando aprovação (no Painel: Manutenção inviável). Sucata só depois de falar com o cliente.
 */
export async function inviavelOs(blingId: number, motivo: string, usuario: Usuario): Promise<ResultadoDecisao> {
  const admin = clienteAdmin();
  const texto = limparLinhaObs(motivo).slice(0, 200);
  if (texto.length < 3) return { ok: false, erro: "Escolha ou escreva o motivo (vai na mensagem ao cliente)." };
  try {
    const config = await lerConfigRevisao(admin);
    const configOrc = await lerConfigOrc(admin);
    if (!podeLiberarOrc(configOrc, usuario)) return { ok: false, erro: SO_CONSULTOR };
    if (!config.inviavel) return { ok: false, erro: "O robô do Make ainda não está pronto para o aviso de conserto inviável." };
    const os = await lerOsBling(blingId);
    if (Number(os.situacao?.id) !== SITUACAO_AGUARDANDO_CONSULTOR) {
      await relerUmaOs(blingId).catch(() => false);
      return { ok: false, erro: "A OS não está mais em Aguardando consultor no Bling (alguém já mudou). Atualizei a tela." };
    }
    const rev = await ultimaRevisao(admin, blingId);
    let nova: MaquinaNova | null = null;
    if (rev) {
      const { data } = await admin.from("revisoes_ia").select("calculo").eq("id", rev.id).maybeSingle();
      nova = (data?.calculo as Calculo | null)?.maquinaNova ?? null;
    }
    const linhas = linhasInviavel(texto, nova);
    const obsErro = await gravarObs(blingId, (atual) => obsComInviavel(atual, linhas), linhas[0]);
    if (obsErro) return { ok: false, erro: `Não consegui gravar o motivo na OS (${obsErro}). Nada foi mandado ao cliente.` };
    await liberarComAutorizacao(blingId, configOrc.protecao, rev?.id ?? null, usuario);
    if (rev) await admin.from("revisoes_ia").update({ decisao: "liberada", decisao_motivo: `CONSERTO INVIÁVEL: ${texto}`, decidido_por: usuario.id, decidido_em: new Date().toISOString(), decisao_erro: null }).eq("id", rev.id);
    await relerUmaOs(blingId).catch(() => false);
    return { ok: true, msg: `OS ${os.numero ?? blingId}: o robô do Make avisa o cliente que a manutenção é inviável (com a taxa de análise). No Painel ela aparece em Manutenção inviável.` };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "erro" };
  }
}

// ───────────────────────── leitura para as telas ─────────────────────────

export type RevisaoResumo = {
  id: number; bling_id: number; numero: string | null; versao: number; origem: string; situacao: string; cor: Cor | null;
  erro_tecnico: boolean | null; resumo: string | null; erro: string | null; pdf_caminho: string | null; modelo: string | null;
  custo_usd: number | null; obs_gravada: boolean; obs_erro: string | null; movida_em: string | null; mover_erro: string | null;
  decisao: string | null; decisao_motivo: string | null; decidido_em: string | null; criado_em: string;
  documento_versao?: number | null;
};
const COLS = "id, bling_id, numero, versao, origem, situacao, cor, erro_tecnico, resumo, erro, pdf_caminho, modelo, custo_usd, obs_gravada, obs_erro, movida_em, mover_erro, decisao, decisao_motivo, decidido_em, criado_em, documento_versao";

export async function revisoesDaOs(blingId: number): Promise<RevisaoResumo[]> {
  const { data } = await clienteAdmin().from("revisoes_ia").select(COLS).eq("bling_id", blingId).order("versao", { ascending: false }).limit(30);
  return (data ?? []) as RevisaoResumo[];
}

export async function revisaoCompleta(id: number): Promise<(RevisaoResumo & { calculo: Calculo | null; parecer: Parecer | null }) | null> {
  const { data } = await clienteAdmin().from("revisoes_ia").select(`${COLS}, calculo, parecer`).eq("id", id).maybeSingle();
  return (data as (RevisaoResumo & { calculo: Calculo | null; parecer: Parecer | null }) | null) ?? null;
}

/** Última revisão boa de cada OS da lista (cor para o Painel). */
export async function coresDasOs(ids: number[]): Promise<Map<number, Cor>> {
  const mapa = new Map<number, Cor>();
  if (!ids.length) return mapa;
  const admin = clienteAdmin();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await admin.from("revisoes_ia").select("bling_id, versao, cor").eq("situacao", "ok").in("bling_id", ids.slice(i, i + 300)).order("versao", { ascending: true });
    if (error) return mapa;
    for (const r of data ?? []) if (r.cor) mapa.set(Number(r.bling_id), r.cor as Cor);
  }
  return mapa;
}

export async function baixarPdf(caminho: string): Promise<Uint8Array | null> {
  const { data, error } = await clienteAdmin().storage.from(BUCKET).download(caminho);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

/** "O que corrigir" e selo de garantia de cada OS da fila (última revisão boa), para o balão abrir direto da fila. */
export async function corrigirDasOs(ids: number[]): Promise<Map<number, { itens: string[]; garantia: string | null }>> {
  const mapa = new Map<number, { itens: string[]; garantia: string | null }>();
  if (!ids.length) return mapa;
  const admin = clienteAdmin();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await admin.from("revisoes_ia")
      .select("bling_id, versao, bloqueia:parecer->bloqueia, os:calculo->os, pecas:calculo->pecas, servicos:calculo->servicos")
      .eq("situacao", "ok").in("bling_id", ids.slice(i, i + 100)).order("versao", { ascending: true });
    for (const x of (data ?? []) as unknown as { bling_id: number; bloqueia: string[] | null; os: Calculo["os"] | null; pecas: Calculo["pecas"] | null; servicos: Calculo["servicos"] | null }[]) {
      const k = x.os && x.pecas && x.servicos ? { os: x.os, pecas: x.pecas, servicos: x.servicos } : null;
      mapa.set(Number(x.bling_id), { itens: oQueCorrigir({ bloqueia: x.bloqueia ?? [] }, k), garantia: seloGarantia(x.os) });
    }
  }
  return mapa;
}
