// Picking e folha de coleta para a térmica do PCP (MP-4200 TH, bobina de 80 mm, gestor, 26/12/2026).
// Vai em comandos ESC/POS crus pelo PrintNode, sem depender do tamanho de papel do Windows.
// Manual: ESC @ volta ao modo gravado na impressora; GS F9 20 01 põe ESC/POS só neste trabalho
// (não grava nada nela) e GS F9 1F 31 devolve o modo de antes.

import { ordemRota, porParada } from "./rota-estoque.ts";
import { textoLivre } from "./reservas.ts";

export type PecaTermica = { chave: string; codigo: string; nome: string; qtd: number; tem?: number; sit: string; local: string; saldo: number | null; livre?: number | null; outras?: string };
export type FolhaTermica = { n: string; maq: string; sacola: number; saida: string; pecas: PecaTermica[] };
export type PapelTermica = { folhas: FolhaTermica[]; lote: number | null };
export type TipoPapel = "tudo" | "coleta" | "pickings";

/** Letras por linha no tamanho normal (a fonte mais larga, de 14 pontos, cabe 41). */
const COLUNAS = 40;
const INICIO = "\x1b@\x1d\xf9\x20\x01\x1bt\x02";
const FIM = "\x1d\xf9\x1f1";
// O corte fica acima da cabeça: sem avançar, cortaria as últimas linhas.
const CORTE = "\n\n\n\n\n\x1bi";

/** Sem acento e sem caractere de comando. */
export function textoTermica(t: unknown): string {
  return String(t ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[–—]/g, "-").replace(/[^\x20-\x7e]/g, " ").replace(/ +/g, " ").trim();
}

/** Quebra por palavra; código comprido sem espaço é cortado na largura. */
export function quebrar(t: string, largura: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (let p of t.split(" ").filter(Boolean)) {
    if (atual && atual.length + 1 + p.length <= largura) { atual += ` ${p}`; continue; }
    if (atual) linhas.push(atual);
    for (; p.length > largura; p = p.slice(largura)) linhas.push(p.slice(0, largura));
    atual = p;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/** Texto num tamanho de 1 a 8 vezes o normal. */
function linha(t: unknown, vezes = 1, negrito = false): string {
  const l = quebrar(textoTermica(t), Math.floor(COLUNAS / vezes));
  if (!l.length) return "";
  const n = vezes - 1;
  return `\x1d!${String.fromCharCode(n * 16 + n)}\x1bE${negrito ? "\x01" : "\x00"}${l.join("\n")}\n\x1d!\x00\x1bE\x00`;
}
const RISCO = `${"-".repeat(COLUNAS)}\n`;
const un = (q: number) => String(q).replace(".", ",");
/** Saldo do Bling em letra pequena, o que está livre e as sacolas que já têm a peça: "estoque 2, nenhuma livre, S2/1 S9/1" (gestor, 26/12). */
export const textoEstoque = (p: { saldo: number | null; livre?: number | null; outras?: string }): string => [p.saldo == null ? "" : `estoque ${un(p.saldo)}`, p.outras && p.livre != null && textoLivre(p.livre), p.outras].filter(Boolean).join(", ");

function picking(f: FolhaTermica, ordem: number, lote: number | null): string {
  return linha(`S${f.sacola}`, 8, true) + linha(`OS ${f.n}`, 4, true) + (lote ? RISCO + linha(`${ordem}º / LOTE ${lote}`, 3, true) + RISCO : "")
    + linha(f.maq, 1, true) + linha(f.saida.charAt(0).toUpperCase() + f.saida.slice(1))
    + (f.pecas.length ? [...f.pecas].sort(ordemRota).map((p) => RISCO + linha(p.local || "sem local", 2, true) + linha(p.nome) + linha(`${p.codigo ? `${p.codigo}, ` : ""}${un(p.qtd)} un.`, 1, true) + linha(textoEstoque(p))).join("") : RISCO + linha("Sem peça para trocar."))
    + CORTE;
}

export type LinhaColeta = { local: string; nome: string; codigo: string; qtd: number; saldo: number | null; livre?: number | null; outras?: string };
/** A mesma peça de várias OS é pega de uma vez só, na ordem do caminho pelo estoque; quem não tem local vai para o fim. */
export function juntarColeta(folhas: Pick<FolhaTermica, "pecas">[]): LinhaColeta[] {
  const m = new Map<string, LinhaColeta>();
  for (const f of folhas) for (const p of f.pecas) {
    if (p.sit === "ok" || p.sit === "marcus" || p.sit === "comprada") continue;
    const x = m.get(p.chave) ?? { local: p.local, nome: p.nome, codigo: p.codigo, qtd: 0, saldo: p.saldo, livre: p.livre, outras: p.outras };
    x.qtd += p.qtd - (p.tem ?? 0);
    // A sacola de uma OS do lote não desconta para ela mesma: na lista junta vale o menor livre.
    if (p.livre != null) x.livre = Math.min(x.livre ?? p.livre, p.livre);
    if (p.outras) x.outras = [...new Set([...(x.outras ?? "").split(" "), ...p.outras.split(" ")])].filter(Boolean).join(" ");
    m.set(p.chave, x);
  }
  return [...m.values()].sort(ordemRota);
}

function coleta(d: PapelTermica): string {
  const l = juntarColeta(d.folhas);
  return linha(d.lote ? "SUPERMERCADO" : "SEPARAR", 3, true) + linha(d.lote ? `LOTE ${d.lote}` : `OS ${d.folhas[0]?.n ?? ""}`, 3, true)
    + (l.length ? porParada(l).map((g) => RISCO + linha(g.titulo.toUpperCase(), 1, true) + g.itens.map((p) => RISCO + linha(p.local || "sem local", 2, true) + linha(p.nome) + linha(p.codigo) + linha(`Pegar ${un(p.qtd)}`, 2, true) + linha(p.saldo == null ? `estoque ? ${p.outras ?? ""}` : textoEstoque(p))).join("")).join("") : RISCO + linha("Nada para pegar."))
    + CORTE;
}

export function comandosPicking(d: PapelTermica, tipo: TipoPapel): string {
  return INICIO + (tipo !== "pickings" ? coleta(d) : "") + (tipo !== "coleta" ? d.folhas.map((f, i) => picking(f, i + 1, d.lote)).join("") : "") + FIM;
}
export function pickingBase64(d: PapelTermica, tipo: TipoPapel): string {
  return Buffer.from(comandosPicking(d, tipo), "latin1").toString("base64");
}

/** Impressora que não é a térmica: comando cru sairia como lixo ou se perderia. */
export function impressoraErrada(nome: string): boolean {
  return /argox|pdf|xps|onenote|fax|anydesk/i.test(nome);
}

/** Papel de exemplo para testar a impressora sem mexer em OS nenhuma. */
export const PAPEL_TESTE: PapelTermica = {
  lote: null,
  folhas: [{ n: "00000", maq: "TESTE DA IMPRESSORA DO PICKING", sacola: 7, saida: "sai seg 28/12, 10h", pecas: [
    { chave: "a", codigo: "643563-9", nome: "ESCOVA DE CARVÃO, PEÇA DE EXEMPLO", qtd: 2, sit: "", local: "G3 PT98", saldo: 8, livre: 5, outras: "S5/2 S9/1" },
    { chave: "b", codigo: "F000605097", nome: "INDUZIDO 127V, NOME COMPRIDO PARA CONFERIR A QUEBRA DE LINHA NA BOBINA", qtd: 1, sit: "", local: "", saldo: 0 },
  ] }],
};

const EXEMPLO: [string, string, number, string][] = [
  ["515547-6", "ROTOR COMPLETO 127V", 1, "D5"], ["6292RSF", "ROLAMENTO 629 2RS (210125-4*/210042-8/160090005F/F000615004)", 2, "H5 PT16"],
  ["6072RSF", "ROLAMENTO 607 2RS", 1, "H5 PT23"], ["195001-2", "ESCOVA DE CARVÃO CB-325", 2, "G3 PT98"], ["F000607062", "ESTATOR 127V", 1, "D3"],
  ["1610202024", "BUCHA DE AÇO", 1, "H4 PT93"], ["F016F04460", "VÁLVULA DE RETENÇÃO RVR", 1, "PRAT 3 PT58"], ["1607000C5K", "GRUPO MOTOR ET - 19F7", 1, "LOC 38"],
  ["D-34182-UNI", "PONTEIRO SDS-MAX 400 MM UNITÁRIO", 1, ""], ["1607200", "INTERRUPTOR COM TRAVA E CABO DE LIGAÇÃO 127V", 1, ""],
];
/** O mesmo teste com 10 peças, para ver o tamanho do papel (gestor, 26/12). */
export const PAPEL_TESTE_10: PapelTermica = {
  lote: null,
  folhas: [{ ...PAPEL_TESTE.folhas[0], maq: "TESTE COM 10 PEÇAS", pecas: EXEMPLO.map(([codigo, nome, qtd, local]) => ({ chave: codigo, codigo, nome, qtd, sit: "", local, saldo: 1 })) }],
};
