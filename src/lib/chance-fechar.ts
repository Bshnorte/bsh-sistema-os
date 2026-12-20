// Chance de fechar (gestor, 20/12/2026): indicador global composto por 3 notas individuais.
//  1 CLIENTE: histórico do próprio cliente (aprovações, mesma máquina com valor parecido),
//    empresa ou lista de exceção. Cliente novo = neutro.
//  2 MÁQUINA: linha indústria / profissional / hobby (lista editável + preço da nova),
//    misturada com a aprovação histórica do modelo na faixa de valor quando existe.
//  3 FINANCEIRO: conserto em % da máquina nova. Acima do limite (50%), o Hunter entra com uma
//    SUGESTÃO ao consultor (peças de doadora cobradas pelo custo). Nada altera a OS.
// Sem dado, a nota fica de fora e os pesos das outras são redistribuídos.

/** Histórico do cliente (lido do nosso banco na revisão). Ausente nas revisões antigas. */
export type HistoricoCliente = {
  /** OS anteriores do cliente nos últimos 24 meses (fora esta). */
  os: number;
  aprovadas: number;
  recusadas: number;
  /** OS aprovada da mesma máquina com valor parecido ou maior (a mais recente). */
  mesmaMaquina: { numero: string; total: number } | null;
  empresa: boolean;
  excecao: boolean;
};

export type ClasseMaquina = "industria" | "profissional" | "hobby";
export type LinhasMaquina = { industria: string[]; hobby: string[] };

/** Lista inicial (escolhida por Claude em 20/12/2026; o gestor ajusta na tela IA). Começo de palavra, sem diferenciar maiúsculas. */
export const LINHAS_PADRAO: LinhasMaquina = {
  industria: [
    "GBH 5", "GBH 8", "GBH 11", "GBH 12", "GSH 5", "GSH 11", "GSH 16", "GSH 27", "GWS 20", "GWS 21", "GWS 22", "GWS 24", "GWS 26",
    "GWS 2200", "GKS 190", "GKS 65", "GCO", "GDC 150", "GDC 151", "GBM 16", "GDS 18", "GHO 26", "GSB 20",
    "HM08", "HM09", "HM11", "HM12", "HM13", "HM15", "HR40", "HR43", "HR45", "HR51", "HR52", "GA7", "GA9", "4100NH", "5007", "5008",
    "LS10", "LS12", "2414", "9069", "HP2070", "DHP", "DTD", "DGA",
  ],
  hobby: [
    "PSB", "PST", "PWS", "PSR", "PKS", "PFS", "PMF", "PHO", "PHG", "PSM", "PCM", "IXO", "EASYDRILL", "UNIVERSALDRILL", "ADVANCEDDRILL",
    "EASYIMPACT", "UNIVERSALIMPACT", "M0", "M3", "M4", "M5", "M6", "M8", "M9", "MT", "BLACK", "B&D", "SKIL", "VONDER", "TRAMONTINA", "MONDIAL",
  ],
};

export function linhasValidas(v: unknown): LinhasMaquina {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const lista = (x: unknown, padrao: string[]) => (Array.isArray(x) ? x.map((s) => String(s).trim().toUpperCase()).filter((s) => s.length >= 2).slice(0, 300) : padrao);
  return { industria: lista(o.industria, LINHAS_PADRAO.industria), hobby: lista(o.hobby, LINHAS_PADRAO.hobby) };
}

/** Texto do formulário (uma linha por item, ou separado por vírgula) para a lista. */
export function lerListaLinhas(texto: string): string[] {
  return texto.split(/[\n,;]+/).map((s) => s.trim().toUpperCase()).filter((s) => s.length >= 2);
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const achou = (texto: string, lista: string[]) => lista.find((l) => new RegExp(`(^|[^A-Z0-9])${escapar(l)}`, "i").test(texto)) ?? null;

export type LimitesChance = {
  peso_cliente: number; peso_maquina: number; peso_financeiro: number;
  chance_alta: number; chance_media: number;
  maquina_industria_reais: number; maquina_hobby_reais: number;
  hunter_nova_pct: number;
};

/** Classe da máquina: lista do gestor primeiro (hobby vence se casar as duas), depois o preço da nova. */
export function classeMaquina(equipamento: string, precoNova: number | null, linhas: LinhasMaquina, L: Pick<LimitesChance, "maquina_industria_reais" | "maquina_hobby_reais">): { classe: ClasseMaquina | null; motivo: string } {
  const t = (equipamento.split(/\r?\n/)[0] ?? "").toUpperCase();
  const h = achou(t, linhas.hobby);
  if (h) return { classe: "hobby", motivo: `linha hobby (${h})` };
  const i = achou(t, linhas.industria);
  if (i) return { classe: "industria", motivo: `linha indústria (${i})` };
  if (precoNova != null && precoNova > 0) {
    const r = precoNova.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    if (precoNova >= L.maquina_industria_reais) return { classe: "industria", motivo: `nova a ${r}` };
    if (precoNova < L.maquina_hobby_reais) return { classe: "hobby", motivo: `nova a ${r}` };
    return { classe: "profissional", motivo: `nova a ${r}` };
  }
  return { classe: null, motivo: "linha não reconhecida e sem preço da nova" };
}

export type Nota = { chave: "cliente" | "maquina" | "financeiro"; titulo: string; nota: number | null; motivos: string[] };
export type SugestaoHunter = { pecas: { nome: string; codigo: string; cobrado: number; custo: number }[]; novoTotal: number; pctNova: number | null };
export type ChanceFechar = { chance: number | null; faixa: "alta" | "media" | "baixa" | "indeterminada"; notas: Nota[]; hunter: SugestaoHunter | null };

type PecaMin = { nome: string; codigo: string; codigoAtual: string | null; cobrado: number; custo: number | null };
type DoadoraMin = { trocas: string[] };
export type EntradaChance = {
  os: { equipamento: string; garantia?: boolean };
  totais: { total: number };
  pecas: PecaMin[];
  maquinaNova?: { preco: number } | null;
  historico?: { modelo: string; aprovadas: number; recusadas: number; aprovacao: number; faixaDaOs: { rotulo: string; n: number; aprovacao: number } | null } | null;
  doadorasInfo?: DoadoraMin[];
  cliente?: HistoricoCliente | null;
};

const NOTA_CLASSE: Record<ClasseMaquina, number> = { industria: 85, profissional: 65, hobby: 35 };
const NOME_CLASSE: Record<ClasseMaquina, string> = { industria: "Indústria", profissional: "Profissional", hobby: "Hobby" };
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const chaveCod = (c: string | null | undefined) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const lim = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function notaCliente(c: HistoricoCliente | null | undefined): Nota {
  const titulo = "Cliente";
  if (!c) return { chave: "cliente", titulo, nota: null, motivos: ["Histórico do cliente indisponível nesta revisão."] };
  const motivos: string[] = [];
  const decididas = c.aprovadas + c.recusadas;
  let nota: number;
  if (!decididas) { nota = 50; motivos.push(c.os ? `${c.os} OS anteriores, nenhuma decidida ainda: neutro.` : "Cliente novo (sem OS em 24 meses): neutro."); }
  else { nota = (c.aprovadas / decididas) * 100; motivos.push(`Aprovou ${c.aprovadas} de ${decididas} OS em 24 meses (${Math.round(nota)}%).`); }
  if (c.mesmaMaquina) { nota = Math.max(nota, 90); motivos.unshift(`Já aprovou OS da mesma máquina com valor parecido (OS ${c.mesmaMaquina.numero}, ${reais(c.mesmaMaquina.total)}).`); }
  if (c.empresa) { nota += 10; motivos.push("Empresa (CNPJ)."); }
  if (c.excecao) { nota += 10; motivos.push("Lista de exceção (cliente empresa da casa)."); }
  return { chave: "cliente", titulo, nota: lim(nota), motivos };
}

export function notaMaquina(k: EntradaChance, linhas: LinhasMaquina, L: LimitesChance): Nota {
  const titulo = "Máquina";
  const cl = classeMaquina(k.os.equipamento, k.maquinaNova?.preco ?? null, linhas, L);
  const f = k.historico?.faixaDaOs ?? null;
  const motivos: string[] = [];
  let nota: number | null = null;
  if (cl.classe) { nota = NOTA_CLASSE[cl.classe]; motivos.push(`${NOME_CLASSE[cl.classe]}: ${cl.motivo}.${cl.classe === "hobby" ? " Máquina barata: aprovação difícil." : cl.classe === "industria" ? " Quem usa sabe a importância." : ""}`); }
  else motivos.push(`Classe indeterminada: ${cl.motivo}.`);
  if (f) {
    nota = nota == null ? f.aprovacao : (nota + f.aprovacao) / 2;
    motivos.push(`${k.historico!.modelo}: ${f.aprovacao}% aprovam nesta faixa (${f.rotulo}, ${f.n} OS). Histórico, não garantia.`);
  } else if (k.historico) motivos.push(`${k.historico.modelo} aprova ${k.historico.aprovacao}% no geral; pouco dado nesta faixa.`);
  return { chave: "maquina", titulo, nota: nota == null ? null : lim(nota), motivos };
}

/** Peças que alguma máquina parada tem (não foram orçadas para troca nela), cobradas pelo custo. */
export function sugestaoHunter(k: EntradaChance, L: Pick<LimitesChance, "hunter_nova_pct">): SugestaoHunter | null {
  const nova = k.maquinaNova?.preco;
  if (!nova || nova <= 0 || k.totais.total <= 0 || (k.totais.total / nova) * 100 <= L.hunter_nova_pct) return null;
  const ds = k.doadorasInfo ?? [];
  if (!ds.length) return null;
  const pecas = k.pecas.filter((p) => {
    if (p.custo == null || p.cobrado <= p.custo) return false;
    const cods = [chaveCod(p.codigo), chaveCod(p.codigoAtual)].filter((x) => x.length >= 3);
    return cods.length > 0 && ds.some((d) => !d.trocas.some((t) => cods.includes(chaveCod(t))));
  }).map((p) => ({ nome: p.nome, codigo: p.codigo, cobrado: p.cobrado, custo: p.custo! }));
  if (!pecas.length) return null;
  const novoTotal = Math.round((k.totais.total - pecas.reduce((s, p) => s + (p.cobrado - p.custo), 0)) * 100) / 100;
  return { pecas, novoTotal, pctNova: Math.round((novoTotal / nova) * 100) };
}

export function notaFinanceiro(k: EntradaChance, L: LimitesChance): Nota {
  const titulo = "Financeiro";
  const nova = k.maquinaNova?.preco;
  if (!nova || nova <= 0 || k.totais.total <= 0) return { chave: "financeiro", titulo, nota: null, motivos: ["Preço da máquina nova indisponível."] };
  const pn = Math.round((k.totais.total / nova) * 100);
  const nota = pn <= 30 ? 85 : pn <= L.hunter_nova_pct ? 60 : pn < 100 ? 30 : 15;
  const motivos = [`Conserto = ${pn}% da máquina nova (${reais(nova)}).`];
  if (pn > L.hunter_nova_pct) motivos.push(`Acima de ${L.hunter_nova_pct}%: vale baixar o valor (Hunter ou margem menor).`);
  return { chave: "financeiro", titulo, nota, motivos };
}

/** Indicador global: média ponderada das notas com dado; faixa pelos limites. */
export function chanceDeFechar(k: EntradaChance, linhas: LinhasMaquina, L: LimitesChance): ChanceFechar {
  if (k.os.garantia) return { chance: null, faixa: "indeterminada", notas: [], hunter: null };
  const notas = [notaCliente(k.cliente), notaMaquina(k, linhas, L), notaFinanceiro(k, L)];
  const peso = { cliente: L.peso_cliente, maquina: L.peso_maquina, financeiro: L.peso_financeiro };
  const com = notas.filter((n) => n.nota != null && peso[n.chave] > 0);
  const soma = com.reduce((s, n) => s + peso[n.chave], 0);
  const chance = com.length && soma > 0 ? lim(com.reduce((s, n) => s + n.nota! * peso[n.chave], 0) / soma) : null;
  const faixa = chance == null ? "indeterminada" : chance >= L.chance_alta ? "alta" : chance >= L.chance_media ? "media" : "baixa";
  return { chance, faixa, notas, hunter: sugestaoHunter(k, L) };
}
