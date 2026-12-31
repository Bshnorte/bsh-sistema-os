// Painel de OS novo (protótipo V3 aprovado pelo gestor em 27/12/2026): filtros que marcam várias
// opções, fila "Fazer hoje" e metas do período. Só contas: sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/painel-filtros.mts
//
// Os filtros moram na URL, com os mesmos nomes de antes: visões salvas e favoritos antigos valem.
import { chaveBusca, combinaMaquina } from "./busca-maquina.ts";
import { FORA, notaDaBusca } from "./busca-painel.ts";
import { MARCAS_PRINCIPAIS } from "./formatos.ts";
import { CARTOES_ESCOLHA, lerReais, lojaAberta, semAcento, situacaoDoPainel, type Faixa, type GrupoOp } from "./painel.ts";

/** O que os filtros precisam saber de cada OS (subconjunto de OsPainel). */
export type OsFiltravel = {
  bling_id: number; numero: string; data: string | null; cliente: string; pessoa: "fisica" | "juridica" | null;
  maquina: string; marca: string; situacao: string; chave: string; grupo: GrupoOp; dias: number | null; faixa: Faixa;
  falta: number | null; chance: { rotulo: string } | null; vendedor: number | null; acao: string; textoBusca: string;
  dataPrevista: string | null; taxaReceber: number | null;
  /** Celular do cadastro, só dígitos. */ telefone?: string;
  /** Nome do contato no Bling, quando a OS não está ligada a um cliente. */ clienteBling?: string;
  /** Último contato registrado com o cliente (parte 2). */
  contato?: ContatoAtual | null;
};
/** O que o último contato diz sobre a OS. `fila`: em que assunto foi (aprovar, compromisso, prontas...). */
export type ContatoAtual = { fila: string; resultado: string; dia: string | null; motivo: string | null; volta: string | null; vezes: number; texto: string };

export type Ordem = "" | "valor" | "paradas" | "recentes";
export type FiltrosPainel = {
  /** Filas do "Fazer hoje" marcadas. */
  fila: string[];
  /** Situações marcadas, pelo nome do Bling. Vazio = todas as abertas. */
  sits: string[];
  marca: string[];
  /** Códigos de vendedor do Bling, ou "sem". Vazio = todos. */
  vend: string[];
  pf: string[];
  chance: string[];
  prazo: string[];
  /** Cartão à escolha que filtra por regra própria (atrasadas, prontas pagando estadia). */
  g: string;
  per: string; de: string; ate: string;
  min: string;
  q: string;
  ordem: Ordem;
};
export type Params = Record<string, string | string[] | undefined>;
export type Padrao = { /** Código do vendedor logado: abre já com as dele. */ meu: string; /** Situações guardadas neste computador. */ sits: string };

const VAZIO: FiltrosPainel = { fila: [], sits: [], marca: [], vend: [], pf: [], chance: [], prazo: [], g: "", per: "", de: "", ate: "", min: "", q: "", ordem: "" };
export type FiltroLista = "fila" | "sits" | "marca" | "vend" | "pf" | "chance" | "prazo";
const NA_URL: Partial<Record<keyof FiltrosPainel, string>> = { chance: "c_chance", prazo: "c_prazo", min: "c_min" };
const nomeUrl = (k: keyof FiltrosPainel) => NA_URL[k] ?? k;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export const norm = (t: string) => semAcento(t).toLowerCase().trim();
const partes = (v: string) => [...new Set(v.split("|").map((x) => x.trim()).filter(Boolean))];

/** Situações (nomes do Bling) que cada cartão marca de uma vez. */
const SITUACOES_DO_CARTAO: Record<string, (chave: string, grupo: GrupoOp) => boolean> = {
  negociacao: (_, g) => g === "negociacao",
  componente: (c) => c === "aguardando_componentes",
  concluidas: (c) => c === "servico_concluido",
  potencial: (c, g) => g === "receber" || g === "faturar",
  em_aberto: (c) => c === "em_aberto",
  aguardando_peca: (c) => c === "aguardando_peca",
  em_conserto: (c) => c === "aprovada" || c === "em_andamento",
  recusadas: (_, g) => g === "recusadas",
};
export function situacoesDoCartao(g: string, nomes: { nome: string; chave: string; grupo: GrupoOp }[]): string[] | null {
  const f = SITUACOES_DO_CARTAO[g];
  return f ? nomes.filter((n) => f(n.chave, n.grupo)).map((n) => n.nome) : null;
}

/** Lê os filtros da URL. `nomes`: situações abertas que existem agora (para os cartões e links antigos). */
export function lerFiltros(p: Params, padrao: Padrao, nomes: { nome: string; chave: string; grupo: GrupoOp }[]): FiltrosPainel {
  const t = (k: string) => { const v = p[k]; return String((Array.isArray(v) ? v[0] : v) ?? "").trim(); };
  const f: FiltrosPainel = { ...VAZIO };
  f.fila = partes(t("fila")).filter((x) => x in FILAS || x === VOLTAM);
  f.marca = partes(t("marca"));
  f.vend = "vend" in p && t("vend") ? partes(t("vend")).filter((x) => x === "sem" || /^\d+$/.test(x)) : padrao.meu ? [padrao.meu] : [];
  f.pf = partes(t("pf")).filter((x) => x === "pf" || x === "pj");
  f.chance = partes(norm(t("c_chance"))).filter((x) => ["alta", "media", "baixa"].includes(x));
  f.prazo = partes(t("c_prazo")).filter((x) => x in ROTULO_PRAZO);
  f.per = t("per") in ROTULOS_PER ? t("per") : "";
  if (!f.per) { f.de = DIA.test(t("de")) ? t("de") : ""; f.ate = DIA.test(t("ate")) ? t("ate") : ""; }
  f.min = numero(t("c_min")) > 0 ? t("c_min") : "";
  // As caixinhas de texto de cada coluna viraram uma busca só.
  f.q = (typeof p.q === "string" && p.q.trim()) ? p.q : ["c_os", "c_cli", "c_maq", "c_acao"].map(t).filter(Boolean).join(" ");
  f.ordem = (["valor", "paradas", "recentes"] as const).find((o) => o === t("ordem")) ?? "";

  const guardadas = (v: string) => (v === "padrao" || v === "todas" ? [] : partes(v));
  f.sits = guardadas(t("sits") || padrao.sits);
  // Links e visões de antes: c_sit (situação da coluna) e g (cartão).
  const antiga = t("c_sit");
  if (antiga) f.sits = nomes.filter((n) => (antiga === "recusadas" ? n.grupo === "recusadas" : n.chave === antiga)).map((n) => n.nome);
  const g = t("g");
  const doCartao = situacoesDoCartao(g, nomes);
  if (doCartao) f.sits = doCartao;
  else if (g === "hoje" || g === "mes") f.per = g;
  else if (g === "atrasadas" || g === "prontas_estadia") f.g = g;
  return f;
}

/** Filtros → parte da URL depois de "/painel?" (só o que foge do padrão). */
export function paraConsulta(f: FiltrosPainel, padrao: Padrao): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f) as [keyof FiltrosPainel, string | string[]][]) {
    let texto = Array.isArray(v) ? v.join("|") : v;
    if (k === "vend" && padrao.meu) texto = texto === padrao.meu ? "" : texto || "todos";
    // A escolha guardada neste computador só sai da frente se a URL disser "todas".
    if (k === "sits" && !texto && guardada(padrao.sits)) texto = "todas";
    if (texto.trim()) q.set(nomeUrl(k), texto);
  }
  return q.toString();
}
const guardada = (s: string) => Boolean(s) && s !== "padrao" && s !== "todas";

/** Um clique marca, outro desmarca; valor vazio ("Todos") desmarca tudo daquela linha. */
export function alternar(f: FiltrosPainel, k: FiltroLista, v: string): FiltrosPainel {
  const l = f[k];
  return { ...f, [k]: !v ? [] : l.includes(v) ? l.filter((x) => x !== v) : [...l, v] };
}
/** Tira todos os filtros (a ordem fica). Vendedor volta para "todos", como o Limpar de antes. */
export const limpar = (f: FiltrosPainel): FiltrosPainel => ({ ...VAZIO, ordem: f.ordem });

// ───────────────────────── Datas ─────────────────────────
export const somarDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** "seg 28/12"; outro ano aparece por inteiro. */
export function diaBr(d: string, hoje: string): string {
  const [a, m, dia] = d.split("-");
  return a === hoje.slice(0, 4) || Math.abs(Date.parse(d) - Date.parse(hoje)) < 60 * 86400000 ? `${SEMANA[diaSemana(d)]} ${dia}/${m}` : `${dia}/${m}/${a}`;
}
export function proximoAberto(hoje: string, feriados: ReadonlySet<string>): string {
  let d = somarDias(hoje, 1);
  for (let i = 0; i < 30 && !lojaAberta(d, feriados); i++) d = somarDias(d, 1);
  return d;
}

export const ROTULOS_PER: Record<string, string> = { hoje: "Hoje", ontem: "Ontem", "7d": "Últimos 7 dias", semana: "Esta semana", semana_ant: "Semana passada", mes: "Este mês", mes_ant: "Mês passado" };
/** Período da data de entrada: atalho (per) ou datas (de/até). Só "de" = aquele dia. */
export function periodoEntrada(p: { per: string; de: string; ate: string }, hoje: string): { de: string; ate: string } | null {
  const domingo = somarDias(hoje, -diaSemana(hoje));
  switch (p.per) {
    case "hoje": return { de: hoje, ate: hoje };
    case "ontem": return { de: somarDias(hoje, -1), ate: somarDias(hoje, -1) };
    case "7d": return { de: somarDias(hoje, -6), ate: hoje };
    case "semana": return { de: domingo, ate: somarDias(domingo, 6) };
    case "semana_ant": return { de: somarDias(domingo, -7), ate: somarDias(domingo, -1) };
    case "mes": return { de: `${hoje.slice(0, 7)}-01`, ate: hoje };
    case "mes_ant": { const fim = somarDias(`${hoje.slice(0, 7)}-01`, -1); return { de: `${fim.slice(0, 7)}-01`, ate: fim }; }
  }
  const { de, ate } = p;
  if (!de && !ate) return null;
  if (de && !ate) return { de, ate: de };
  if (!de) return { de: "1900-01-01", ate };
  return de <= ate ? { de, ate } : { de: ate, ate: de };
}

// ───────────────────────── Valor e fila "Fazer hoje" ─────────────────────────
/** O que ainda se recebe da OS: na recusada, só a taxa de análise; na encerrada, nada. */
export const aReceber = (o: OsFiltravel): number => (o.grupo === "encerradas" ? 0 : o.grupo === "recusadas" ? o.taxaReceber ?? 0 : o.falta ?? 0);

/** OS que entrou há mais de 90 dias fica fora da fila do dia (mesmo corte do "passivo antigo" da Gerência). */
export const FILA_MAX_DIAS = 90;
export const ehAntiga = (o: OsFiltravel, hoje: string) => Boolean(o.data) && o.data!.slice(0, 10) < somarDias(hoje, -FILA_MAX_DIAS);

const A_ENTREGAR = new Set(["aprovada", "em_andamento", "aguardando_peca", "aguardando_componentes"]);
export type Datas = { hoje: string; proximo: string };
/** Data combinada (Data prevista do Bling) já passou ou é até o próximo dia de loja, e a máquina não está pronta. */
export const emRisco = (o: OsFiltravel, d: Datas) => A_ENTREGAR.has(o.chave) && Boolean(o.dataPrevista) && o.dataPrevista! <= d.proximo;

export const FILAS: Record<string, { rotulo: string; explica: string; regra: (o: OsFiltravel, d: Datas) => boolean }> = {
  ap: { rotulo: "Ligar para aprovar", explica: "orçamento sem resposta", regra: (o) => o.chave === "aguardando_aprovacao" && (o.dias ?? 0) >= 2 },
  ri: { rotulo: "Compromisso em risco", explica: "data perto e máquina não pronta", regra: emRisco },
  pr: { rotulo: "Prontas: receber", explica: "avisar ou cobrar a retirada", regra: (o, d) => o.chave === "servico_concluido" && (!o.dataPrevista || o.dataPrevista <= d.hoje || (o.dias ?? 0) >= 5) },
  re: { rotulo: "Recuperar orçamento", explica: "não aprovou, ainda na loja", regra: (o) => o.chave === "nao_aprovada" || o.chave === "montar" },
  tx: { rotulo: "Devolver sem conserto", explica: "receber a taxa de análise", regra: (o) => o.chave === "remontado" || o.chave === "inviavel" },
};
/** Filtro "Voltam outro dia": já falamos com o cliente e há um dia para voltar. */
export const VOLTAM = "de";
/** Situação "Liberado para negociação" do Bling: o consultor já conferiu, a venda começa. */
export const liberadaParaNegociar = (situacao: string | null | undefined) => /^liberad[ao] (para|p\/) negocia/.test(norm(situacao ?? ""));
/** Assunto do contato com o cliente, pela situação da OS ("" = não há o que registrar). */
export function assuntoDe(o: Pick<OsFiltravel, "chave"> & { situacao?: string }): string {
  // "Liberado para negociação" conta junto com Orçada no Painel, mas já se negocia nela (gestor, 27/12/2026).
  if (o.chave === "aguardando_aprovacao" || (o.chave === "orcada" && liberadaParaNegociar(o.situacao))) return "ap";
  if (A_ENTREGAR.has(o.chave)) return "ri";
  if (o.chave === "servico_concluido") return "pr";
  if (o.chave === "nao_aprovada" || o.chave === "montar") return "re";
  return o.chave === "remontado" || o.chave === "inviavel" ? "tx" : "";
}
/** O contato só vale enquanto a OS está no mesmo assunto: mudou de situação no Bling, começa de novo. */
export const contatoVale = (o: OsFiltravel): ContatoAtual | null => (o.contato && o.contato.fila === assuntoDe(o) ? o.contato : null);
export const emEspera = (o: OsFiltravel, hoje: string): boolean => { const c = contatoVale(o); return Boolean(c?.volta && c.volta > hoje); };
/** Não quer mesmo, ou já comprou outra: não insistir para recuperar. */
const semRecuperacao = (o: OsFiltravel) => assuntoDe(o) === "re" && (o.contato?.resultado === "nao_quer" || o.contato?.motivo === "Comprou outra");

/** Fila em que a OS está hoje ("" = nenhuma). */
export function filaDe(o: OsFiltravel, d: Datas): string {
  if (emEspera(o, d.hoje) || semRecuperacao(o)) return "";
  // Chegou o dia combinado: volta para a fila, mesmo antiga. Nova data já lançada no Bling não precisa voltar.
  const c = contatoVale(o);
  if (c?.volta && c.resultado !== "nova_data") return c.fila;
  if (ehAntiga(o, d.hoje)) return "";
  return Object.keys(FILAS).find((k) => FILAS[k].regra(o, d)) ?? "";
}

// ───────────────────────── Filtrar e ordenar ─────────────────────────
const ROTULO_PRAZO: Record<string, string> = { atrasadas: "Atrasadas", vencendo: "Vencendo", no_prazo: "No prazo" };
const FAIXA_DO_PRAZO: Record<string, Faixa> = { atrasadas: "vermelho", vencendo: "amarelo", no_prazo: "ok" };
const numero = (t: string) => { const n = t.trim() ? lerReais(t.trim()) : 0; return Number.isFinite(n) ? n : 0; };

/** Nota da busca do Painel (menor primeiro): a regra de `testeDaBusca` mais nome parecido, telefone e parte da OS. */
export const notaDoPainel = (q: string): ((o: OsFiltravel) => number) => notaDaBusca<OsFiltravel>(q, testeDaBusca);

/** Busca direta (a da Central de Fechamento, e a base da do Painel): nº, cliente, máquina (com ou sem espaço e hífen), próxima ação e observações internas. */
export function testeDaBusca(q: string): (o: OsFiltravel) => boolean {
  const frase = norm(q);
  if (!frase) return () => true;
  const junta = chaveBusca(q);
  const palavras = frase.split(/\s+/).map(chaveBusca).filter(Boolean);
  const maquina = combinaMaquina(q);
  return (o) => {
    if (o.textoBusca.includes(frase) || norm(o.acao).includes(frase)) return true;
    if (!junta) return false;
    const campos = [o.numero, o.cliente, `${o.maquina} ${o.marca}`].map(chaveBusca);
    return campos.some((c) => c.includes(junta)) || maquina(`${o.maquina} ${o.marca}`) || palavras.every((p) => campos.some((c) => c.includes(p)));
  };
}

export type Contexto = Datas & { estadiaDesde: number };
export const doVendedor = (o: OsFiltravel, vend: string[]) => !vend.length || vend.includes(o.vendedor == null ? "sem" : String(o.vendedor));
export const cartaoProprio = (g: string, o: OsFiltravel, c: Contexto) =>
  g === "atrasadas" ? o.faixa === "vermelho" && o.grupo !== "recusadas" : g === "prontas_estadia" ? o.chave === "servico_concluido" && (o.dias ?? 0) >= c.estadiaDesde : true;

/** Monta o teste dos filtros. `semSituacao`: ignora a situação, para contar cada botão. */
export function filtro(f: FiltrosPainel, c: Contexto): (o: OsFiltravel, semSituacao?: boolean) => boolean {
  const nota = notaDoPainel(f.q);
  const periodo = periodoEntrada(f, c.hoje);
  const minimo = numero(f.min);
  return (o, semSituacao = false) => {
    if (!semSituacao && (f.sits.length ? !f.sits.includes(o.situacao) : o.grupo === "encerradas")) return false;
    if (!doVendedor(o, f.vend)) return false;
    if (f.marca.length && !f.marca.includes(o.marca) && !(f.marca.includes("outras") && !MARCAS_PRINCIPAIS.includes(o.marca))) return false;
    if (f.pf.length && !f.pf.includes(o.pessoa === "fisica" ? "pf" : o.pessoa === "juridica" ? "pj" : "")) return false;
    if (f.chance.length && !f.chance.includes(norm(o.chance?.rotulo ?? ""))) return false;
    if (f.prazo.length && !f.prazo.some((p) => FAIXA_DO_PRAZO[p] === o.faixa)) return false;
    if (f.fila.length && !f.fila.includes(filaDe(o, c)) && !(f.fila.includes(VOLTAM) && emEspera(o, c.hoje))) return false;
    if (f.g && !cartaoProprio(f.g, o, c)) return false;
    if (minimo > 0 && aReceber(o) < minimo) return false;
    if (periodo) { const d = (o.data ?? "").slice(0, 10); if (!d || d < periodo.de || d > periodo.ate) return false; }
    return nota(o) < FORA;
  };
}

const PESO_CHANCE: Record<string, number> = { alta: 0.8, media: 0.5, baixa: 0.2 };
/** Dinheiro × chance, com a atrasada na frente. Também ordena a lista diária do Neto. */
export const pesoDaOs = (o: OsFiltravel, valor = aReceber(o)): number => valor * (PESO_CHANCE[norm(o.chance?.rotulo ?? "")] ?? 1) * (o.faixa === "vermelho" ? 1.5 : 1);
/** "Mais urgentes": quem está no "Fazer hoje" (compromisso em risco primeiro), depois dinheiro × chance, atrasada na frente. */
function urgencia(o: OsFiltravel, d: Datas): number {
  const fila = filaDe(o, d);
  return (fila ? 1e6 : 0) + (fila === "ri" ? 2e5 : 0) + pesoDaOs(o) - (ehAntiga(o, d.hoje) ? 1e5 : 0);
}
/** `q`: com busca, o que bate certo vem antes do parecido; dentro de cada grupo vale a ordem escolhida. */
export function ordenarPainel<T extends OsFiltravel>(l: T[], ordem: Ordem, d: Datas, q = ""): T[] {
  if (q.trim()) {
    const nota = notaDoPainel(q), notas = new Map(l.map((o) => [o.bling_id, nota(o)]));
    return ordenarPainel(l, ordem, d).sort((a, b) => notas.get(a.bling_id)! - notas.get(b.bling_id)!);
  }
  const recente = (a: T, b: T) => (b.data ?? "").localeCompare(a.data ?? "") || b.bling_id - a.bling_id;
  if (ordem === "recentes") return [...l].sort(recente);
  const nota = ordem === "valor" ? aReceber : ordem === "paradas" ? (o: T) => o.dias ?? -1 : (o: T) => urgencia(o, d);
  const notas = new Map(l.map((o) => [o.bling_id, nota(o)]));
  return [...l].sort((a, b) => notas.get(b.bling_id)! - notas.get(a.bling_id)! || recente(a, b));
}

/** Situações na ordem do caminho da OS (da entrada até a saída). */
const CAMINHO = ["em_aberto", "orcada", "aguardando_aprovacao", "aprovada", "aguardando_componentes", "aguardando_peca", "em_andamento", "servico_concluido", "nao_aprovada", "montar", "remontado", "inviavel", "outra"];
export const ordemDoCaminho = (chave: string) => { const i = CAMINHO.indexOf(chave); return i < 0 ? CAMINHO.length : i; };
export const chaveDaSituacao = (nome: string) => situacaoDoPainel(nome).chave;

// ───────────────────────── O que está filtrando (chips com ✕) ─────────────────────────
export type Chip = { texto: string; tirar: Partial<FiltrosPainel> };
export function chips(f: FiltrosPainel, x: { hoje: string; meu: string; nomeVendedor: (codigo: number) => string }): Chip[] {
  const l: Chip[] = [];
  const cada = (k: FiltroLista, rotulo: (v: string) => string) => { for (const v of f[k]) l.push({ texto: rotulo(v), tirar: { [k]: f[k].filter((y) => y !== v) } }); };
  cada("vend", (v) => (v === "sem" ? "Sem vendedor" : v === x.meu ? "Minhas" : x.nomeVendedor(Number(v))));
  cada("fila", (v) => (v === VOLTAM ? "Voltam outro dia" : FILAS[v].rotulo));
  if (f.g) l.push({ texto: CARTOES_ESCOLHA.find((c) => c.chave === f.g)?.rotulo ?? f.g, tirar: { g: "" } });
  cada("sits", (v) => v);
  cada("marca", (v) => (v === "outras" ? "Outras marcas" : v));
  if (f.q.trim()) l.push({ texto: `"${f.q.trim()}"`, tirar: { q: "" } });
  cada("prazo", (v) => ROTULO_PRAZO[v]);
  cada("pf", (v) => (v === "pj" ? "Empresa" : "Pessoa física"));
  cada("chance", (v) => `Chance ${v === "media" ? "média" : v}`);
  const e = rotuloEntrada(f, x.hoje);
  if (e) l.push({ texto: `Entrada: ${e}`, tirar: { per: "", de: "", ate: "" } });
  if (f.min) l.push({ texto: `A partir de R$ ${f.min}`, tirar: { min: "" } });
  return l;
}
export function rotuloEntrada(f: { per: string; de: string; ate: string }, hoje: string): string {
  if (f.per) return ROTULOS_PER[f.per];
  const p = periodoEntrada(f, hoje);
  if (!p) return "";
  const br = (d: string) => d.split("-").reverse().join("/");
  return p.de === p.ate ? br(p.de) : p.de === "1900-01-01" ? `até ${br(p.ate)}` : `${br(p.de)} a ${br(p.ate)}`;
}

// ───────────────────────── Metas (hoje, semana, mês) ─────────────────────────
export type PeriodoMeta = "hoje" | "semana" | "mes";
/** Uma OS que entrou ou foi aprovada no mês. `v`: código do vendedor no Bling. */
export type EventoMeta = { dia: string; v: number | null; valor?: number };
export type MetaDoPeriodo = { meta: number; esperado: number; fracaoPassada: number };

/** Dias do período dentro do mês de hoje (semana de segunda a domingo). */
export function limitesDaMeta(per: PeriodoMeta, hoje: string): { de: string; ate: string } {
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const fimMes = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).toISOString().slice(0, 10);
  if (per === "hoje") return { de: hoje, ate: hoje };
  if (per === "mes") return { de: inicioMes, ate: fimMes };
  const segunda = somarDias(hoje, -((diaSemana(hoje) + 6) % 7));
  const domingo = somarDias(segunda, 6);
  return { de: segunda < inicioMes ? inicioMes : segunda, ate: domingo > fimMes ? fimMes : domingo };
}
/** Meta do mês repartida pelos dias de loja aberta do período. Dia fechado: meta 0. */
export function metaDoPeriodo(metaMes: number, per: PeriodoMeta, hoje: string, feriados: ReadonlySet<string>): MetaDoPeriodo {
  const abertos = (de: string, ate: string) => { let n = 0; for (let d = de; d <= ate; d = somarDias(d, 1)) if (lojaAberta(d, feriados)) n++; return n; };
  const mes = limitesDaMeta("mes", hoje), p = limitesDaMeta(per, hoje);
  const total = abertos(mes.de, mes.ate) || 1, doPeriodo = abertos(p.de, p.ate), passados = abertos(p.de, hoje < p.ate ? hoje : p.ate);
  return { meta: Math.round((metaMes * doPeriodo) / total), esperado: Math.round((metaMes * passados) / total), fracaoPassada: doPeriodo ? passados / doPeriodo : 0 };
}
export function realizado(l: EventoMeta[], per: PeriodoMeta, hoje: string, vend: string[]): { qtd: number; valor: number } {
  const p = limitesDaMeta(per, hoje);
  const m = l.filter((e) => e.dia >= p.de && e.dia <= p.ate && (!vend.length || vend.includes(e.v == null ? "sem" : String(e.v))));
  return { qtd: m.length, valor: m.reduce((s, e) => s + (e.valor ?? 0), 0) };
}
/** Selo do ritmo: 🟢 no ritmo, 🟡 90 a 99%, 🔴 abaixo. */
export const seloDoRitmo = (real: number, esperado: number): "ok" | "amarelo" | "vermelho" => (real >= esperado ? "ok" : real >= esperado * 0.9 ? "amarelo" : "vermelho");
