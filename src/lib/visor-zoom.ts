// Contas do visor de desenhos (vista explodida): zoom em volta de um ponto,
// limites de arraste e enquadramento. Sem React, para poder testar sozinho.
//
// Convenção: o desenho tem tamanho natural L x A (pixels do arquivo) e é
// mostrado com transform: translate(x, y) scale(escala), origem no canto
// superior esquerdo. "Caber" = escala que mostra o desenho inteiro na caixa.

export type Vista = { x: number; y: number; escala: number };
export type Tamanho = { largura: number; altura: number };

/** Quanto a mais além do "caber na tela" se pode ampliar (8x = 800%). */
export const ZOOM_MAXIMO = 8;
/** Quanto a menos (metade do "caber"). */
export const ZOOM_MINIMO = 0.5;
/** Cada toque em + ou − muda 25%. */
export const PASSO_BOTAO = 1.25;
/** Arraste menor que isto (px) ainda conta como clique num número. */
export const LIMIAR_ARRASTE = 6;

export function escalaCaber(caixa: Tamanho, desenho: Tamanho): number {
  if (!caixa.largura || !caixa.altura || !desenho.largura || !desenho.altura) return 1;
  return Math.min(caixa.largura / desenho.largura, caixa.altura / desenho.altura);
}

/** Vista que mostra o desenho inteiro, centralizado. */
export function vistaCaber(caixa: Tamanho, desenho: Tamanho): Vista {
  const escala = escalaCaber(caixa, desenho);
  return {
    escala,
    x: (caixa.largura - desenho.largura * escala) / 2,
    y: (caixa.altura - desenho.altura * escala) / 2,
  };
}

/** Segura o desenho dentro da caixa: menor que a caixa fica centralizado; maior não deixa sobrar borda vazia. */
export function limitar(v: Vista, caixa: Tamanho, desenho: Tamanho): Vista {
  const caber = escalaCaber(caixa, desenho);
  const escala = Math.min(Math.max(v.escala, caber * ZOOM_MINIMO), caber * ZOOM_MAXIMO);
  const eixo = (pos: number, tamCaixa: number, tamDesenho: number) => {
    const t = tamDesenho * escala;
    if (t <= tamCaixa) return (tamCaixa - t) / 2;
    return Math.min(0, Math.max(tamCaixa - t, pos));
  };
  return {
    escala,
    x: eixo(v.x, caixa.largura, desenho.largura),
    y: eixo(v.y, caixa.altura, desenho.altura),
  };
}

/** Amplia/reduz mantendo parado o ponto (px, py) da caixa (onde está o mouse ou o meio da pinça). */
export function zoomEm(v: Vista, fator: number, px: number, py: number, caixa: Tamanho, desenho: Tamanho): Vista {
  const caber = escalaCaber(caixa, desenho);
  const escala = Math.min(Math.max(v.escala * fator, caber * ZOOM_MINIMO), caber * ZOOM_MAXIMO);
  const f = escala / v.escala;
  return limitar({ escala, x: px - (px - v.x) * f, y: py - (py - v.y) * f }, caixa, desenho);
}

/** Fator de zoom suave para a roda do mouse / touchpad (deltaY em pixels). */
export function fatorRoda(deltaY: number): number {
  const d = Math.max(-200, Math.min(200, deltaY));
  return Math.exp(-d * 0.0022);
}

/** Leva o ponto (dx, dy) do desenho para o meio da caixa, sem mudar o zoom. */
export function centralizarPonto(v: Vista, dx: number, dy: number, caixa: Tamanho, desenho: Tamanho): Vista {
  return limitar({ escala: v.escala, x: caixa.largura / 2 - dx * v.escala, y: caixa.altura / 2 - dy * v.escala }, caixa, desenho);
}

/** O ponto (dx, dy) do desenho está visível na caixa (com folga de margem px)? */
export function pontoVisivel(v: Vista, dx: number, dy: number, caixa: Tamanho, margem = 30): boolean {
  const sx = v.x + dx * v.escala;
  const sy = v.y + dy * v.escala;
  return sx >= margem && sy >= margem && sx <= caixa.largura - margem && sy <= caixa.altura - margem;
}

/** Percentual mostrado ao usuário: 100% = desenho inteiro cabendo na caixa. */
export function percentual(v: Vista, caixa: Tamanho, desenho: Tamanho): number {
  return Math.round((v.escala / escalaCaber(caixa, desenho)) * 100);
}
