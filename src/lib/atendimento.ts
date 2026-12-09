// Listas e contas da tela de atendimento (pedaço 3).
// A taxa é calculada de novo no banco (migração 0003); aqui é só prévia.

export const TIPOS_ATENDIMENTO = [
  { valor: "normal", rotulo: "Normal" },
  { valor: "retorno", rotulo: "Retorno de serviço da loja" },
  { valor: "garantia_fabricante", rotulo: "Garantia de fabricante (Bosch ou Makita)" },
] as const;

export const SITUACOES: Record<string, string> = {
  rascunho: "Rascunho",
  aguardando_bling: "Aberta, aguardando Bling",
  desistiu_na_entrada: "Desistiu na entrada",
  descartado: "Rascunho descartado",
};

/** Cor do selo da situação (sistema ou Bling), como no protótipo aprovado. */
export function classeSituacao(nome: string | null | undefined): string {
  const t = (nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/rascunho|aberto|aberta, aguardando/.test(t) && !/aguardando bling|aguardando_bling/.test(t)) return "s-aberto";
  if (/aguardando.?bling/.test(t)) return "s-aprov";
  if (/orcad|aguardando aprova/.test(t)) return "s-orcada";
  if (/liberad|negocia/.test(t)) return "s-lib";
  // "Não aprovada" e "montar equipamento" (remontar a máquina recusada, gestor 09/12) são recusadas.
  if (/nao aprovad|montar/.test(t)) return "s-recus";
  if (/aprovad/.test(t)) return "s-aprov";
  // "Finalizada sem conserto": a máquina não foi consertada, então não conta como aprovada.
  if (/sem con[cs]erto/.test(t)) return "s-recus";
  if (/finaliz|entregue|conclu|pronto/.test(t)) return "s-final";
  if (/recus|desist|descart|cancel/.test(t)) return "s-recus";
  return "s-aberto";
}

export const DEFEITOS_RAPIDOS = [
  "Não liga",
  "Liga e para",
  "Sem força",
  "Faísca ou cheiro de queimado",
  "Barulho estranho",
  "Esquenta muito",
  "Travada",
  "Peça quebrada",
  "Não segura carga",
];

export const CONDICOES = [
  "Sem avarias aparentes",
  "Carcaça quebrada",
  "Cabo remendado",
  "Aberta antes",
  "Oxidada",
];

export const ACESSORIOS = [
  { valor: "bateria", rotulo: "Bateria", quantidade: true },
  { valor: "carregador", rotulo: "Carregador" },
  { valor: "punho", rotulo: "Punho" },
  { valor: "flange", rotulo: "Flange" },
  { valor: "chave", rotulo: "Chave" },
  { valor: "disco_broca", rotulo: "Disco ou broca" },
  { valor: "cabo", rotulo: "Cabo" },
  { valor: "maleta", rotulo: "Maleta" },
] as const;

export type Acessorio = { item: string; qtd?: number; texto?: string };

/** Rótulos de todas as categorias (fotos antigas continuam com o nome delas). */
export const CATEGORIAS_FOTO: Record<string, string> = {
  acessorios: "Máquina com todos os acessórios",
  maquina: "Máquina",
  avaria: "Avaria de perto",
  serie: "Número de série",
  nota_fiscal: "Nota fiscal",
  outra: "Outra",
};

/** Só estas aparecem para escolher (gestor, 07/12: simplificar para máquina e nota fiscal). */
export const CATEGORIAS_FOTO_ESCOLHA = ["maquina", "nota_fiscal"] as const;

/** REC-01: 70% do serviço, para cima em múltiplos de R$ 5,00. */
export function calcularTaxa(valor: number | null | undefined): number | null {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return null;
  const setenta = Math.round(valor * 70) / 100;
  return Math.max(0, Math.ceil(setenta / 5 - 1e-9) * 5);
}

export function reais(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return "—";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** "95", "95,00", "1.250,50" ou "95.5" viram número. Vazio vira null. */
export function lerValor(texto: unknown): number | null {
  let t = String(texto ?? "").trim().replace(/[R$\s]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

/** Prazo de garantia de fábrica (decisões de 06/12/2026). */
export function fimGarantia(fabricante: string, linha: string, dataCompra: string): Date | null {
  if (!dataCompra || !fabricante) return null;
  const anos = fabricante === "makita" ? 1 : linha === "industrial" ? 2 : linha === "profissional" ? 1 : 0;
  if (!anos) return null;
  const d = new Date(dataCompra + "T12:00:00");
  if (Number.isNaN(d.getTime())) return null;
  d.setFullYear(d.getFullYear() + anos);
  return d;
}

/** Data (aaaa-mm-dd) de hoje em Manaus. */
export function hojeManaus(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
}

/** Soma dias úteis (seg a sex) a uma data aaaa-mm-dd. Feriados não entram. */
export function somarDiasUteis(base: string, dias: number): string {
  const d = new Date(base + "T12:00:00");
  let faltam = dias;
  while (faltam > 0) {
    d.setDate(d.getDate() + 1);
    const s = d.getDay();
    if (s !== 0 && s !== 6) faltam--;
  }
  return d.toISOString().slice(0, 10);
}

export function dataCurta(aaaammdd: string | null | undefined): string {
  if (!aaaammdd) return "—";
  const [a, m, d] = aaaammdd.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}
