// Visor da vista explodida: zoom suave em volta do mouse, limites do arraste.
// Uso: node --experimental-strip-types testes/visor-zoom.mts
import { centralizarPonto, escalaCaber, fatorRoda, limitar, percentual, pontoVisivel, vistaCaber, zoomEm, ZOOM_MAXIMO } from "../src/lib/visor-zoom.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}
const r = (n: number) => Math.round(n * 1000) / 1000;
const rv = (v: { x: number; y: number; escala: number }) => ({ x: r(v.x), y: r(v.y), escala: r(v.escala) });

const bosch = { largura: 1169, altura: 826 }; // GIF da Bosch
const caixa = { largura: 800, altura: 600 };

igual("caber: limita pela largura", r(escalaCaber(caixa, bosch)), r(800 / 1169));
const v0 = vistaCaber(caixa, bosch);
igual("caber: centraliza na altura", rv(v0), rv({ escala: 800 / 1169, x: 0, y: (600 - 826 * (800 / 1169)) / 2 }));
igual("caber = 100%", percentual(v0, caixa, bosch), 100);

// Zoom em volta do mouse: o ponto do desenho sob o mouse continua sob o mouse.
const mouse = { x: 300, y: 250 };
const antes = { x: (mouse.x - v0.x) / v0.escala, y: (mouse.y - v0.y) / v0.escala };
const v1 = zoomEm(v0, 2, mouse.x, mouse.y, caixa, bosch);
igual("zoom 2x = 200%", percentual(v1, caixa, bosch), 200);
igual("ponto sob o mouse não sai do lugar", [r(v1.x + antes.x * v1.escala), r(v1.y + antes.y * v1.escala)], [300, 250]);

// Limites: não deixa arrastar o desenho para fora (sem borda vazia quando maior que a caixa).
const solto = limitar({ ...v1, x: 500, y: 400 }, caixa, bosch);
igual("arraste para a direita para na borda", [r(solto.x), r(solto.y)], [0, 0]);
const solto2 = limitar({ ...v1, x: -5000, y: -5000 }, caixa, bosch);
igual("arraste para a esquerda para na borda", [r(solto2.x), r(solto2.y)], [r(800 - 1169 * v1.escala), r(600 - 826 * v1.escala)]);

// Zoom máximo e mínimo.
const vMax = zoomEm(v0, 1000, 400, 300, caixa, bosch);
igual("zoom máximo 800%", percentual(vMax, caixa, bosch), ZOOM_MAXIMO * 100);
const vMin = zoomEm(v0, 0.01, 400, 300, caixa, bosch);
igual("zoom mínimo 50%, centralizado", [percentual(vMin, caixa, bosch), r(vMin.x)], [50, r((800 - 1169 * vMin.escala) / 2)]);

// Roda do mouse: passos pequenos, para cima amplia, para baixo reduz, simétrico.
igual("roda: notch amplia ~25%", r(fatorRoda(-100)) > 1.2 && r(fatorRoda(-100)) < 1.3, true);
igual("roda: touchpad (delta pequeno) muda pouco", fatorRoda(-4) > 1 && fatorRoda(-4) < 1.02, true);
igual("roda: ida e volta volta ao mesmo", r(fatorRoda(-100) * fatorRoda(100)), 1);
igual("roda: delta enorme não dá salto", r(fatorRoda(-5000)), r(fatorRoda(-200)));

// Peça marcada: leva ao meio sem mudar o zoom.
const vc = centralizarPonto(v1, 584, 413, caixa, bosch);
igual("centraliza peça no meio", [r(vc.x + 584 * vc.escala), r(vc.y + 413 * vc.escala), r(vc.escala)], [400, 300, r(v1.escala)]);
igual("peça no canto fica encostada na borda", rv(centralizarPonto(v1, 0, 0, caixa, bosch)), rv({ ...v1, x: 0, y: 0 }));
igual("ponto visível", [pontoVisivel(v0, 584, 413, caixa), pontoVisivel(v1, 0, 0, caixa), pontoVisivel(v1, (mouse.x - v1.x) / v1.escala, (mouse.y - v1.y) / v1.escala, caixa)], [true, false, true]);

// Makita (SVG mais alto que largo): limita pela altura.
const makita = { largura: 600, altura: 900 };
igual("Makita cabe pela altura", r(escalaCaber(caixa, makita)), r(600 / 900));

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
