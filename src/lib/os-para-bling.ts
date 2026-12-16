// Monta a OS que vai ao Bling a partir da entrada feita no balcão (pedaço 5).
// Sem acesso a banco nem rede: só transforma dados, para poder testar
// (testes/os-para-bling.mts) e para mostrar a PRÉVIA ao gestor antes de gravar.
//
// Regras do gestor (spec da recepção v0.12 e decisões de 06/12/2026):
// * a OS nasce "Em aberto" no Bling; o número é o do Bling (não mandamos número);
// * identidade = ID interno (ATD) + ID da OS no Bling;
// * CPF/CNPJ opcional: só o contato (já ligado ao Bling) vai na OS;
// * "Data prevista" fica em branco (é o compromisso de retirada combinado depois).
// O texto do equipamento segue o padrão das OS da loja: TIPO MODELO TENSÃO MARCA
// (ex.: "MARTELETE HR2470 220V MAKITA"). A 1ª linha vai na etiqueta do Make.

import { ACESSORIOS, type Acessorio } from "./atendimento.ts";

export type EntradaParaBling = {
  codigo: string;
  tipoAtendimento: "normal" | "retorno" | "garantia_fabricante";
  data: string; // aaaa-mm-dd (dia da entrada, Manaus)
  cliente: { nome: string; blingContatoId: number | null };
  maquina: { tipo: string; marca: string; modelo: string; tensao: string; numeroSerie: string | null };
  defeitosRapidos: string[];
  defeitoRelatado: string | null;
  condicao: string[];
  condicaoObs: string | null;
  acessorios: Acessorio[];
  acessoriosNenhum: boolean;
  acessoriosObs: string | null;
  pedidosCliente: string | null;
  servicoBlingId: number | null;
  servicoDescricao: string | null;
  valorServico: number | null;
  taxaAnalise: number | null;
  taxaDispensada: boolean;
  osAnteriorNumero: string | null;
  garantiaFabricante: string | null;
  garantiaLinha: string | null;
  notaFiscal: string | null;
  /** Vendedor do Bling (obrigatório na OS do Bling). */
  vendedorBlingId: number | null;
  /** Marca de teste nas observações internas (protocolo de teste na conta real). */
  teste: boolean;
};

/**
 * Vendedores do Bling com ID conferido (16/12/2026, pela lista de vendedores e
 * pelas OS já lançadas). O app não tem escopo de vendedores, então a lista é fixa.
 */
export const VENDEDORES_BLING: { id: number; nome: string }[] = [
  { id: 14125501495, nome: "Marcus Cesar Franchini Olympio" },
  { id: 14131686065, nome: "Jose Oliveira Santos Neto" },
];

export type CorpoOsBling = {
  numero?: string;
  data: string;
  vendedor: { id: number };
  contato: { id: number };
  equipamento: string;
  numeroSerieEquipamento?: string;
  descricaoProblema: string;
  observacoes: string;
  observacoesInternas: string;
  // Serviço no Bling usa "horas" (não "quantidade"): sem horas o total fica R$ 0,00 (visto na OS 95032, 16/12/2026).
  servicos: { produto: { id: number }; horas: number; valorUnitario: number }[];
};

export const MARCA_TESTE = "OS DE TESTE DO SISTEMA NOVO - CANCELAR";

const limpo = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

export function textoEquipamento(m: EntradaParaBling["maquina"]): string {
  const tensao = m.tensao === "bateria" ? "BATERIA" : m.tensao === "outra" ? "" : m.tensao.toUpperCase();
  return [m.tipo, m.modelo, tensao, m.marca].map(limpo).filter(Boolean).join(" ").toUpperCase().slice(0, 120);
}

export function textoAcessorios(e: Pick<EntradaParaBling, "acessorios" | "acessoriosNenhum" | "acessoriosObs">): string {
  if (e.acessoriosNenhum && e.acessorios.length === 0) return "Nenhum acessório";
  const nomes = e.acessorios.map((a) => {
    if (a.item === "outro") return limpo(a.texto);
    const rot = ACESSORIOS.find((x) => x.valor === a.item)?.rotulo ?? a.item;
    return a.qtd && a.qtd > 1 ? `${rot} (${a.qtd})` : rot;
  }).filter(Boolean);
  const obs = limpo(e.acessoriosObs);
  return [nomes.join(", "), obs].filter(Boolean).join(". ");
}

/** O que falta para poder gravar (o gestor vê na prévia). Vazio = pode gravar. */
export function faltasParaBling(e: EntradaParaBling): string[] {
  const f: string[] = [];
  if (!e.cliente.blingContatoId) f.push("o cliente ainda não está ligado a um contato do Bling (use \"Trazer do Bling\" na busca)");
  if (!e.servicoBlingId) f.push("o serviço de mão de obra não é da tabela do Bling");
  if (e.valorServico === null) f.push("valor do serviço");
  if (!textoEquipamento(e.maquina)) f.push("dados da máquina");
  if (!e.vendedorBlingId) f.push("vendedor do Bling");
  return f;
}

export function montarCorpoOs(e: EntradaParaBling): CorpoOsBling {
  const faltas = faltasParaBling(e);
  if (faltas.length) throw new Error(`Falta: ${faltas.join("; ")}`);

  // 1ª linha = defeito (o robô de orçamento do Make usa a 1ª linha como "Defeito").
  const defeito = [e.defeitosRapidos.join(", "), limpo(e.defeitoRelatado)].filter(Boolean).join(". ");
  const linhasProblema = [defeito || "Defeito não informado"];
  // Só em garantia de fabricante aparece a palavra "garantia" (o Make decide por ela).
  if (e.tipoAtendimento === "garantia_fabricante" && e.garantiaFabricante) {
    const linha = e.garantiaLinha ? ` (linha ${e.garantiaLinha})` : "";
    linhasProblema.push(`GARANTIA ${e.garantiaFabricante.toUpperCase()}${linha}${e.notaFiscal ? ` - NF ${limpo(e.notaFiscal)}` : ""}`);
  }
  if (e.tipoAtendimento === "retorno" && e.osAnteriorNumero) {
    linhasProblema.push(`Retorno de serviço da OS ${limpo(e.osAnteriorNumero)}`);
  }

  const condicao = [e.condicao.join(", "), limpo(e.condicaoObs)].filter(Boolean).join(". ");
  const observacoes = [
    `Acessórios: ${textoAcessorios(e) || "não informado"}`,
    condicao ? `Condição na entrada: ${condicao}` : "",
    limpo(e.pedidosCliente) ? `Pedido do cliente: ${limpo(e.pedidosCliente)}` : "",
  ].filter(Boolean).join("\n");

  const taxa = e.taxaDispensada ? "taxa de análise dispensada" : e.taxaAnalise ? `taxa de análise informada R$ ${e.taxaAnalise.toFixed(2).replace(".", ",")}` : "";
  const internas = [
    e.teste ? MARCA_TESTE : "",
    `Entrada pelo Sistema de OS (${e.codigo})${taxa ? `; ${taxa}` : ""}`,
  ].filter(Boolean).join("\n");

  const corpo: CorpoOsBling = {
    data: e.data,
    vendedor: { id: e.vendedorBlingId! },
    contato: { id: e.cliente.blingContatoId! },
    equipamento: textoEquipamento(e.maquina),
    descricaoProblema: linhasProblema.join("\n"),
    observacoes,
    observacoesInternas: internas,
    servicos: [{ produto: { id: e.servicoBlingId! }, horas: 1, valorUnitario: e.valorServico! }],
  };
  const serie = limpo(e.maquina.numeroSerie);
  if (serie) corpo.numeroSerieEquipamento = serie;
  return corpo;
}

/**
 * Próximo número de OS livre: o Bling (API) não numera sozinho e recusa número
 * repetido. Pega o maior número conhecido + 1 e pula os que já existem.
 */
export function proximoNumeroLivre(maiorConhecido: number, ocupados: Set<number>): number {
  let n = maiorConhecido + 1;
  while (ocupados.has(n)) n++;
  return n;
}

/** Cliente de teste (protocolo de teste na conta real): nome tem "TESTE BSH". */
export function ehClienteTeste(nome: string): boolean {
  return /TESTE\s*BSH/i.test(nome.normalize("NFD").replace(/[̀-ͯ]/g, ""));
}

/** Limite do protocolo de teste: no máximo 3 OS gravadas na conta real. */
export const LIMITE_OS_TESTE = 3;
