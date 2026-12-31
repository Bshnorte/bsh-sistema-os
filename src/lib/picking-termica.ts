// Picking e folha de coleta para a térmica do PCP (MP-4200 TH, bobina de 80 mm, gestor, 26/12/2026).
// Vai em comandos ESC/POS crus pelo PrintNode, sem depender do tamanho de papel do Windows.
// Manual: ESC @ volta ao modo gravado na impressora; GS F9 20 01 põe ESC/POS só neste trabalho
// (não grava nada nela) e GS F9 1F 31 devolve o modo de antes.

import { ordemRota, porParada } from "./rota-estoque.ts";
import { type Reservas, sacolasDaPeca, textoTresNumeros } from "./reservas.ts";

export type PecaTermica = { chave: string; codigo: string; nome: string; qtd: number; tem?: number; sit: string; local: string; saldo: number | null };
export type FolhaTermica = { n: string; maq: string; sacola: number; saida: string; pecas: PecaTermica[] };
/** `sacolas`: por peça, todas as sacolas onde ela está, também as deste lote. null = não consegui ler. */
export type PapelTermica = { folhas: FolhaTermica[]; lote: number | null; sacolas: Reservas | null };
export type TipoPapel = "tudo" | "coleta" | "pickings";

/** Letras por linha no tamanho normal (a fonte mais larga, de 14 pontos, cabe 41). */
export const COLUNAS = 40;
export const INICIO = "\x1b@\x1d\xf9\x20\x01\x1bt\x02";
export const FIM = "\x1d\xf9\x1f1";
// O corte fica acima da cabeça: sem avançar, cortaria as últimas linhas.
export const CORTE = "\n\n\n\n\n\x1bi";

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
export function linha(t: unknown, vezes = 1, negrito = false): string {
  const l = quebrar(textoTermica(t), Math.floor(COLUNAS / vezes));
  if (!l.length) return "";
  const n = vezes - 1;
  return `\x1d!${String.fromCharCode(n * 16 + n)}\x1bE${negrito ? "\x01" : "\x00"}${l.join("\n")}\n\x1d!\x00\x1bE\x00`;
}
export const RISCO = `${"-".repeat(COLUNAS)}\n`;
const un = (q: number) => String(q).replace(".", ",");
/** Os três números em letra pequena: "estoque 4, livres 3, sacolas S3/1" (gestor, 28/12/2026). */
export const textoEstoque = (p: { chave: string; saldo: number | null }, sacolas: Reservas | null): string => textoTresNumeros(p.saldo, sacolasDaPeca(sacolas, p.chave));
export const SEM_SACOLAS = "ATENÇÃO: não consegui ler as sacolas. O estoque pode incluir peça já separada.";
const semSacolas = (s: Reservas | null): string => (s ? "" : linha(SEM_SACOLAS, 1, true));

function picking(f: FolhaTermica, ordem: number, { lote, sacolas }: PapelTermica): string {
  return linha(`S${f.sacola}`, 8, true) + linha(`OS ${f.n}`, 4, true) + (lote ? RISCO + linha(`${ordem}º / LOTE ${lote}`, 3, true) + RISCO : "")
    + linha(f.maq, 1, true) + linha(f.saida.charAt(0).toUpperCase() + f.saida.slice(1)) + semSacolas(sacolas)
    + (f.pecas.length ? [...f.pecas].sort(ordemRota).map((p) => RISCO + linha(p.local || "sem local", 2, true) + linha(p.nome) + linha(`${p.codigo ? `${p.codigo}, ` : ""}${un(p.qtd)} un.`, 1, true) + linha(textoEstoque(p, sacolas))).join("") : RISCO + linha("Sem peça para trocar."))
    + CORTE;
}

export type LinhaColeta = { local: string; nome: string; codigo: string; qtd: number; saldo: number | null; chave: string };
/** A mesma peça de várias OS é pega de uma vez só, na ordem do caminho pelo estoque; quem não tem local vai para o fim. */
export function juntarColeta(folhas: Pick<FolhaTermica, "pecas">[]): LinhaColeta[] {
  const m = new Map<string, LinhaColeta>();
  for (const f of folhas) for (const p of f.pecas) {
    if (p.sit === "ok" || p.sit === "marcus" || p.sit === "comprada") continue;
    const x = m.get(p.chave) ?? { chave: p.chave, local: p.local, nome: p.nome, codigo: p.codigo, qtd: 0, saldo: p.saldo };
    x.qtd += p.qtd - (p.tem ?? 0);
    m.set(p.chave, x);
  }
  return [...m.values()].sort(ordemRota);
}

function coleta(d: PapelTermica): string {
  const l = juntarColeta(d.folhas);
  return linha(d.lote ? "SUPERMERCADO" : "SEPARAR", 3, true) + linha(d.lote ? `LOTE ${d.lote}` : `OS ${d.folhas[0]?.n ?? ""}`, 3, true) + semSacolas(d.sacolas)
    + (l.length ? porParada(l).map((g) => RISCO + linha(g.titulo.toUpperCase(), 1, true) + g.itens.map((p) => RISCO + linha(p.local || "sem local", 2, true) + linha(p.nome) + linha(p.codigo) + linha(`Pegar ${un(p.qtd)}`, 2, true) + linha(textoEstoque(p, d.sacolas))).join("")).join("") : RISCO + linha("Nada para pegar."))
    + CORTE;
}

export function comandosPicking(d: PapelTermica, tipo: TipoPapel): string {
  return INICIO + (tipo !== "pickings" ? coleta(d) : "") + (tipo !== "coleta" ? d.folhas.map((f, i) => picking(f, i + 1, d)).join("") : "") + FIM;
}
export function pickingBase64(d: PapelTermica, tipo: TipoPapel): string {
  return Buffer.from(comandosPicking(d, tipo), "latin1").toString("base64");
}

/** Impressora que não é a térmica: comando cru sairia como lixo ou se perderia. */
export function impressoraErrada(nome: string): boolean {
  return /argox|pdf|xps|onenote|fax|anydesk/i.test(nome);
}

/** Papel de exemplo para testar a impressora sem mexer em OS nenhuma. */
const naSacola = (sacola: number, qtd: number) => ({ sacola, qtd, n: String(sacola), maq: "", saida: null, origem: "Estoque", conta: true });
export const PAPEL_TESTE: PapelTermica = {
  lote: null, sacolas: { a: [naSacola(5, 2), naSacola(9, 1)] },
  folhas: [{ n: "00000", maq: "TESTE DA IMPRESSORA DO PICKING", sacola: 7, saida: "sai seg 28/12, 10h", pecas: [
    { chave: "a", codigo: "643563-9", nome: "ESCOVA DE CARVÃO, PEÇA DE EXEMPLO", qtd: 2, sit: "", local: "G3 PT98", saldo: 8 },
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
  lote: null, sacolas: {},
  folhas: [{ ...PAPEL_TESTE.folhas[0], maq: "TESTE COM 10 PEÇAS", pecas: EXEMPLO.map(([codigo, nome, qtd, local]) => ({ chave: codigo, codigo, nome, qtd, sit: "", local, saldo: 1 })) }],
};
