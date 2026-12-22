// Busca de máquinas (gestor, 22/12/2026): o modelo é achado com ou sem espaço e com ou sem
// hífen, em qualquer tela. "GBH 2-24D", "GBH 2 24D", "GBH2-24D" e "GBH2 24D" são a mesma busca;
// "HW101" e "HW 101" também. Funções puras: valem no navegador, no servidor e nos testes
// (testes/busca-maquina.mts). Toda busca por máquina deve passar por aqui.

/** Texto comparado só por letras e números, maiúsculo e sem acento: "GBH 2-24 D" → "GBH224D". */
export function chaveBusca(texto: string | null | undefined): string {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const separar = (texto: string | null | undefined) =>
  String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

const TENSAO = /^(110|127|220|230)V?$/;
// Palavras curtas que não são sufixo nem começo de modelo.
const NAO_SUFIXO = new Set(["V", "DE", "DA", "DO", "DAS", "DOS", "E", "A", "O", "COM", "SEM", "PARA", "BIV"]);

/** Uma parte da busca: palavra solta ("MARTELETE") ou modelo já junto ("GBH224"), com o sufixo digitado separado ("D"). */
type Parte = { chave: string; sufixo: string; modelo: boolean };

/**
 * Separa o que foi digitado em palavras e modelos. O modelo junta as letras do começo (até 3),
 * os números seguidos e o sufixo curto: "martelete gbh 2 24 d 220v" → MARTELETE, GBH224+D, 220V.
 */
function partesDaBusca(termo: string): Parte[] {
  const p = separar(termo);
  const partes: Parte[] = [];
  for (let i = 0; i < p.length; i++) {
    let chave = p[i];
    const comeco = /^[A-Z]{1,3}$/.test(chave) && !NAO_SUFIXO.has(chave) && /^\d/.test(p[i + 1] ?? "");
    if (comeco) chave += p[++i];
    if (!/\d/.test(chave) || (!comeco && TENSAO.test(chave))) { partes.push({ chave, sufixo: "", modelo: false }); continue; }
    // Tensão e número comprido (nº de OS) depois do modelo não fazem parte dele.
    while (/^\d/.test(p[i + 1] ?? "") && !TENSAO.test(p[i + 1]) && !/^\d{5,}$/.test(p[i + 1])) chave += p[++i];
    const s = p[i + 1] ?? "";
    const sufixo = /^[A-Z]{1,3}$/.test(s) && !NAO_SUFIXO.has(s) && !/^\d/.test(p[i + 2] ?? "") ? s : "";
    if (sufixo) i++;
    partes.push({ chave, sufixo, modelo: true });
  }
  return partes;
}

/** Devolve o teste da busca: o texto da máquina tem tudo o que foi digitado, com o modelo seguido? */
export function combinaMaquina(termo: string): (alvo: string) => boolean {
  const partes = partesDaBusca(termo);
  const inteira = chaveBusca(termo);
  return (alvo) => {
    if (!inteira) return true;
    const junto = chaveBusca(alvo);
    if (junto.includes(inteira)) return true;
    return partes.every((p) =>
      junto.includes(p.chave + p.sufixo) || (p.sufixo !== "" && junto.includes(p.chave) && separar(alvo).includes(p.sufixo)));
  };
}

/**
 * Filtra a lista pela busca. Se nada tiver o modelo seguido, aceita os pedaços separados
 * ("GWS 180" ou "GWS180" acha GWS 22-180), do mesmo jeito com ou sem espaço e hífen.
 */
export function filtrarMaquinas<T>(lista: T[], texto: (item: T) => string, termo: string): T[] {
  const combina = combinaMaquina(termo);
  const certas = lista.filter((x) => combina(texto(x)));
  if (certas.length) return certas;
  const pedacos = partesDaBusca(termo).flatMap((p) => (p.modelo ? (p.chave + p.sufixo).match(/[A-Z]+|\d+/g) ?? [] : [p.chave]));
  if (!pedacos.length) return [];
  return lista.filter((x) => { const junto = chaveBusca(texto(x)); return pedacos.every((p) => junto.includes(p)); });
}

const NO_MODELO = (p: Parte) => p.modelo && /[A-Z]/.test(p.chave + p.sufixo) && /^([A-Z]|\d{4})/.test(p.chave);

/** A busca com os modelos juntos ("martelete HR 2470" → "MARTELETE HR2470"), como estão na planilha Makita. */
export function modelosJuntos(termo: string): string {
  const partes = partesDaBusca(termo);
  return partes.some(NO_MODELO) ? partes.map((p) => p.chave + p.sufixo).join(" ") : termo.trim();
}

/**
 * Grafias do modelo para procurar num lugar que só compara o texto como foi escrito (nome do
 * produto no Bling). `modelos`: nomes conhecidos (Biblioteca), que dizem onde vai o hífen quando
 * a pessoa digita tudo junto ("GBH224D" → "GBH 2-24 D"). A primeira é a digitada; no máximo 6.
 */
export function grafiasDaBusca(termo: string, modelos: string[] = []): string[] {
  const digitada = termo.trim().replace(/\s+/g, " ");
  if (!digitada) return [];
  const partes = partesDaBusca(termo);
  const alvo = partes.find(NO_MODELO);
  if (!alvo) return [digitada];
  const chave = alvo.chave + alvo.sufixo;
  const trocar = (m: string) => partes.map((p) => (p === alvo ? m : p.chave + p.sufixo)).join(" ");
  const letras = /^[A-Z]*/.exec(chave)![0];

  // Onde vai o hífen: do que foi digitado; se veio tudo junto, do nome conhecido.
  const comHifen = (texto: string) => separar(texto).join(" ").replace(/([0-9][A-Z]*) (?=\d)/g, "$1-");
  const recortar = (texto: string): string | null => {
    // Pedaço de "GBH 2-24 D" com as mesmas letras e números de `chave`, sem espaços, com hífens.
    const t = comHifen(texto).replace(/ /g, "");
    const inicio = t.replace(/-/g, "").indexOf(chave);
    if (inicio < 0) return null;
    let n = 0, saida = "";
    for (const c of t) {
      if (c === "-") { if (n > inicio && n < inicio + chave.length) saida += c; continue; }
      if (n >= inicio && n < inicio + chave.length) saida += c;
      n++;
    }
    return saida;
  };
  let junto = recortar(termo) ?? chave;
  if (!junto.includes("-")) {
    const nomes = modelos.filter((m) => chaveBusca(m).startsWith(chave)).sort((a, b) => chaveBusca(a).length - chaveBusca(b).length);
    junto = nomes.map(recortar).find((m) => m?.includes("-")) ?? junto;
  }
  const corpo = junto.slice(letras.length);
  const solto = letras ? corpo.replace(/(\d)([A-Z]+)$/, "$1 $2") : corpo.replace(/^(\d+)(?=[A-Z])/, "$1 ");
  const comeco = letras ? `${letras} ` : "";
  return [...new Set([digitada.toUpperCase(), ...[comeco + corpo, comeco + solto, chave, letras + corpo, letras + solto].map(trocar)])];
}
