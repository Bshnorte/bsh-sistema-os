// Padronização do nome das máquinas antigas que ainda estão na loja
// (Hunter, pedaço 2; spec v0.8 aprovada pelo gestor em 09/12/2026).
// Nome padrão = Função + Modelo + Tensão + Marca (ex.: Martelete GBH 2-24 D 220V Bosch).
// Aqui só se SUGERE; o gestor confere, corrige e aplica. Nada vai ao Bling.

import { lerServico, type MaquinaDoCatalogo } from "./catalogo-maquinas.ts";
import { grupoDaMaquina } from "./atendimento.ts";

/**
 * Situações do Bling em que a máquina ainda está na loja, na ordem de
 * prioridade de doadora do Hunter (gestor, 09/12): 1 a 4 prioritárias,
 * 5 sem prioridade, 6 por último. "Finalizada sem conserto" já saiu da loja.
 */
export const SITUACOES_NA_LOJA: { prioridade: number; rotulo: string; re: RegExp }[] = [
  { prioridade: 1, rotulo: "Montar equipamento", re: /(montar|consertar) (o )?equipamento/ },
  { prioridade: 2, rotulo: "Orçada", re: /^orcad[ao]s?$|liberad[ao] (para|p\/) negocia|^aguardando consultor$/ },
  { prioridade: 3, rotulo: "Remontado sem conserto", re: /remontad/ },
  { prioridade: 4, rotulo: "Não aprovada", re: /nao aprovad/ },
  { prioridade: 5, rotulo: "Aguardando aprovação", re: /aguardando aprovac/ },
  { prioridade: 6, rotulo: "Sucata e teste", re: /^(sucata|teste)$/ },
];

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Situação comparada sem acento, maiúscula nem espaço sobrando ("Montar equipamento" = "montar  equipamento"). */
export const chaveSituacao = (situacao: string) => semAcento(situacao).toLowerCase().replace(/\s+/g, " ").trim();

/** Filtro largo no banco (o fino é prioridadeNaLoja): só nomes de situação que podem ser "na loja". */
export const FILTRO_SITUACAO_NA_LOJA = [
  "situacao_nome.ilike.*equipamento*",
  "situacao_nome.ilike.or*ad*",
  "situacao_nome.ilike.*remontad*",
  "situacao_nome.ilike.*aprova*",
  "situacao_nome.ilike.*negocia*",
  "situacao_nome.ilike.*consultor*",
  "situacao_nome.ilike.sucata",
  "situacao_nome.ilike.teste",
].join(",");

/** Prioridade da situação (1 a 6) se a máquina está na loja; null se não está. */
export function prioridadeNaLoja(situacao: string | null | undefined): number | null {
  const t = chaveSituacao(String(situacao ?? ""));
  if (!t) return null;
  return SITUACOES_NA_LOJA.find((s) => s.re.test(t))?.prioridade ?? null;
}

export type Tensao = "127V" | "220V" | "bivolt" | "bateria" | "";
export type Confianca = "alta" | "media" | "baixa" | "nenhuma";

export type Sugestao = {
  funcao: string;
  modelo: string;
  tensao: Tensao;
  marca: string;
  servicoId: number | null;
  confianca: Confianca;
  /** De onde veio: em palavras simples, para o gestor. */
  origem: string;
};

/** Tensão escrita no texto da OS (110 e 127 contam como a mesma). */
export function lerTensao(texto: string): Tensao {
  const t = semAcento(texto).toUpperCase();
  if (/BIVOLT/.test(t)) return "bivolt";
  if (/(^|[^0-9])220( ?V)?([^0-9]|$)/.test(t)) return "220V";
  if (/(^|[^0-9])(110|127)( ?V)?([^0-9]|$)/.test(t)) return "127V";
  if (/BATERIA|(^|[^0-9])(10[.,]8|12|14[.,]4|18|36|40) ?V([^A-Z]|$)|LXT|XGT/.test(t)) return "bateria";
  return "";
}

/** Marca escrita no texto da OS. */
export function lerMarca(texto: string): string {
  const t = semAcento(texto).toUpperCase();
  if (/BOSCH/.test(t)) return "Bosch";
  if (/MAKITA/.test(t)) return "Makita";
  if (/DEWALT|DE WALT/.test(t)) return "DeWalt";
  if (/(^|[^A-Z])SKILL?([^A-Z]|$)/.test(t)) return "Skil";
  if (/DREMEL/.test(t)) return "Dremel";
  return "";
}

const compacto = (t: string) => semAcento(t).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** 1ª linha do campo equipamento (as outras costumam ser acessórios). */
export function primeiraLinha(equipamento: string | null | undefined): string {
  return String(equipamento ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
}

// Função pelo grupo da máquina (código do modelo ou palavra), quando o texto não diz.
const FUNCAO_DO_GRUPO: Record<string, string> = {
  esmerilhadeira: "Esmerilhadeira", martelete: "Martelete", serra_marmore: "Serra mármore", furadeira: "Furadeira",
  parafusadeira: "Parafusadeira", serra_circular: "Serra circular", martelo: "Martelo rompedor", lavadora: "Lavadora",
};
const MARCAS_PALAVRA = /^(BOSCH|MAKITA|DEWALT|SKIL|DREMEL|STANLEY|MAKTEC|METABO|MILWAUKEE|MAQUINA|MÁQUINA|EQUIPAMENTO)$/i;

/** Função provável: 1ª palavra do texto (se for palavra) ou o grupo reconhecido pelo código. */
export function funcaoProvavel(texto: string, modelo = ""): string {
  const primeira = primeiraLinha(texto).split(/\s+/)[0] ?? "";
  if (/^[A-Za-zÀ-ú]{4,}$/.test(primeira) && !MARCAS_PALAVRA.test(primeira)) {
    return primeira.charAt(0).toUpperCase() + primeira.slice(1).toLowerCase();
  }
  const grupo = grupoDaMaquina(`${texto} ${modelo}`);
  return grupo ? FUNCAO_DO_GRUPO[grupo] ?? "" : "";
}

/**
 * Sugere o nome padrão de uma OS antiga, nesta ordem:
 * 1. serviço do Bling lançado na OS que é de uma máquina do catálogo (alta);
 * 2. código do modelo do catálogo escrito no texto (média);
 * 3. leitura do próprio texto (baixa);
 * 4. serviço só pelo tipo ("SERVICO DE MANUTENCAO MARTELETE"), sem modelo;
 * 5. nada reconhecido (nenhuma).
 * Tensão e marca escritas no texto valem sobre as do catálogo só quando o catálogo não tem.
 */
function sugerirInterno(
  os: { equipamento: string | null; servicos: { id: number | null; nome: string | null }[] },
  catalogo: MaquinaDoCatalogo[],
): Sugestao {
  const texto = primeiraLinha(os.equipamento);
  const tensaoTexto = lerTensao(String(os.equipamento ?? ""));
  const marcaTexto = lerMarca(String(os.equipamento ?? ""));
  const doCatalogo = (m: MaquinaDoCatalogo, confianca: Confianca, origem: string): Sugestao => ({
    funcao: m.tipo,
    modelo: m.modelo,
    tensao: tensaoTexto || lerTensao(m.nomeServico),
    marca: m.marca ?? marcaTexto,
    servicoId: m.servicoId,
    confianca,
    origem,
  });

  // "SERVICO ... FURADEIRA 127 V" não tem modelo: a tensão não pode virar o modelo da máquina.
  catalogo = catalogo.filter((c) => !/^\s*((110|127|220|230)\s*V?|\d{1,2}([.,]\d)?\s*V)\s*$/i.test(c.modelo));

  // 1. Serviço lançado na OS. O que só diz o tipo espera: o modelo pode estar escrito no texto.
  let soTipo: MaquinaDoCatalogo | null = null;
  for (const s of os.servicos) {
    const m = catalogo.find((c) => (s.id != null && c.servicoId === s.id) || (s.nome && c.nomeServico.trim().toUpperCase() === s.nome.trim().toUpperCase()));
    if (m?.modelo) return doCatalogo(m, "alta", "serviço do Bling lançado na OS");
    soTipo ??= m ?? null;
  }

  // 2. Código do modelo escrito no texto (o mais comprido que couber; códigos curtos demais não contam).
  const tc = compacto(String(os.equipamento ?? ""));
  let melhor: MaquinaDoCatalogo | null = null;
  let melhorTam = 0;
  for (const c of catalogo) {
    // Modelo inteiro ("GDC150TITAN") ou só o código até o último número ("GDC150").
    const partes = c.modelo.split(/\s+/);
    const ultimoNumero = partes.map((p) => /\d/.test(p)).lastIndexOf(true);
    for (const mc of [compacto(c.modelo), compacto(partes.slice(0, ultimoNumero + 1).join(" "))]) {
      if (mc.length < 4 || !/[A-Z]/.test(mc) || !/\d/.test(mc)) continue;
      if (tc.includes(mc) && mc.length > melhorTam) { melhor = c; melhorTam = mc.length; }
    }
  }
  if (melhor) return doCatalogo(melhor, "media", "código do modelo escrito na OS");

  // 3. Leitura do texto da OS (mesma leitura dos nomes de serviço).
  const lido = texto ? lerServico(texto) : null;
  if (lido) {
    const modelo = lido.modelo.replace(/(^|\s)(110|127|220)\s?V?(?=\s|$)|(^|\s)BIVOLT(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
    if (modelo) return { funcao: lido.tipo, modelo, tensao: tensaoTexto, marca: lido.marca ?? marcaTexto, servicoId: null, confianca: "baixa", origem: "lido do texto da OS (conferir)" };
  }

  // 4. Serviço só pelo tipo; 5. só a função (1ª palavra). Os dois sem modelo.
  if (soTipo) return doCatalogo(soTipo, "nenhuma", "serviço do Bling só com o tipo, sem modelo");
  return {
    funcao: funcaoProvavel(texto),
    modelo: "",
    tensao: tensaoTexto,
    marca: marcaTexto,
    servicoId: null,
    confianca: "nenhuma",
    origem: "sem modelo reconhecido",
  };
}

/** Nome padrão escrito numa linha só. */
export function nomePadrao(p: { funcao: string; modelo: string; tensao: string; marca: string }): string {
  const tensao = p.tensao === "bateria" ? "bateria" : p.tensao === "bivolt" ? "bivolt" : p.tensao;
  return [p.funcao, p.modelo, tensao, p.marca].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
}

/** Sugestão com a função completada pelo grupo da máquina quando vier vazia. */
export function sugerirPadrao(
  os: { equipamento: string | null; servicos: { id: number | null; nome: string | null }[] },
  catalogo: MaquinaDoCatalogo[],
): Sugestao {
  const s = sugerirInterno(os, catalogo);
  if (!s.funcao.trim()) s.funcao = funcaoProvavel(String(os.equipamento ?? ""), s.modelo);
  return s;
}
