// Copiar imagem para colar na conversa. A área de transferência só aceita PNG, e a promessa vai dentro do item porque
// o Safari exige que a cópia comece no clique.
// `desenho`: medidas do arquivo (o SVG da Makita não traz as próprias) e o que vai por cima, nessas medidas.
type Desenhar = (c: CanvasRenderingContext2D) => void;
const MAX_LADO = 1600;

type Desenho = { largura: number; altura: number; porCima: Desenhar };

export async function copiarImagem(url: string, desenho?: Desenho): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": montarImagem(url, desenho, "image/png") })]);
}
/** A mesma imagem em JPG, menor, para mandar pela conversa. */
export const imagemParaMandar = (url: string, desenho?: Desenho): Promise<Blob> => montarImagem(url, desenho, "image/jpeg");

async function montarImagem(url: string, desenho: Desenho | undefined, tipo: "image/png" | "image/jpeg"): Promise<Blob> {
  const img = await carregar(url), L = desenho?.largura ?? img.naturalWidth, A = desenho?.altura ?? img.naturalHeight, escala = Math.min(1, MAX_LADO / Math.max(L, A));
  const tela = document.createElement("canvas");
  tela.width = Math.round(L * escala); tela.height = Math.round(A * escala);
  const c = tela.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, tela.width, tela.height); // desenho com fundo transparente ficaria preto no WhatsApp
  c.drawImage(img, 0, 0, tela.width, tela.height);
  if (desenho) { c.scale(escala, escala); desenho.porCima(c); }
  return new Promise<Blob>((ok, falha) => tela.toBlob((b) => (b ? ok(b) : falha(new Error("sem imagem"))), tipo, 0.88));
}
/** Baixa primeiro e desenha do próprio navegador: imagem de outro endereço travaria a cópia. */
async function carregar(url: string): Promise<HTMLImageElement> {
  const r = await fetch(url);
  if (!r.ok) throw new Error("imagem não abriu");
  const local = URL.createObjectURL(await r.blob()), img = new Image();
  img.src = local;
  try { await img.decode(); } finally { URL.revokeObjectURL(local); }
  return img;
}
