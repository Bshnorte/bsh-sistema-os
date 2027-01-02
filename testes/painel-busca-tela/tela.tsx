// Painel de OS real (PainelNovo) no navegador, com OS FICTÍCIAS, para testar a busca.
import { createRoot } from "react-dom/client";
import PainelNovo from "../../src/app/(sistema)/painel/PainelNovo";
import type { OsPainel } from "../../src/app/(sistema)/painel/dados";
import { situacaoDoPainel } from "../../src/lib/painel";

let id = 0;
const os = (numero: string, situacao: string, cliente: string, telefone: string, maquina: string, marca: string, x: Partial<OsPainel> = {}): OsPainel => {
  const s = situacaoDoPainel(situacao);
  return { bling_id: ++id, numero, data: "2026-12-20", cliente_id: `c${id}`, cliente, telefone, pessoa: "fisica", maquina, marca, situacao, chave: s.chave, grupo: s.grupo, selo: s.selo, dias: 3, uteis: false,
    estimado: false, inicioRegistro: null, faixa: "ok", valor: 131, total: 131, pago: 0, falta: 131, conferirPagamento: false, grupoPagamento: [], chance: null, vendedor: 1, acao: "Avisar o cliente",
    docs: { obs: false, tecnico: false, nf: false }, textoBusca: "", dataPrevista: null, taxaReceber: null, local: "B-04", ...x };
};
const lista = [
  os("94959", "serviço concluído", "Maxwel de Almeida Exemplo", "92991230001", "ESMERILHADEIRA M9510", "Makita"),
  os("94971", "Em andamento", "Maxwel de Almeida Exemplo", "92991230001", "MARTELETE GBH 2-24 D", "Bosch"),
  os("94980", "remontado sem conserto", "Maxwel de Almeida Exemplo", "92991230001", "FURADEIRA HP1640", "Makita", { taxaReceber: 84 }),
  os("94702", "Aguardando aprovação", "MAXWELL TESTE", "92991230002", "SERRA MÁRMORE 4100NH", "Makita", { vendedor: 2 }),
  os("94655", "serviço concluído", "Maxuel Exemplo Ferreira", "9232320003", "PARAFUSADEIRA GSR 120", "Bosch"),
  os("94810", "Em aberto", "João da Silva Exemplo", "92991230004", "LIXADEIRA GSS 140", "Bosch"),
  os("94811", "serviço concluído", "Cliente não ligado", "92991230005", "PLAINA KP0800", "Makita", { cliente_id: null, clienteBling: "Wellington Teste" }),
];
(window as unknown as { __entregues: OsPainel[] }).__entregues = [os("91200", "Finalizada", "Maxwel de Almeida Exemplo", "92991230001", "FURADEIRA HP1640", "Makita", { grupo: "encerradas", chave: "encerrada", dias: null })];
createRoot(document.getElementById("raiz")!).render(
  <PainelNovo hoje="2026-12-31" gestor={location.hash !== "#vendedor"} meu={location.hash === "#vendedor" ? "1" : ""} lista={lista} encerradas={[{ id: 641, nome: "Finalizada", qtd: 900 }]} maxEncerradas={500}
    vendedores={[{ codigo: 1, nome: "Vendedor Um", usuario_id: "u1" }, { codigo: 2, nome: "Vendedor Dois", usuario_id: "u2" }]}
    mes={{ metrica: { mediaDia: 1, mediaMesAnterior: 1, mediaAno: 1 } as never, aprovacao: 0.8, ticket: 300, hoje: 0 }} resultado={null} estadiaDesde={8} cartoes={["atrasadas", "em_aberto"]} visoes={[]} eu="u1" decisao={null} contatos={[]} retiradas={null} />,
);
