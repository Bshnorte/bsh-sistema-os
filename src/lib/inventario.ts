import { lerLocal, ROTA } from "./rota-estoque.ts";

// Inventário físico (gestor, 29/12/2026). Só regras: sem banco e sem tela, para testar.
// A posição de contagem é a prateleira inteira (G1, C7, PRAT 2) ou o escaninho (LOC 1). Pote e caixa
// aparecem em cada peça. O endereço como está escrito no Bling fica guardado e nunca muda.

export const SEM_LOCAL = "SEM LOCALIZAÇÃO";
export const GRUPOS = ["LOC", "A", "B", "C", "D", "E", "F", "G", "H", "PRAT", "LOJA", "OFICINA", "OUTRAS", "SACOLAS", SEM_LOCAL] as const;
export const NOME_GRUPO: Record<string, string> = { LOC: "LOC (escaninhos)", PRAT: "PRAT", LOJA: "Loja", OFICINA: "Oficina", OUTRAS: "Outras localizações", SACOLAS: "Sacolas", [SEM_LOCAL]: "Produtos sem localização" };
export const nomeGrupo = (g: string): string => NOME_GRUPO[g] ?? `Estante ${g}`;

export type Endereco = { grupo: string; posicao: string; normalizada: string };

/** Escritos no Bling, mas não são lugares da loja (gestor, 29/12/2026): o produto é contado onde aparecer. Saem do Bling só depois do inventário. */
const NAO_SAO_LUGARES = new Set(["AMCOR", "CX3", "AMA2", "AMA3", "AMA8", "PIOVAN"]);

/** Lê o endereço do Bling. "*" e "#" são marcas de contagens antigas; GAV virou LOC; "1" sozinho é o salão da loja (gestor, 29/12/2026), não a LOC 1. */
export function lerEndereco(original: string | null | undefined): Endereco {
  const t = String(original ?? "").toUpperCase().replace(/[*#]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return { grupo: SEM_LOCAL, posicao: SEM_LOCAL, normalizada: "" };
  if (t === "1") return { grupo: "LOJA", posicao: "LOJA", normalizada: "LOJA" };
  if (NAO_SAO_LUGARES.has(t.replace(/ /g, ""))) return { grupo: SEM_LOCAL, posicao: SEM_LOCAL, normalizada: t };
  const l = lerLocal(t.replace(/^(LOC|GAV) ?- ?(?=\d)/, "$1 "));
  if (l) {
    const id = ROTA[l.parada].id;
    const posicao = id === "LOC" ? l.texto : id === "PRAT" ? `PRAT ${l.prateleira}` : `${id}${l.prateleira}`;
    return { grupo: id, posicao, normalizada: l.texto };
  }
  const grupo = /^LOJA\b/.test(t) ? "LOJA" : /^OFICINA\b/.test(t) ? "OFICINA" : /^PRAT\b/.test(t) ? "PRAT" : "OUTRAS";
  return { grupo, posicao: t, normalizada: t };
}

export type NovaPosicao = { grupo: string; localizacao: string; tipo: "posicao" | "sacola" | "sem_local"; ordem: number; os?: string };
export type PecaDeSacola = { posicao: string; os: string; chave: string; qtd: number; no_saldo: boolean; origem: string };

/** As posições que existem na loja mesmo vazias no Bling: 65 escaninhos, as prateleiras das estantes, a loja e a oficina. */
export function mapaFixo(): { grupo: string; localizacao: string }[] {
  const l = Array.from({ length: 65 }, (_, i) => ({ grupo: "LOC", localizacao: `LOC ${i + 1}` }));
  for (const r of ROTA) for (let n = 1; n <= r.prateleiras; n++) l.push({ grupo: r.id, localizacao: r.id === "PRAT" ? `PRAT ${n}` : `${r.id}${n}` });
  l.push({ grupo: "LOJA", localizacao: "LOJA" }, { grupo: "OFICINA", localizacao: "OFICINA" });
  return l;
}

/** Das sacolas de agora: quanto do produto está separado e ainda no saldo; e, numa sacola, o que devia estar nela. */
export function separadas(l: { sacola: number | null; n: string; qtd: number; conta: boolean }[] | undefined, lugar: string | null) {
  const soma = (f: (r: NonNullable<typeof l>[number]) => boolean) => Math.round((l ?? []).filter(f).reduce((s, r) => s + r.qtd, 0) * 1000) / 1000;
  const aqui = (r: { sacola: number | null; n: string }) => lugar === (r.sacola == null ? `OFICINA OS ${r.n}` : `S${r.sacola}`);
  return { separado: soma((r) => r.conta), esperado: soma((r) => r.conta && aqui(r)), fora: soma((r) => !r.conta && aqui(r)) };
}

/** Endereços escritos no Bling + mapa fixo + sacolas = todas as posições, já em ordem de contagem. */
export function montarPosicoes(originais: string[], sacolas: { posicao: string; grupo: string; os: string }[]) {
  const enderecos = originais.map((original) => ({ original, ...lerEndereco(original) }));
  const m = new Map<string, Omit<NovaPosicao, "ordem">>();
  for (const p of mapaFixo()) m.set(p.localizacao, { ...p, tipo: "posicao" });
  for (const e of enderecos) if (e.grupo !== SEM_LOCAL && !m.has(e.posicao)) m.set(e.posicao, { grupo: e.grupo, localizacao: e.posicao, tipo: "posicao" });
  for (const s of sacolas) m.set(s.posicao, { grupo: s.grupo, localizacao: s.posicao, tipo: "sacola", os: s.os });
  m.set(SEM_LOCAL, { grupo: SEM_LOCAL, localizacao: SEM_LOCAL, tipo: "sem_local" });
  const g = (x: string) => { const i = (GRUPOS as readonly string[]).indexOf(x); return i < 0 ? GRUPOS.length : i; };
  const posicoes: NovaPosicao[] = [...m.values()]
    .sort((a, b) => g(a.grupo) - g(b.grupo) || a.localizacao.localeCompare(b.localizacao, "pt-BR", { numeric: true }))
    .map((p, ordem) => ({ ...p, ordem: ordem * 10 }));
  return { posicoes, enderecos: enderecos.map(({ original, posicao, normalizada }) => ({ original, posicao, normalizada })) };
}

/**
 * S = serviço no Bling. Kit, produto-pai de variação, nome de serviço em cadastro de produto e cadastro genérico com
 * saldo de enfeite ("Maquina usada", 10 milhões): o gestor decide. O saldo aqui (virtual, da lista) só serve de sinal.
 */
export function classificar(p: { tipo?: string; formato?: string; nome?: string; estoque?: { saldoVirtualTotal?: number } }): "inventariar" | "duvidoso" | "servico" {
  if (p.tipo === "S") return "servico";
  if ((p.tipo && p.tipo !== "P") || (p.formato && p.formato !== "S")) return "duvidoso";
  if (Math.abs(p.estoque?.saldoVirtualTotal ?? 0) >= 100_000) return "duvidoso";
  return /^\s*(servi[cç]o|m[aã]o de obra|taxa|frete)\b/i.test(p.nome ?? "") ? "duvidoso" : "inventariar";
}

/** "3", "2,5". Vazio = nulo (pendente). undefined = não é quantidade. */
export function lerQuantidade(t: string): number | null | undefined {
  const x = t.trim().replace(",", ".");
  if (!x) return null;
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(x)) return undefined;
  return Number(x);
}
export const textoQtd = (n: number | null | undefined): string => (n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 3 }));

// ───────────── folha de papel ─────────────

export type LinhaFolha = { n: number; texto: string; pos: number; l: string; codigo: string; qtd: number; erro?: string };
/**
 * Lê a folha digitada: "LOC 25" abre a posição e cada linha abaixo é código e quantidade ("1607000D4Y 13", "1 616 328 053 = 3 pç").
 * "LOC 28 vazia" também abre. Planilha colada vem em três colunas: posição, código, quantidade. O que não der para ler vira erro, nunca chute.
 */
export function lerFolha(texto: string, posicoes: Pick<Posicao, "id" | "l" | "t">[]): { linhas: LinhaFolha[]; posicoes: { id: number; l: string }[] } {
  const compacto = (t: string) => t.toUpperCase().replace(/\s+/g, " ").trim(), porNome = new Map(posicoes.filter((p) => p.t !== "sem_local").map((p) => [compacto(p.l), p]));
  const achar = (t: string) => {
    const x = compacto(t).replace(/ ?:$/, "").replace(/ ?\(?VAZI[AO]\)?$/, "").replace(/ ?:$/, "").replace(/ (POTE|PT|CX|CAIXA) ?\d+$/, "").trim();
    return porNome.get(x) ?? (/^((LOC|GAV|PRAT) ?-? ?|[A-H]-?)\d{1,2}$/.test(x) ? porNome.get(lerEndereco(x).posicao) : undefined);
  };
  const linhas: LinhaFolha[] = [], abertas = new Map<number, { id: number; l: string }>();
  let atual: { id: number; l: string } | undefined;
  texto.split(/\r?\n/).forEach((bruta, i) => {
    const t = bruta.trim().replace(/^[-–•]\s*/, "");
    if (!t || /quantidade|\bqtde?\b/i.test(t)) return;
    const col = t.split(/[;\t]/).map((x) => x.trim()), linha = { n: i + 1, texto: t, pos: 0, l: "", codigo: "", qtd: 0 };
    const so = col.filter(Boolean).length === 1 ? achar(col.find(Boolean)!) : undefined;
    if (so) { atual = { id: so.id, l: so.l }; abertas.set(so.id, atual); return; }
    let codigo: string | undefined, qtd: number | null | undefined, onde = atual;
    if (col.length >= 3) { const p = achar(col[0]); onde = p && { id: p.id, l: p.l }; codigo = col[1]; qtd = lerQuantidade(col[2]); if (!p) { linhas.push({ ...linha, erro: `não achei a posição "${col[0]}"` }); return; } abertas.set(p.id, onde!); }
    else { const m = /^(.*[^\s=:;\t])[\s=:;]+(\d{1,6}(?:[.,]\d{1,3})?)\s*(?:p[cç]s?|pe[cç]as?|und?|unid)?\.?$/i.exec(t); codigo = m?.[1]; qtd = m ? lerQuantidade(m[2]) : undefined; }
    if (!codigo || qtd == null) linhas.push({ ...linha, erro: "não entendi: escreva o código e a quantidade" });
    else if (!onde) linhas.push({ ...linha, codigo, qtd, erro: "falta dizer a posição antes desta linha" });
    else linhas.push({ ...linha, pos: onde.id, l: onde.l, codigo, qtd });
  });
  return { linhas, posicoes: [...abertas.values()] };
}
export const PROBLEMA_FOLHA: Record<string, string> = {
  POSICAO: "posição não serve para a folha", QUANTIDADE: "quantidade inválida", SEM_CADASTRO: "código não encontrado no Bling", CODIGO_REPETIDO: "este código está repetido no Bling",
  SERVICO: "é serviço, não entra na contagem", POSICAO_CONCLUIDA: "a posição já foi concluída na tela", JA_CONTADA: "já foi contada na tela, e a folha não apaga", LINHA_REPETIDA: "aparece duas vezes nesta posição",
};
export type ConferenciaFolha = { ok?: boolean; gravou?: boolean; repetida?: boolean; problemas?: number; linhas?: { n: number; sku: string | null; nome: string | null; casa: string | null; problema: string | null }[]; erro?: string };
/** Sacolas de agora contra a lista do dia em que o gestor conferiu. */
export type SacolaConferida = { id: number; l: string; os: string; sit: "igual" | "mudou" | "nova" | "oficina" | "feita" | "contando" };
/** Contagem que veio da folha e ainda não foi refeita na tela. */
export type DaFolha = { pos: number; l: string; produto: number; sku: string; nome: string; local: string; versao: number; dia: string };

/** `contador` = quem contou no papel; `por` = quem lançou na tela. */
export type FolhaLancada = { lote: string; dia: string; em: string; por: string; contador: string | null; pos: number[] };

// ───────────── ajuste do saldo no Bling ─────────────

export type AjusteFalta = { produto: number; bling: number; sku: string; nome: string; local: string; g: string; onde: string; saldo: number; dif: number; lido: string };
export type AjusteFeito = { id: number; produto: number; bling: number; deposito: number; sku: string; nome: string; antes: number; dif: number; sit: "enviando" | "feito" | "recusado" | "incerto"; motivo: string; por: string; em: string; desfaz: number | null; desfeito: boolean };
export type Ajustes = { faltam: AjusteFalta[]; feitos: AjusteFeito[] };

// ───────────── a peça já foi inventariada? ─────────────

/** `contada`: posições já concluídas. `falta`: onde ela ainda pode aparecer (a casa, uma sacola ou o destino de uma devolução). */
export type PecaNoInventario = { aberto: boolean; dia: string | null; contada: { l: string; q: number }[]; falta: string[] };
export const diaMes = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Zero com o inventário aberto não é "acabou": a peça pode aparecer em outra posição ainda não contada. */
export function textoInventariada(p: PecaNoInventario): { sit: "sim" | "parte" | "nao"; texto: string } {
  if (!p.dia || !p.contada.length) return { sit: "nao", texto: p.aberto ? "Ainda não inventariada" : "Não contada no inventário" };
  const com = p.contada.filter((x) => x.q > 0), onde = com.map((x) => `${x.l} (${textoQtd(x.q)})`).join(", "), dia = diaMes(p.dia);
  if (p.falta.length) return { sit: "parte", texto: `Inventariada em parte em ${dia}${onde ? `: ${onde}` : ""}. Falta contar ${p.falta.join(", ")}` };
  if (com.length) return { sit: "sim", texto: `✓ Inventariada em ${dia}: ${onde}` };
  return p.aberto ? { sit: "parte", texto: `Contada em ${dia}: não achada em ${p.contada.map((x) => x.l).join(", ")}` } : { sit: "sim", texto: `✓ Inventariada em ${dia}: zero` };
}

export type Contagem = { qtd: number | null; versao: number; auto?: boolean; por?: string; em?: string };
export type Item = {
  id: number; sku: string; nome: string; local: string; original: string | null; pos: number | null; casa: string | null; bling: number | null; cls: string;
  /** Esperado nesta sacola (só quando a posição é uma sacola). */
  esperado: number | null;
  sacolas: { s: string; os: string; q: number; o: string; b: boolean }[];
  devolvidas: number | null; saiu: number | null; outros: { l: string; q: number }[]; cont: Contagem;
};
export type Posicao = { id: number; g: string; l: string; t: "posicao" | "sacola" | "sem_local"; os: string | null; s: "pendente" | "em_contagem" | "concluida"; v: number; por: string | null; em: string | null; n: number; c: number; d: number };
export type Painel = {
  sessao: { id: number; nome: string; ensaio: boolean; status: "preparando" | "aberta" | "concluida" | "cancelada"; base: string | null; inicio: string | null; fim: string | null };
  posicoes: Posicao[]; skus: number; conferidos: number; fora: number; reposicionamentos: number; divergencias: number; semLocal: number; duvidosos: number; servicos: number;
  /** Contagens ainda sem o saldo do Bling da hora em que foram feitas. */
  faltaLer?: number;
  /** Folhas de papel lançadas e as posições que cada uma concluiu. */
  folhas?: FolhaLancada[];
};

/** Na ordem dos potes: PT 2 antes de PT 10. Sem localização: com saldo primeiro. */
export function ordenarItens(l: Item[], semLocal: boolean): Item[] {
  return [...l].sort((a, b) => (semLocal ? Number(!a.bling) - Number(!b.bling) : 0) || a.local.localeCompare(b.local, "pt-BR", { numeric: true }) || a.sku.localeCompare(b.sku, "pt-BR", { numeric: true }));
}

export function resumoGrupos(l: Posicao[]): { g: string; total: number; ok: number }[] {
  const m = new Map<string, { g: string; total: number; ok: number }>();
  for (const p of l) { const x = m.get(p.g) ?? { g: p.g, total: 0, ok: 0 }; x.total++; if (p.s === "concluida") x.ok++; m.set(p.g, x); }
  return [...m.values()];
}

const ERROS: Record<string, string> = {
  SESSAO_FECHADA: "Este inventário não está aberto para contagem.", POSICAO_CONCLUIDA: "A posição já foi concluída: corrija a quantidade em vez de apagar.",
  ORIGEM_INSUFICIENTE: "A quantidade contada nesta posição é menor do que a que você quer tirar.", JA_EXISTE: "Já existe um inventário em andamento.",
  AJUSTE_SO_OFICIAL: "Só o inventário oficial pode ir ao Bling.", AJUSTE_MUDOU: "a contagem mudou ou já foi ajustado. Confira a lista.", SALDO_MUDOU: "o saldo no Bling mudou depois da contagem.", AJUSTE_REPETIDO: "já está sendo enviado ou já foi desfeito.",
  SEM_SALDO: "o Bling não informou o saldo.", FALTA_NO_DEPOSITO: "o depósito padrão do Bling não tem essa quantidade para tirar.", INCERTO: "o Bling não confirmou. Confira lá antes de repetir.", RECUSADO: "o Bling recusou o lançamento.",
  SEM_CONFERENCIA: "Não há uma lista de sacolas anterior para comparar.",
  BASE_INCOMPLETA: "A leitura do Bling ainda não terminou.", POSICAO_REPETIDA: "Esta posição já existe.", JA_CONTADO: "Este produto já tem contagem: corrija a contagem antes.", DADOS: "Confira os dados e tente de novo.",
};
type RespostaBanco = { erro?: string; faltam?: number; posicoes?: number; duvidosos?: number; itens?: { sku: string; qtd: number }[]; atual?: Contagem };
export function textoErro(r: RespostaBanco): string {
  if (r.erro === "CONFLITO") return `${r.atual?.por ?? "Outra pessoa"} mudou esta contagem para ${r.atual?.qtd == null ? "pendente" : textoQtd(r.atual.qtd)}. Confira e grave de novo se for o caso.`;
  if (r.erro === "SEM_LOCAL_POR_ULTIMO") return `"Sem localização" fecha por último: ${r.faltam === 1 ? "falta 1 posição" : `faltam ${r.faltam} posições`}.`;
  if (r.erro === "FALTA_CONTAR_DEVOLVIDAS") return `Foram devolvidas peças para cá e falta contar: ${(r.itens ?? []).map((i) => `${i.sku} (${textoQtd(i.qtd)})`).join(", ")}.`;
  if (r.erro === "PAPEL_POSICAO") return "Uma das posições marcadas como completas já foi concluída na tela ou não serve para a folha.";
  if (r.erro === "FALTA_TERMINAR") return `Ainda não dá para fechar: ${r.posicoes} posições pendentes e ${r.duvidosos} produtos para classificar.`;
  return ERROS[r.erro ?? ""] ?? "Não consegui gravar agora. Tente de novo.";
}

// ───────────── relatório ─────────────

export type LinhaRelatorio = {
  sku: string; id: number | null; nome: string; original: string | null; local: string | null; normalizada: string; onde: string; bling: number | null; esperado: number; fora: number;
  sacolas: number | null; posicoes: number | null; completo: boolean; dif: number | null; cls: string; statusPos: string | null; rep: string | null; pend: number | null;
  /** Saldo do Bling e peças em sacola na hora da contagem; `atraso` = minutos entre contar e ler. */
  lido: boolean; naHora: number | null; separado: number | null; lidoEm: string | null; atraso: number | null;
};
export type Relatorio = {
  produtos: LinhaRelatorio[];
  reposicionamentos: { id: string; sku: string; produto: number | null; nome: string; de: string; para: string; qtd: number; status: string; contada: boolean; oa: number | null; od: number | null; da: number | null; dd: number | null; por: string; em: string; motivo: string }[];
  contagens: { pos: string; os: string | null; sku: string; nome: string; qtd: number; auto: boolean; por: string; em: string; papel?: string }[];
};
type Celula = string | number | null;
const quando = (t: string) => new Date(t).toLocaleString("pt-BR", { timeZone: "America/Manaus" });

export function pendenciasDe(l: LinhaRelatorio): string {
  return [
    !l.completo && (l.pend ? `conferir ${textoQtd(l.pend)} devolvida(s) no destino` : "contagem não concluída"),
    l.completo && !l.lido && "falta ler no Bling o saldo da hora da contagem", l.lido && l.lidoEm && l.naHora == null && l.cls !== "sem_cadastro" && "saldo não informado pelo Bling", l.cls === "duvidoso" && "validar a classificação", l.cls === "sem_cadastro" && "peça de sacola sem cadastro no Bling",
  ].filter(Boolean).join("; ");
}

const ATRASO_MIN = 10;
export function observacoesDe(p: LinhaRelatorio): string {
  return [
    p.naHora != null && p.bling != null && p.naHora !== p.bling && `o saldo do Bling mudou de ${textoQtd(p.bling)} para ${textoQtd(p.naHora)} entre a base e a contagem`,
    (p.atraso ?? 0) >= ATRASO_MIN && `saldo lido ${p.atraso} min depois de contar: se houver divergência, conte de novo`,
    p.fora && `${textoQtd(p.fora)} un. de sacola não estão no saldo do Bling (Hunter, compra sem entrada ou já baixada) e não entram na divergência`,
  ].filter(Boolean).join("; ");
}

export function tabelaProdutos(l: LinhaRelatorio[]): Celula[][] {
  return [
    ["SKU", "Descrição", "Localização cadastrada", "Posição do inventário", "Localização física encontrada", "Saldo original do Bling", "Saldo do Bling na hora da contagem", "Em sacola na hora da contagem", "Esperado nas sacolas", "Físico nas sacolas", "Físico nas posições", "Total físico encontrado", "Divergência", "Reposicionamentos", "Pendências", "Observações", "ID Bling"],
    ...l.map((p): Celula[] => [
      p.sku, p.nome, p.original ?? "", p.local ?? "", p.onde, p.bling, p.naHora, p.separado, p.esperado, p.sacolas, p.posicoes, p.sacolas == null && p.posicoes == null ? null : Math.round(((p.sacolas ?? 0) + (p.posicoes ?? 0)) * 1000) / 1000,
      p.dif, p.rep ?? "", pendenciasDe(p), observacoesDe(p), p.id == null ? "" : String(p.id),
    ]),
  ];
}
export function tabelaReposicionamentos(r: Relatorio["reposicionamentos"]): Celula[][] {
  const st: Record<string, string> = { aplicado: "Somado ao destino", pendente: "Falta conferir no destino", conferido: "Conferido no destino" };
  return [["Data e hora", "SKU", "ID Bling", "Descrição", "Origem", "Destino", "Quantidade", "Situação", "Já contada na origem", "Origem antes", "Origem depois", "Destino antes", "Destino depois", "Operador", "Motivo", "ID da operação"],
    ...r.map((x): Celula[] => [quando(x.em), x.sku, x.produto == null ? "" : String(x.produto), x.nome, x.de, x.para, x.qtd, st[x.status] ?? x.status, x.contada ? "Sim" : "Não", x.oa, x.od, x.da, x.dd, x.por, x.motivo, x.id])];
}
export function tabelaContagens(c: Relatorio["contagens"]): Celula[][] {
  return [["Posição", "OS", "SKU", "Descrição", "Quantidade", "Zero automático", "Operador", "Data e hora", "Folha de papel de"], ...c.map((x): Celula[] => [x.pos, x.os ?? "", x.sku, x.nome, x.qtd, x.auto ? "Sim" : "", x.por, quando(x.em), x.papel ? x.papel.split("-").reverse().join("/") : ""])];
}

/** CSV que abre certo no Excel em português. Texto que começa como fórmula sai com apóstrofo. */
export function gerarCsv(t: Celula[][]): string {
  const c = (v: Celula) => {
    if (v == null) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + t.map((l) => l.map(c).join(";")).join("\r\n") + "\r\n";
}
