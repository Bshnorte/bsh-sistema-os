/* eslint-disable @typescript-eslint/no-require-imports */
// Troca as ações do servidor e o roteador do Next por versões vazias para a tela rodar sem banco.
const React = require("react");
const router = { push: (h) => { window.__push = (window.__push || []).concat(h); if (window.__navegar) window.__navegar(h); }, replace: () => {}, refresh: () => {} };
function Link(p) { const { href, children, ...r } = p; return React.createElement("a", { href: String(href), ...r }, children); }
const base = {};
for (const n of ['abrirBiblioteca', 'acompanharEtiqueta', 'adicionarContato', 'anotarCliente', 'blingConfigurado', 'clienteNavegador', 'criarCliente', 'criarMaquina', 'definirEtiqueta', 'descartarRascunho', 'desvincularOsAnterior', 'editarCliente', 'editarMaquina', 'escolherVersaoDaMaquina', 'gravarClienteNovo', 'gravarMaquinaNova', 'iniciarAtendimento', 'mudarPerfil', 'procurarNaBiblioteca', 'registrarEntrada', 'registrarFoto', 'reimprimirEtiqueta', 'salvarAtendimento', 'vincularOsAnterior', 'desativarContato', 'escolherContatoKommo', 'gravarVersaoBosch', 'gravarVersaoMakita', 'fotosDasVersoes', 'gravarFotoReferencia']) base[n] = async () => ({});
base.procurarNaBiblioteca = async () => { throw new Error("teste"); };
module.exports = new Proxy(base, { get(_, k) {
  if (k === "__esModule") return true;
  if (k === "default") return Link;
  if (k === "useRouter") return () => router;
  if (k === "usePathname") return () => "/";
  if (k === "useSearchParams") return () => new URLSearchParams();
  return k in base ? base[k] : async () => ({});
}, ownKeys() { return [...Object.keys(base), 'default', 'useRouter', 'usePathname', 'useSearchParams']; }, getOwnPropertyDescriptor() { return { enumerable: true, configurable: true }; } });
