// Fotos que estão no bloco Fotos da tela de atendimento, para a seção Condição física
// mostrar as MESMAS fotos (nada é enviado nem gravado de novo). Só no navegador.

export type FotoNaTela = { url: string; rotulo: string };

const VAZIA: FotoNaTela[] = [];
let fotos: FotoNaTela[] = VAZIA;
const ouvintes = new Set<() => void>();

export function publicarFotosDaTela(lista: FotoNaTela[]) {
  fotos = lista.length ? lista : VAZIA;
  ouvintes.forEach((f) => f());
}
export const fotosDaTela = () => fotos;
export const semFotosDaTela = () => VAZIA;
export function ouvirFotosDaTela(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}
