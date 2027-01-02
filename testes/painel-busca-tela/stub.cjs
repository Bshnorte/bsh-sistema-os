/* eslint-disable @typescript-eslint/no-require-imports */
// Stubs do teste de tela da busca do Painel: links simples, ações vazias, resumo como número.
const React = require("react");
const nada = async () => ({ ok: true });
module.exports = {
  __esModule: true,
  default: ({ href, children, prefetch: _p, ...r }) => React.createElement("a", { href, ...r }, children),
  useSearchParams: () => new URLSearchParams(window.location.search),
  apagarVisao: nada, salvarCartao: nada, salvarVisao: nada, lerEncerradas: async () => [], procurarEncerradas: async () => window.__entregues ?? [], desfazerContato: nada,
  pedirRetirada: nada, reimprimirRetirada: nada, cancelarRetirada: nada, acompanharRetiradas: async () => [], retiradasValendo: async () => null, Janela: () => null,
  Registrar: () => null, Historico: () => null,
  BotaoResumo: ({ numero }) => React.createElement("button", { type: "button", className: "link-os" }, React.createElement("strong", null, numero)),
};
