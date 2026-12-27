// Só para teste: o servidor local acorda em outro dia e hora. Date.now() fica igual, porque o login depende dele.
// Uso: RELOGIO=2026-12-28T10:40:00-04:00 NODE_OPTIONS="--require ./testes/relogio.cjs" npx next start
if (process.env.RELOGIO) {
  const Real = Date, pulo = Real.parse(process.env.RELOGIO) - Real.now();
  globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + pulo); } };
}
