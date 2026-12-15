// Biblioteca técnica: vistas explodidas da Makita (Web-MSI, makita-msi.com).
// Funções puras: valem no navegador, no servidor e nos testes (testes/biblioteca.mts).
//
// O site da Makita exige login e cada leitura de dados leva a chave da sessão,
// então o coletor (scripts/coletor-makita.js) lê a TABELA que o site mostra na
// tela, no Chrome logado do gestor, e o desenho (endereço aberto, sem login).
// Um desenho por modelo vale para todas as configurações e tensões; a tensão
// vem em cada linha (127V/220V; o site chama 127V de 115V às vezes). Aqui o
// modelo vira uma versão por tensão (127V e 220V), como na Bosch, ou uma só
// quando nenhuma peça depende da tensão (bateria).

import { chaveCodigo, chaveModelo, type PecaLida, type VersaoLida } from "./biblioteca.ts";

/** Origem aceita para receber dados da Makita na tela de importação. */
export const ORIGEM_MAKITA = "https://makita-msi.com";
/** Endereço dos desenhos da Makita (abre sem login). */
export const ORIGEM_DESENHOS_MAKITA = "https://contents.makmate.com";
/** Tipo da mensagem que o coletor Makita manda à tela de importação. */
export const TIPO_MENSAGEM_MAKITA = "bsh-biblioteca-makita";

/** Uma linha da tabela do site (como aparece na tela). */
export type LinhaMakita = {
  item: string;
  codigo: string;
  descricao: string;
  cor?: string;
  intercambiabilidade?: string;
  quantidade?: string;
  infotec?: string;
  observacao?: string;
  novoAntigo?: string;
  modelo?: string;
};

/** Número escrito no desenho e a caixa dele, em pixels da imagem gravada. */
export type NumeroDesenho = { n: string; x1: number; y1: number; x2: number; y2: number };

export type ColetaMakita = {
  modelo: string;
  descricao: string;
  pais: string;
  origemUrl: string;
  paginas: { pagina: number; imagemUrl: string; largura: number; altura: number; numeros: NumeroDesenho[] }[];
  linhas: LinhaMakita[];
};

const txt = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Faixa de tensão escrita na observação: "127V"/"115V" → 127V; "220V"/"220-240V" → 220V; outra coisa → "". */
export function tensaoDaLinhaMakita(obs: string | null | undefined): "127V" | "220V" | "" {
  const t = String(obs ?? "").toUpperCase();
  if (/\b(220|230|240)\s*(-\s*2\d0\s*)?V\b/.test(t)) return "220V";
  if (/\b(100|110|115|120|127)\s*(-\s*1\d\d\s*)?V\b/.test(t)) return "127V";
  return "";
}

/** "014-1" → { numero: "14", geracao: 1 }; "013-1A"/"013-1E" (letra = variante da
 * configuração, ex. GA7020 x GA7020BR) → { numero: "13", geracao: 1 };
 * "C10"/"F05"/"A01" → tipo da linha sem número no desenho. */
export function lerItemMakita(item: string): { tipo: "principal" | "conjunto" | "acessorio" | "embalagem" | "outro"; numero: string; geracao: number } {
  const t = txt(item, 20).toUpperCase();
  const m = /^(\d{1,4})(?:-(\d+))?[A-Z]?$/.exec(t);
  if (m) return { tipo: "principal", numero: String(Number(m[1])), geracao: Number(m[2] ?? 0) };
  const g = /-(\d+)$/.exec(t);
  const geracao = g ? Number(g[1]) : 0;
  if (t.startsWith("C")) return { tipo: "conjunto", numero: "", geracao };
  if (t.startsWith("F")) return { tipo: "acessorio", numero: "", geracao };
  if (t.startsWith("A")) return { tipo: "embalagem", numero: "", geracao };
  return { tipo: "outro", numero: "", geracao };
}

const ehAntiga = (l: LinhaMakita) => txt(l.novoAntigo, 5).includes("*");
const semTraco = (v?: string) => {
  const t = txt(v, 60);
  return t === "-" ? "" : t;
};

/**
 * Transforma a coleta de um modelo Makita em versões da biblioteca:
 * 127V e 220V quando há peças que dependem da tensão; senão uma só.
 * - Posição = número do desenho (014-1 → 14); itens de conjunto (C10),
 *   acessórios (F05) e maleta/etiquetas (A01) ficam com o próprio rótulo.
 * - Geração antiga (marcada * no site) aponta para a mais nova da mesma
 *   posição como substituta; se o código é o mesmo, a linha antiga sai.
 * - Só uma linha por número recebe o ponto clicável no desenho (a atual).
 */
export function lerColetaMakita(dados: unknown): VersaoLida[] {
  if (!dados || typeof dados !== "object") throw new Error("Dados da Makita vazios.");
  const d = dados as ColetaMakita;
  const modelo = txt(d.modelo, 40).toUpperCase();
  const base = chaveCodigo(modelo);
  if (!/^[A-Z0-9]{3,16}$/.test(base)) throw new Error("Modelo da Makita não veio nos dados.");
  const paginas = Array.isArray(d.paginas) ? d.paginas : [];
  if (paginas.length === 0 || paginas.length > 50) throw new Error(`Vista explodida sem desenho (${modelo}).`);
  for (const p of paginas) {
    if (!String(p.imagemUrl ?? "").startsWith(`${ORIGEM_DESENHOS_MAKITA}/`)) throw new Error(`Endereço do desenho fora do site da Makita (${modelo}).`);
  }
  const linhas = (Array.isArray(d.linhas) ? d.linhas : []).filter((l) => l && chaveCodigo(l.codigo).length > 0);
  if (linhas.length === 0) throw new Error(`Lista de peças vazia (${modelo}).`);
  if (linhas.length > 2000) throw new Error("Lista de peças grande demais.");

  // Item de conjunto (C10) pertence ao último item principal acima dele.
  let pai = "";
  const anotadas = linhas.map((l) => {
    const it = lerItemMakita(l.item);
    if (it.tipo === "principal") pai = `${it.numero}|${l.codigo}`;
    return { l, it, pai: it.tipo === "conjunto" ? pai : "", // A tensão vem na Observação ou, em várias máquinas, no nome ("Conjunto de armadura 115V").
    tensao: tensaoDaLinhaMakita(l.observacao) || tensaoDaLinhaMakita(l.descricao) };
  });

  const comTensao = new Set(anotadas.map((a) => a.tensao).filter(Boolean));
  const ehBateria = /bateria/i.test(String(d.descricao ?? ""));
  const faixas: ("127V" | "220V" | "")[] = comTensao.size ? (["127V", "220V"] as const).filter((t) => comTensao.has(t)) : [""];

  // Ponto no desenho por número (o primeiro que aparece, se o número se repete).
  const pontos = new Map<string, NumeroDesenho & { pagina: number }>();
  for (const p of paginas) {
    for (const n of Array.isArray(p.numeros) ? p.numeros : []) {
      const k = String(n.n ?? "").trim();
      if (/^\d{1,4}$/.test(k) && !pontos.has(String(Number(k)))) pontos.set(String(Number(k)), { ...n, pagina: Number(p.pagina) || 1 });
    }
  }
  const paginaUnica = Number(paginas[0].pagina) || 1;

  return faixas.map((faixa) => {
    const daFaixa = anotadas.filter((a) => !a.tensao || !faixa || a.tensao === faixa);
    // Geração mais nova (sem *) de cada número principal.
    const atual = new Map<string, LinhaMakita>();
    for (const a of daFaixa) {
      if (a.it.tipo !== "principal" || ehAntiga(a.l)) continue;
      const k = a.it.numero;
      const antes = atual.get(k);
      const gAntes = antes ? lerItemMakita(antes.item).geracao : -1;
      if (a.it.geracao >= gAntes) atual.set(k, a.l);
    }
    const comPonto = new Set<string>();
    const vistas = new Set<string>();
    const pecas: PecaLida[] = [];
    for (const a of daFaixa) {
      const { l, it } = a;
      const codigoFormatado = txt(l.codigo, 40).toUpperCase();
      const codigo = chaveCodigo(codigoFormatado).slice(0, 40);
      // Mesma posição e mesmo código repetidos (geração nova sem mudar a peça): uma linha só.
      const chaveLinha = `${it.tipo === "principal" ? it.numero : txt(l.item, 20)}|${codigo}`;
      if (vistas.has(chaveLinha)) continue;
      let substituto: LinhaMakita | null = null;
      if (ehAntiga(l) && it.tipo === "principal") {
        const nova = atual.get(it.numero);
        if (nova) {
          if (chaveCodigo(nova.codigo) === codigo) continue; // mesma peça, só mudou a revisão: fica a linha atual
          substituto = nova;
        }
      }
      vistas.add(chaveLinha);
      const obs: string[] = [];
      if (it.tipo === "conjunto") {
        const [num, cod] = a.pai.split("|");
        obs.push(num ? `vem no conjunto da posição ${num}${cod ? ` (${cod})` : ""}` : "item de conjunto");
      }
      if (it.tipo === "acessorio") obs.push("acessório");
      if (it.tipo === "embalagem") obs.push("maleta/embalagem/etiqueta");
      if (ehAntiga(l) && !substituto) obs.push("versão antiga");
      const cor = semTraco(l.cor);
      if (cor) obs.push(`cor ${cor.toLowerCase()}`);
      const obsSite = semTraco(l.observacao);
      if (obsSite && !tensaoDaLinhaMakita(obsSite)) obs.push(obsSite);
      const cfg = semTraco(l.modelo);
      if (cfg) obs.push(`só ${cfg}`);
      const info = semTraco(l.infotec);
      if (info) obs.push(`boletim ${info}`);

      let ponto: (NumeroDesenho & { pagina: number }) | undefined;
      if (it.tipo === "principal" && !ehAntiga(l) && !comPonto.has(it.numero)) {
        ponto = pontos.get(it.numero);
        if (ponto) comPonto.add(it.numero);
      }
      const qtd = Number(String(l.quantidade ?? "").replace(",", "."));
      pecas.push({
        pagina: ponto?.pagina ?? (it.tipo === "principal" ? pontos.get(it.numero)?.pagina ?? paginaUnica : paginaUnica),
        ordem: pecas.length + 1,
        posicao: it.tipo === "principal" ? it.numero : txt(l.item, 20).toUpperCase(),
        codigo,
        codigoFormatado,
        nome: txt(l.descricao, 200),
        quantidade: Number.isFinite(qtd) && qtd > 0 ? qtd : null,
        xMin: ponto ? Math.round(ponto.x1) : null,
        xMax: ponto ? Math.round(ponto.x2) : null,
        yMin: ponto ? Math.round(ponto.y1) : null,
        yMax: ponto ? Math.round(ponto.y2) : null,
        substitutoCodigo: substituto ? chaveCodigo(substituto.codigo).slice(0, 40) : null,
        substitutoFormatado: substituto ? txt(substituto.codigo, 40).toUpperCase() : null,
        substitutoNome: substituto ? txt(substituto.descricao, 200) : null,
        observacao: txt(obs.join(" · "), 300),
        precoReferencia: null,
      });
    }
    const sufixo = faixa ? faixa : "";
    return {
      origemId: modelo,
      modelo,
      codigo: `${base}${sufixo}`.slice(0, 20),
      codigoFormatado: faixa ? `${modelo} ${faixa}` : modelo,
      tensao: faixa || (ehBateria ? "Bateria" : ""),
      pais: txt(d.pais || "BR", 10),
      descricao: txt(d.descricao, 200),
      paginas: paginas.map((p) => ({
        pagina: Number(p.pagina) || 1,
        imagemUrl: String(p.imagemUrl),
        pecas: pecas.filter((x) => x.pagina === (Number(p.pagina) || 1)),
      })),
    };
  });
}

/** Apelido padrão do modelo Makita (só letras e números). */
export const apelidoMakita = (modelo: string) => chaveModelo(modelo);

const PALAVRAS_FORA = /^(\d{2,3}V|\d+(MM|CM|W|KG|AH|RPM|HZ)|\d{4,}|NR\d+|OS\d+)$/;

/**
 * Modelos Makita escritos no equipamento da OS ("MARTELETE HR2470 220V MAKITA" → ["HR2470"]).
 * Só olha a 1ª linha e só quando ela fala Makita. Modelo = letras+números com
 * pelo menos 3 dígitos (HR2470, 9557HN, DHP490, HM0871C, M8701B).
 */
export function modelosMakitaNoTexto(texto: string | null | undefined): string[] {
  const linha = String(texto ?? "").split("\n")[0].normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (!/\bMAKITA\b/.test(linha)) return [];
  const achados = linha
    .replace(/(\d)\s*-\s*([A-Z])/g, "$1$2")
    .replace(/\b([A-Z]{1,4})\s*-\s*(\d)/g, "$1$2")
    .split(/[^A-Z0-9]+/)
    .filter((p) => /^[A-Z]{0,4}\d{3,5}[A-Z]{0,4}\d?$/.test(p) && (p.match(/\d/g) ?? []).length >= 3 && /[A-Z]/.test(p) && !PALAVRAS_FORA.test(p));
  return [...new Set(achados)];
}

/** Conta OS por modelo Makita e tensão escrita (127V/220V; sem tensão = "").  */
export function contarModelosMakita(textos: (string | null)[], tensaoDoTexto: (t: string) => string | null): { modelo: string; total: number; v127: number; v220: number }[] {
  const m = new Map<string, { modelo: string; total: number; v127: number; v220: number }>();
  for (const t of textos) {
    for (const modelo of modelosMakitaNoTexto(t)) {
      const c = m.get(modelo) ?? { modelo, total: 0, v127: 0, v220: 0 };
      c.total++;
      const v = tensaoDoTexto(String(t ?? "").split("\n")[0]);
      if (v === "127V") c.v127++;
      if (v === "220V") c.v220++;
      m.set(modelo, c);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.modelo.localeCompare(b.modelo));
}
