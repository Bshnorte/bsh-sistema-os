// Etiqueta da OS para a Argox OS-214 plus (linguagem PPLA), IGUAL à que o Make imprime nas
// boas-vindas (cenário 7083441): 2 etiquetas iguais lado a lado com nº da OS, data de entrada,
// nome do cliente e máquina (24 letras, maiúsculas, sem acento).

export type DadosEtiqueta = { numero: string; data: string | null; cliente: string | null; equipamento: string | null };

const STX = "\x02";
const SOH = "\x01";
const CRLF = "\r\n";

/** Maiúsculas sem acento e sem caracteres que a impressora não entende, cortado em 24 letras. */
export function textoEtiqueta(texto: string | null | undefined, max = 24): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\|/g, " ")
    .toUpperCase()
    .trim()
    .slice(0, max);
}

/** Só a 1ª linha do campo equipamento do Bling (como o Make). */
export function primeiraLinha(texto: string | null | undefined): string {
  return String(texto ?? "").split("\n")[0].trim();
}

/** AAAA-MM-DD (ou data com hora) → DD/MM/AAAA. */
export function dataEtiqueta(data: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data ?? ""));
  return m && m[1] !== "0000" ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Comandos PPLA da etiqueta (texto puro; vai em base64 para o PrintNode). */
export function comandosEtiqueta(d: DadosEtiqueta): string {
  const numero = textoEtiqueta(d.numero, 12);
  const data = dataEtiqueta(d.data);
  const nome = textoEtiqueta(d.cliente);
  const eq = textoEtiqueta(primeiraLinha(d.equipamento));
  const coluna = (x: string) => [
    `141100002350${x}OS ${numero}`,
    `121100001700${x}Entrada: ${data}`,
    `121100001050${x}${nome}`,
    `121100000400${x}${eq}`,
  ];
  const linhas = [
    `${STX}n`, `${STX}M1500`, `${STX}O0220`, `${STX}V0`, `${STX}f322`, `${SOH}D`, `${STX}L`, "m", "D11", "H15",
    ...coluna("040"), ...coluna("490"),
    "Q0001", "E",
  ];
  return linhas.join(CRLF) + CRLF;
}

export function etiquetaBase64(d: DadosEtiqueta): string {
  return Buffer.from(comandosEtiqueta(d), "latin1").toString("base64");
}

export type EstadoEtiqueta = "enviando" | "na_fila" | "impressa" | "falhou" | "sem_conexao";

/** Estado do trabalho no PrintNode → estado mostrado na tela. "done" = entregue à impressora. */
export function estadoDoTrabalho(estado: string | null | undefined): EstadoEtiqueta {
  const e = String(estado ?? "").toLowerCase();
  if (e === "done") return "impressa";
  if (e === "error" || e === "expired" || e === "deleted") return "falhou";
  return "na_fila";
}

export const TEXTO_ESTADO: Record<EstadoEtiqueta, string> = {
  enviando: "Enviando para a Argox…",
  na_fila: "Na fila: a Argox ainda não recebeu (computador dela sem internet?)",
  impressa: "Enviada para a Argox",
  falhou: "Não imprimiu",
  sem_conexao: "Computador da Argox desligado ou sem internet",
};

/** Segundos que o PrintNode guarda o trabalho se não conseguir imprimir (não sai horas depois). */
export const VALIDADE_SEGUNDOS = 600;
