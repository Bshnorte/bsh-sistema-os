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

/**
 * Condição física na entrada (Hunter, spec v0.8 aprovada pelo gestor em 09/12):
 * 4 linhas de 3 opções, todas OBRIGATÓRIAS, um toque por linha, mais "Tudo bom"
 * (marca a 1ª de cada). Nada vem marcado. "Aberta antes" saiu (gestor, 09/12: não usam).
 * Gravado em ordens_servico.condicao como "Linha: Opção" (ex.: "Carcaça: Boa"),
 * para o Hunter comparar máquinas. O cabo não aparece em máquina a bateria.
 */
export const CONDICAO_LINHAS = [
  { campo: "cond_carcaca", linha: "Carcaça", opcoes: ["Boa", "Riscada", "Quebrada"] },
  { campo: "cond_cabo", linha: "Cabo", opcoes: ["Bom", "Remendado", "Danificado"], soComFio: true },
  { campo: "cond_metalicas", linha: "Partes metálicas", opcoes: ["Boas", "Oxidadas", "Gastas"] },
  { campo: "cond_geral", linha: "Estado geral", opcoes: ["Bom", "Regular", "Ruim"] },
] as const;

/** Pílulas extras, fora das linhas (hoje nenhuma). */
export const CONDICAO_EXTRAS: string[] = [];

export const valorCondicao = (linha: string, opcao: string) => `${linha}: ${opcao}`;

/** Valores das OS feitas antes de 09/12 (continuam válidos e aparecem no histórico). */
export const CONDICOES_ANTIGAS = ["Sem avarias aparentes", "Carcaça quebrada", "Cabo remendado", "Oxidada", "Aberta antes"];

/** Todos os valores aceitos em ordens_servico.condicao. */
export const CONDICOES: string[] = [
  ...CONDICAO_LINHAS.flatMap((l) => l.opcoes.map((o) => valorCondicao(l.linha, o))),
  ...CONDICAO_EXTRAS,
  ...CONDICOES_ANTIGAS,
];

/**
 * Todos os acessórios que a tela conhece. Os marcados "antigo" não aparecem mais
 * para escolher (gestor, 09/12: a loja não fica com disco, broca, maleta; cabo é
 * estado da máquina), mas continuam lidos e gravados nas OS que já têm.
 */
export const ACESSORIOS: readonly { valor: string; rotulo: string; quantidade?: true; antigo?: true }[] = [
  { valor: "flange_porca", rotulo: "Flange e porca" },
  { valor: "flange_porca_parafusos", rotulo: "Flange, porca e parafusos" },
  { valor: "flange", rotulo: "Flange" },
  { valor: "punho", rotulo: "Punho" },
  { valor: "protetor_disco", rotulo: "Protetor de disco" },
  { valor: "chave_pino", rotulo: "Chave de pino" },
  { valor: "limitador", rotulo: "Limitador de profundidade" },
  { valor: "mandril_adaptador", rotulo: "Mandril adaptador" },
  { valor: "placa_base", rotulo: "Placa base" },
  { valor: "chaves", rotulo: "Chaves" },
  { valor: "chave", rotulo: "Chave" },
  { valor: "mandril", rotulo: "Mandril" },
  { valor: "chave_mandril", rotulo: "Chave do mandril" },
  { valor: "guia_paralela", rotulo: "Guia paralela" },
  { valor: "mangueira", rotulo: "Mangueira" },
  { valor: "filtro_agua", rotulo: "Filtro de água" },
  { valor: "pistola", rotulo: "Pistola" },
  { valor: "extensor", rotulo: "Extensor" },
  { valor: "carregador", rotulo: "Carregador" },
  { valor: "bateria", rotulo: "Bateria", quantidade: true },
  { valor: "disco_broca", rotulo: "Disco ou broca", antigo: true },
  { valor: "cabo", rotulo: "Cabo", antigo: true },
  { valor: "maleta", rotulo: "Maleta", antigo: true },
];

/**
 * Acessórios por grupo de máquina, na ordem aprovada pelo gestor (09/12/2026,
 * a partir do que aparece nas 15.423 OS do Bling). Bateria sempre por último.
 */
export const GRUPOS_MAQUINA: Record<string, { nome: string; acessorios: string[] }> = {
  esmerilhadeira: { nome: "Esmerilhadeira / lixadeira", acessorios: ["flange_porca", "punho", "protetor_disco", "chave_pino"] },
  martelete: { nome: "Martelete", acessorios: ["punho", "limitador", "mandril_adaptador"] },
  serra_marmore: { nome: "Serra mármore", acessorios: ["flange_porca_parafusos", "placa_base", "chaves"] },
  furadeira: { nome: "Furadeira", acessorios: ["mandril", "chave_mandril", "punho", "bateria", "carregador"] },
  parafusadeira: { nome: "Parafusadeira / chave de impacto", acessorios: ["carregador", "bateria"] },
  serra_circular: { nome: "Serra circular", acessorios: ["flange", "chave", "guia_paralela"] },
  martelo: { nome: "Martelo rompedor", acessorios: ["punho"] },
  lavadora: { nome: "Lavadora", acessorios: ["mangueira", "filtro_agua", "pistola", "extensor"] },
};

// Ordem importa: "furadeira parafusadeira" é parafusadeira; "martelete" antes de "martelo".
const REGRAS_GRUPO: [string, RegExp][] = [
  // Ordem importa: códigos de modelo decidem antes da palavra (o Bling chama martelete de "Martelo HR2470").
  ["lavadora", /LAVADORA|LAVA ?JATO|(^|[^A-Z])(GPO|GHP|AQT|HW\d)/],
  ["parafusadeira", /PARAFUSADEIRA|CHAVE DE IMPACTO|PARAFUSADORA|(^|[^A-Z])(GSR|GDX|GDR|GDS|DTD|DHP|DDF|TD\d|DF\d|M6501)/],
  ["martelete", /MARTELETE|PERFURADOR|(^|[^A-Z])(GBH|HR\d|M8700|M8701)/],
  ["martelo", /ROMPEDOR|DEMOLIDOR|MARTELO|(^|[^A-Z])(GSH|HM\d)/],
  ["serra_marmore", /MARMORE|(^|[^A-Z])(GDC|M?4100)/],
  ["serra_circular", /SERRA CIRCULAR|(^|[^A-Z])(GKS|5007|HS\d|M5802|M5801)/],
  ["esmerilhadeira", /ESMERIL|LIXADEIRA|(^|[^A-Z])(GWS|GEX|GSS|GA\d|9557|9565|M9510|M9513|M9507)/],
  ["furadeira", /FURADEIRA|(^|[^A-Z])(GSB|HP\d|M0801|6413)/],
];

/** Grupo da máquina pela função e pelo modelo (ex.: "Esmerilhadeira angular GWS 850"). Sem grupo: null. */
export function grupoDaMaquina(texto: string): string | null {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (!t.trim()) return null;
  for (const [grupo, re] of REGRAS_GRUPO) if (re.test(t)) return grupo;
  return null;
}

/** Acessórios para escolher: os do grupo (ou nenhum) e os que a OS já tem marcados. */
export function acessoriosParaTela(grupo: string | null, jaMarcados: string[] = []) {
  const doGrupo = grupo ? GRUPOS_MAQUINA[grupo]?.acessorios ?? [] : [];
  const extras = jaMarcados.filter((v) => v !== "outro" && !doGrupo.includes(v));
  return [...extras, ...doGrupo].map((v) => ACESSORIOS.find((a) => a.valor === v)).filter((a): a is (typeof ACESSORIOS)[number] => Boolean(a));
}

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

/** Arquivo em PDF (nota fiscal baixada)? Vale para o caminho ou o link assinado. */
export function ehPdf(caminhoOuUrl: string | null | undefined): boolean {
  return /\.pdf(\?|$)/i.test(caminhoOuUrl ?? "");
}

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
