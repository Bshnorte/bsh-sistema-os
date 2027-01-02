// No navegador do teste, cada ação vira um pedido ao servidor simulado.
const chamar = (acao: string) => async (...args: unknown[]) => { const r = await fetch(`/acao/${acao}`, { method: "POST", body: JSON.stringify(args) }); if (!r.ok) throw new Error("fora"); return r.json(); };
export const pedirRetirada = chamar("pedirRetirada"), reimprimirRetirada = chamar("reimprimirRetirada"), cancelarRetirada = chamar("cancelarRetirada"), acompanharRetiradas = chamar("acompanharRetiradas"), retiradasValendo = chamar("retiradasValendo");
