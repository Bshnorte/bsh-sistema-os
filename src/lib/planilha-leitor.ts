// Leitor de planilhas Excel (.xlsx e .xlsb) feito para rodar no navegador.
// Usado no envio das planilhas da Makita (aba Makita / Bling) e na lista de
// "Várias peças de uma vez". Só lê a PRIMEIRA aba e devolve os valores das
// células (texto, número ou verdadeiro/falso); fórmulas valem o último
// resultado gravado no arquivo.
//
// Por que não uma biblioteca pronta: a planilha de máquinas da Makita chega
// com o "zip" fora do padrão (nomes minúsculos e barras invertidas), e a de
// peças vem em .xlsb (binário). Aqui os dois casos são tratados.

import { unzipSync, strFromU8 } from "fflate";

export type Celula = string | number | boolean | null;
export type Linhas = Celula[][];

export class ErroPlanilha extends Error {}

/** Abre o arquivo e devolve as linhas da primeira aba (linha 1 = índice 0). */
export function lerPlanilha(bytes: Uint8Array): Linhas {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ErroPlanilha("O arquivo não é uma planilha do Excel (.xlsx ou .xlsb).");
  }
  let bruto: Record<string, Uint8Array>;
  try {
    bruto = unzipSync(bytes);
  } catch {
    throw new ErroPlanilha("Não consegui abrir a planilha (arquivo danificado?).");
  }
  // Nomes normalizados: barra normal e minúsculas.
  const arq = new Map<string, Uint8Array>();
  for (const [nome, dados] of Object.entries(bruto)) arq.set(nome.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase(), dados);

  const binario = arq.has("xl/workbook.bin");
  const aba = caminhoPrimeiraAba(arq, binario);
  const dadosAba = arq.get(aba);
  if (!dadosAba) throw new ErroPlanilha("A planilha não tem nenhuma aba com dados.");

  if (binario) {
    const sst = arq.get("xl/sharedstrings.bin");
    return lerAbaBinaria(dadosAba, sst ? lerTextosBinarios(sst) : []);
  }
  const sst = arq.get("xl/sharedstrings.xml");
  return lerAbaXml(strFromU8(dadosAba), sst ? lerTextosXml(strFromU8(sst)) : []);
}

function caminhoPrimeiraAba(arq: Map<string, Uint8Array>, binario: boolean): string {
  const padrao = binario ? "xl/worksheets/sheet1.bin" : "xl/worksheets/sheet1.xml";
  const wb = arq.get(binario ? "xl/workbook.bin" : "xl/workbook.xml");
  const rels = arq.get(binario ? "xl/_rels/workbook.bin.rels" : "xl/_rels/workbook.xml.rels");
  if (!wb || !rels || binario) return padrao; // .xlsb: a 1ª aba é sheet1 na prática
  const primeira = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(strFromU8(wb));
  if (!primeira) return padrao;
  const relXml = strFromU8(rels);
  for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    if (attr(tag, "Id") === primeira[1]) {
      const alvo = (attr(tag, "Target") ?? "").replace(/\\/g, "/").toLowerCase();
      return alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo}`;
    }
  }
  return padrao;
}

function attr(tag: string, nome: string): string | undefined {
  const m = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag);
  return m ? m[1] : undefined;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function desescapar(s: string): string {
  // Trechos <![CDATA[...]]> vão como estão; o resto tem entidades XML.
  if (s.includes("<![CDATA[")) {
    return s.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map((p) => (p.startsWith("<![CDATA[") ? p.slice(9, -3) : desescapar(p))).join("");
  }
  return s
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e],
    )
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function textoDoSi(si: string): string {
  // Ignora a parte fonética (<rPh>) e junta os trechos <t>.
  const limpo = si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let t = "";
  for (const m of limpo.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)) t += m[1] ?? "";
  return desescapar(t);
}

function lerTextosXml(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)) out.push(textoDoSi(m[1] ?? ""));
  return out;
}

function colunaDaRef(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function lerAbaXml(xml: string, textos: string[]): Linhas {
  const linhas: Linhas = [];
  let proximaLinha = 0;
  for (const mr of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = attr(mr[1], "r");
    const idx = r ? Number(r) - 1 : proximaLinha;
    proximaLinha = idx + 1;
    const linha: Celula[] = [];
    let proximaCol = 0;
    for (const mc of (mr[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = mc[1];
      const ref = attr(at, "r");
      const col = ref ? colunaDaRef(ref) : proximaCol;
      proximaCol = col + 1;
      const tipo = attr(at, "t") ?? "n";
      const corpo = mc[2] ?? "";
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
      let valor: Celula = null;
      if (tipo === "s") valor = v !== undefined ? textos[Number(v)] ?? null : null;
      else if (tipo === "inlineStr") valor = textoDoSi(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(corpo)?.[1] ?? "");
      else if (tipo === "str") valor = v !== undefined ? desescapar(v) : null;
      else if (tipo === "b") valor = v === "1";
      else if (tipo === "e") valor = null;
      else if (v !== undefined && v !== "") {
        const n = Number(v);
        valor = Number.isFinite(n) ? n : desescapar(v);
      }
      linha[col] = valor;
    }
    linhas[idx] = linha;
  }
  for (let i = 0; i < linhas.length; i++) if (!linhas[i]) linhas[i] = [];
  return linhas;
}

// ---------- .xlsb (formato binário BIFF12) ----------

type Registro = { tipo: number; ini: number; fim: number };

function* registros(b: Uint8Array): Generator<Registro> {
  let p = 0;
  while (p < b.length) {
    let tipo = b[p++];
    if (tipo & 0x80) tipo = (tipo & 0x7f) | ((b[p++] & 0x7f) << 7);
    let tam = 0;
    for (let i = 0; i < 4; i++) {
      const x = b[p++];
      tam |= (x & 0x7f) << (7 * i);
      if (!(x & 0x80)) break;
    }
    yield { tipo, ini: p, fim: p + tam };
    p += tam;
  }
}

function textoLargo(dv: DataView, p: number): string {
  const n = dv.getUint32(p, true);
  let s = "";
  for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(p + 4 + i * 2, true));
  return s;
}

function lerTextosBinarios(b: Uint8Array): string[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: string[] = [];
  for (const r of registros(b)) if (r.tipo === 19) out.push(textoLargo(dv, r.ini + 1)); // BrtSSTItem
  return out;
}

function numeroRk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setInt32(4, v & ~3, true);
    n = dv.getFloat64(0, true);
  }
  return v & 1 ? n / 100 : n;
}

function lerAbaBinaria(b: Uint8Array, textos: string[]): Linhas {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const linhas: Linhas = [];
  let atual: Celula[] = [];
  for (const r of registros(b)) {
    if (r.tipo === 0) { // BrtRowHdr
      atual = [];
      linhas[dv.getUint32(r.ini, true)] = atual;
      continue;
    }
    if (r.tipo < 1 || r.tipo > 11) continue;
    const col = dv.getUint32(r.ini, true);
    const p = r.ini + 8;
    let valor: Celula = null;
    switch (r.tipo) {
      case 2: valor = numeroRk(dv.getInt32(p, true)); break; // BrtCellRk
      case 4: case 10: valor = b[p] !== 0; break; // bool
      case 5: case 9: valor = dv.getFloat64(p, true); break; // número / fórmula número
      case 6: case 8: valor = textoLargo(dv, p); break; // texto / fórmula texto
      case 7: valor = textos[dv.getUint32(p, true)] ?? null; break; // texto compartilhado
      default: valor = null; // vazio ou erro
    }
    atual[col] = valor;
  }
  for (let i = 0; i < linhas.length; i++) if (!linhas[i]) linhas[i] = [];
  return linhas;
}
