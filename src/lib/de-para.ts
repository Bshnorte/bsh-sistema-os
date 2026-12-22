// De/para de códigos de peça (gestor, 17/12/2026). Regras puras, sem banco:
// a IA e as telas recebem daqui o código ATUAL de uma peça e de onde veio a troca.
//
// - Segue a cadeia (A→B, depois B→C) até o último código, parando em laço.
// - Prioridade das fontes: Telecontrol > planilha Makita > vista Bosch > nome no Bling
//   > vista Makita. A vista Makita vale só no modelo dela (ou quando não há outra fonte).
// - "equivalente" (ida e volta ou peça em linha com alternativa) e "relacionado"
//   (código entre parênteses no nome do Bling) NÃO trocam o código: só aparecem como aviso.

export type FonteDePara = "telecontrol" | "planilha_makita" | "vista_bosch" | "vista_makita" | "bling_nome";
export type TipoDePara = "substituido" | "equivalente" | "relacionado";

export type ParDePara = {
  fonte: FonteDePara;
  tipo: TipoDePara;
  antigo: string;
  novo: string;
  antigo_texto?: string | null;
  novo_texto?: string | null;
  descricao_antiga?: string | null;
  descricao_nova?: string | null;
  modelo?: string | null;
};

export const NOME_FONTE: Record<FonteDePara, string> = {
  telecontrol: "Telecontrol Makita",
  planilha_makita: "Planilha de peças Makita",
  vista_bosch: "Vista explodida Bosch",
  vista_makita: "Vista explodida Makita",
  bling_nome: "Nome do produto no Bling",
};

const PESO: Record<FonteDePara, number> = { telecontrol: 0, planilha_makita: 1, vista_bosch: 2, bling_nome: 3, vista_makita: 4 };

export const chaveDePara = (s: string | null | undefined) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export type Passo = { de: string; para: string; fonte: FonteDePara; texto: string; descricao: string | null };

export type ResultadoDePara = {
  codigo: string;
  /** Código que vale hoje (igual ao pedido quando não há troca). */
  atual: string;
  atualTexto: string;
  descricaoAtual: string | null;
  /** Caminho percorrido, na ordem (vazio = sem troca). */
  caminho: Passo[];
  /** Outras fontes que apontam um código atual diferente (conferir). */
  divergentes: { atual: string; fonte: FonteDePara }[];
  /** Mesma peça com outro código (não troca o código). */
  equivalentes: { codigo: string; texto: string; fonte: FonteDePara; descricao: string | null }[];
  /** Códigos citados juntos no nome do Bling (a confirmar). */
  relacionados: { codigo: string; texto: string }[];
  laco: boolean;
};

const valeNoModelo = (p: ParDePara, modelo: string) =>
  p.fonte !== "vista_makita" || !p.modelo || !modelo || modelo.includes(chaveDePara(p.modelo));

/** Melhor troca "substituido" saindo de um código (ou nenhuma). */
function melhorTroca(pares: ParDePara[], codigo: string, modelo: string): ParDePara | null {
  const saindo = pares.filter((p) => p.antigo === codigo && p.tipo === "substituido");
  if (!saindo.length) return null;
  const doModelo = saindo.filter((p) => valeNoModelo(p, modelo));
  // Vista Makita de outro modelo só serve se não houver nenhuma outra fonte.
  const lista = doModelo.length ? doModelo : saindo.filter((p) => p.fonte === "vista_makita");
  if (!lista.length) return null;
  return [...lista].sort((a, b) => PESO[a.fonte] - PESO[b.fonte] || a.novo.localeCompare(b.novo))[0];
}

function seguir(pares: ParDePara[], inicio: string, modelo: string, primeiro?: ParDePara) {
  const caminho: Passo[] = [];
  const vistos = new Set([inicio]);
  let atual = inicio;
  let laco = false;
  for (let i = 0; i < 12; i++) {
    const t = i === 0 && primeiro ? primeiro : melhorTroca(pares, atual, modelo);
    if (!t) break;
    if (vistos.has(t.novo)) { laco = true; break; }
    caminho.push({ de: atual, para: t.novo, fonte: t.fonte, texto: t.novo_texto || t.novo, descricao: t.descricao_nova ?? null });
    vistos.add(t.novo);
    atual = t.novo;
  }
  return { atual, caminho, laco };
}

/** Código atual de uma peça, com o caminho e os avisos. `modelo` = modelo da máquina ou o texto do equipamento (opcional). */
export function resolverDePara(codigoPedido: string, pares: ParDePara[], modeloMaquina?: string | null): ResultadoDePara {
  const codigo = chaveDePara(codigoPedido);
  const modelo = chaveDePara(modeloMaquina);
  const { atual, caminho, laco } = seguir(pares, codigo, modelo);

  // Outras fontes com destino final diferente.
  const divergentes: ResultadoDePara["divergentes"] = [];
  const primeiraFonte = caminho[0]?.fonte;
  for (const p of pares) {
    if (p.antigo !== codigo || p.tipo !== "substituido" || !valeNoModelo(p, modelo)) continue;
    if (p.fonte === primeiraFonte && p.novo === caminho[0]?.para) continue;
    const outro = seguir(pares, codigo, modelo, p).atual;
    if (outro !== atual && !divergentes.some((d) => d.atual === outro)) divergentes.push({ atual: outro, fonte: p.fonte });
  }

  const equivalentes: ResultadoDePara["equivalentes"] = [];
  const relacionados: ResultadoDePara["relacionados"] = [];
  for (const p of pares) {
    const daqui = p.antigo === codigo || p.antigo === atual;
    const paraCa = p.novo === codigo || p.novo === atual;
    if (!daqui && !paraCa) continue;
    const outro = daqui ? p.novo : p.antigo;
    const texto = (daqui ? p.novo_texto : p.antigo_texto) || outro;
    if (outro === codigo || outro === atual) continue;
    if (p.tipo === "equivalente" && !equivalentes.some((e) => e.codigo === outro)) {
      equivalentes.push({ codigo: outro, texto, fonte: p.fonte, descricao: (daqui ? p.descricao_nova : p.descricao_antiga) ?? null });
    }
    if (p.tipo === "relacionado" && !relacionados.some((r) => r.codigo === outro)) relacionados.push({ codigo: outro, texto });
  }

  const ultimo = caminho[caminho.length - 1];
  return {
    codigo,
    atual,
    atualTexto: ultimo?.texto ?? codigoPedido,
    descricaoAtual: ultimo?.descricao ?? null,
    caminho,
    divergentes,
    equivalentes,
    relacionados,
    laco,
  };
}

/** Uma linha curta para a IA e para a tela. Vazio quando não há nada a dizer. */
export function textoDePara(r: ResultadoDePara): string {
  const partes: string[] = [];
  if (r.caminho.length) {
    const fontes = [...new Set(r.caminho.map((c) => NOME_FONTE[c.fonte]))].join(", ");
    const via = r.caminho.length > 1 ? ` (passou por ${r.caminho.slice(0, -1).map((c) => c.texto).join(" → ")})` : "";
    partes.push(`código antigo; o atual é ${r.atualTexto}${r.descricaoAtual ? ` ${r.descricaoAtual}` : ""}${via} [De/para: ${fontes}]`);
  }
  if (r.divergentes.length) {
    partes.push(`outra fonte indica ${r.divergentes.map((d) => `${d.atual} [${NOME_FONTE[d.fonte]}]`).join(" ou ")}: conferir`);
  }
  if (r.equivalentes.length) {
    partes.push(`equivalente: ${r.equivalentes.map((e) => `${e.texto} [${NOME_FONTE[e.fonte]}]`).join(", ")}`);
  }
  if (r.relacionados.length) {
    partes.push(`citado junto no nome do Bling (a confirmar): ${r.relacionados.map((x) => x.texto).join(", ")}`);
  }
  return partes.join("; ");
}

/** Todos os códigos da mesma peça (o pedido, os que o substituíram e os antigos deles) e o código novo, se houver. */
export function mesmaPeca(codigoPedido: string, pares: ParDePara[], modeloMaquina?: string | null): { chaves: Set<string>; novo: string | null } {
  const trocas = pares.filter((p) => p.tipo === "substituido");
  const modelo = chaveDePara(modeloMaquina);
  // Vista Makita sem modelo conhecido não confirma: o mesmo código antigo muda de destino conforme a máquina.
  const validas = trocas.filter((p) => p.fonte !== "vista_makita" || (modelo !== "" && valeNoModelo(p, modelo)));
  const r = resolverDePara(codigoPedido, validas, modeloMaquina);
  const chaves = new Set([r.codigo, ...r.caminho.map((c) => c.para)]);
  for (const p of validas) if (chaves.has(p.novo)) chaves.add(p.antigo);
  return { chaves, novo: r.caminho.length && r.atual !== r.codigo ? r.atualTexto : null };
}

// ---------------- peça de outra versão da máquina ----------------

const PALAVRAS_FRACAS = new Set(["DE", "DA", "DO", "DAS", "DOS", "COM", "SEM", "E", "P", "PARA", "MAKITA", "BOSCH", "COMPLETO", "COMPLETA", "CONJ", "CONJUNTO"]);

export function palavrasPeca(nome: string | null | undefined): string[] {
  return String(nome ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length >= 3 && !PALAVRAS_FRACAS.has(w) && !/^\d+$/.test(w) && !/^[A-Z0-9]*\d[A-Z0-9]*\d{3,}/.test(w));
}

/**
 * Peça da vista com nome parecido (para "peça de outra versão"). Exige a 1ª palavra
 * forte igual e metade das palavras em comum. Devolve a mais parecida ou null.
 */
export function pecaParecidaNaVista<T extends { nome: string | null; codigo: string }>(nome: string | null | undefined, vista: T[]): T | null {
  const a = palavrasPeca(nome);
  if (!a.length) return null;
  let melhor: { p: T; nota: number } | null = null;
  for (const p of vista) {
    const b = palavrasPeca(p.nome);
    if (!b.length || b[0].slice(0, 5) !== a[0].slice(0, 5)) continue;
    const comuns = a.filter((w) => b.some((x) => x.slice(0, 5) === w.slice(0, 5))).length;
    const nota = comuns / Math.max(a.length, b.length);
    if (nota >= 0.5 && (!melhor || nota > melhor.nota)) melhor = { p, nota };
  }
  return melhor?.p ?? null;
}

/** Códigos de peça escritos na pergunta (Bosch 10 caracteres, Makita 123456-7) com o de/para de cada um. */
export function codigosNaPergunta(texto: string): string[] {
  const achados = String(texto ?? "").toUpperCase().match(/\b(?:[0-9][0-9A-Z]{9}|F0[0-9A-Z]{8}|[0-9A-Z]{6}-[0-9A-Z]|[0-9]{6,7}[A-Z]?)\b/g) ?? [];
  return [...new Set(achados)].slice(0, 30);
}

