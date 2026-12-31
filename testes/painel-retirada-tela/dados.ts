// OS FICTÍCIAS do teste da retirada: a mesma lista vale para a tela e para o servidor simulado.
import type { OsPainel } from "../../src/app/(sistema)/painel/dados";
import { situacaoDoPainel } from "../../src/lib/painel";
import { prontaParaSair } from "../../src/lib/retirada";

let id = 0;
const os = (numero: string, situacao: string, cliente: string, dono: string, maquina: string, marca: string, x: Partial<OsPainel> = {}): OsPainel => {
  const s = situacaoDoPainel(situacao), pronta = prontaParaSair(situacao);
  return { bling_id: ++id, numero, data: "2026-12-20", cliente_id: dono, cliente, telefone: "92991230001", pessoa: "fisica", maquina, marca, situacao, chave: s.chave, grupo: s.grupo, selo: s.selo, dias: 3, uteis: false,
    estimado: false, inicioRegistro: null, faixa: "ok", valor: 131, total: 131, pago: 0, falta: 131, conferirPagamento: false, grupoPagamento: [], chance: null, vendedor: 1, acao: "Aguardar retirada",
    docs: { obs: false, tecnico: false, nf: false }, textoBusca: "", dataPrevista: null, taxaReceber: null, local: "B-04", retirar: pronta ? { pronta, garantia: false, contato: 900 + id } : undefined, ...x };
};
export const listaFicticia = (): OsPainel[] => { id = 0; return [
  os("94959", "serviço concluído", "Maxwel de Almeida Exemplo", "c1", "ESMERILHADEIRA M9510", "Makita"),
  os("94971", "Em andamento", "Maxwel de Almeida Exemplo", "c1", "MARTELETE GBH 2-24 D", "Bosch", { acao: "Em conserto, no prazo" }),
  os("94980", "remontado sem conserto", "Maxwel de Almeida Exemplo", "c1", "FURADEIRA HP1640", "Makita", { taxaReceber: 84, acao: "Avisar o cliente para retirar" }),
  os("94990", "serviço concluído", "Maxwel de Almeida Exemplo", "c1", "SERRA GKS 190", "Bosch", { conferirPagamento: true }),
  os("94702", "Aguardando aprovação", "Joana Teste", "c2", "SERRA MÁRMORE 4100NH", "Makita", { acao: "Aguardar resposta do cliente" }),
  os("94655", "serviço concluído", "Joana Teste", "c2", "PARAFUSADEIRA GSR 120", "Bosch", { falta: 0, pago: 131 }),
  os("94656", "serviço concluído", "Pedro Exemplo", "c3", "LIXADEIRA GSS 140", "Bosch"),
]; };
