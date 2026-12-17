/* eslint-disable @typescript-eslint/no-require-imports */
// Stubs do teste de tela da Gerência: link simples, gestor fixo, ação vazia, resumo como número.
const React = require("react");
module.exports = {
  __esModule: true,
  default: ({ href, children, ...r }) => React.createElement("a", { href, ...r }, children),
  exigirGestor: async () => ({ id: "g", nome: "Marcus Teste", perfil: "gestor" }),
  salvarMetas: async () => {},
  BotaoResumo: ({ numero }) => React.createElement("button", { type: "button", className: "link-os" }, React.createElement("strong", null, numero)),
};
