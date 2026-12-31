// Central de Fechamento, etapa 1: em que pé a OS está, recusa definitiva, estadia e textos. Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/fechamento.mts
import { combinadoAReceber, conferirRecusa, contaDaRecusada, mensagemRecusa, momentoDa, obsDaAprovacao, outrasDoCliente, PAGAMENTOS_APROVACAO, passosDaRecusa, resumoDaOutra, type PedidoRecusa, type Recusa } from "../src/lib/fechamento.ts";
import { assuntoDe } from "../src/lib/painel-filtros.ts";
import { lerPagamento, situacaoDoPainel, taxaAReceber, taxaNoBling } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const hoje = "2026-12-28", fer = new Set(["2027-01-01"]), estadia = { valor_dia: 2, a_partir_do_dia: 8 };
const sit = (situacao: string) => ({ chave: situacaoDoPainel(situacao).chave, situacao });

// Em que pé está
const m = (s: string) => momentoDa(sit(s));
ok(m("Liberado para negociação") === "negociar" && m("Aguardando aprovação") === "negociar", "negocia em Liberado para negociação e Aguardando aprovação");
ok(m("Em aberto") === "aguarda" && m("Orçada") === "aguarda" && m("Aguardando consultor") === "aguarda", "não negocia antes de o consultor liberar");
ok(m("Serviço concluído") === "pronta" && m("Aprovada") === "producao" && m("Montar equipamento") === "recusada" && m("Remontado sem conserto") === "recusada", "pronta, em conserto e recusadas");
ok(resumoDaOutra(sit("Aguardando consultor")) === "Com o consultor" && resumoDaOutra(sit("Em aberto")) === "Ainda sem orçamento" && resumoDaOutra(sit("Serviço concluído")) === "Pronta, falta retirar", "outra máquina em poucas palavras");
ok(assuntoDe(sit("Liberado para negociação")) === "ap" && assuntoDe(sit("Orçada")) === "" && assuntoDe(sit("Aguardando consultor")) === "", "registro de contato vale já em Liberado para negociação, e não na orçada");
const maq = (id: number, c: string | null, s: string) => ({ bling_id: id, cliente_id: c, ...sit(s) });
const loja = [maq(1, "a", "Aguardando aprovação"), maq(2, "a", "Em aberto"), maq(3, "a", "Serviço concluído"), maq(4, "b", "Aprovada"), maq(5, "a", "Liberado para negociação"), maq(6, null, "Em aberto"), maq(7, null, "Em aberto")];
ok(outrasDoCliente(loja, loja[0]).map((x) => x.bling_id).join() === "5,3,2", "outras do cliente: negociar, pronta e sem orçamento, nesta ordem");
ok(outrasDoCliente(loja, loja[5]).length === 0, "cliente não ligado não junta máquinas de estranhos");
ok(PAGAMENTOS_APROVACAO.every((p) => !lerPagamento(obsDaAprovacao(p, "ligar antes")).pago), "a forma combinada nunca vira valor pago");

// Recusa
const r = (p: Partial<PedidoRecusa>, taxa = 105) => conferirRecusa({ motivo: "Preço", destino: "busca", dia: "2027-01-04", pagamento: "depois", ...p }, taxa, hoje, fer);
const boa = (p: Partial<PedidoRecusa>, taxa = 105): Recusa => { const x = r(p, taxa); if (!x.ok) throw new Error(x.erro); return x.recusa; };
const erro = (p: Partial<PedidoRecusa>, taxa = 105) => { const x = r(p, taxa); return x.ok ? "" : x.erro; };
ok(erro({ motivo: "" }).includes("motivo") && erro({ motivo: "Outro" }).includes("Escreva o motivo") && erro({ motivo: "Outro", detalhe: "Vai viajar" }) === "", "motivo obrigatório, e Outro pede o texto");
ok(erro({ destino: "" }).includes("máquina") && erro({ destino: "toString" }).includes("máquina"), "destino obrigatório");
ok(erro({ dia: null }).includes("Sem data") && erro({ dia: hoje }).includes("depois de hoje") && erro({ dia: "2027-01-01" }).includes("não abre") && erro({ dia: "2027-02-30" }).includes("Sem data"), "sem data válida não remonta");
ok(erro({ pagamento: null }).includes("como o cliente paga") && erro({ pagamento: null }, 0) === "", "taxa devida pede a forma; taxa já paga, não");
ok(erro({ destino: "fica", dia: null, isentar: true, pagamento: null }).includes("por que"), "isentar pede o porquê");
const fica = boa({ destino: "fica", dia: "2027-01-04", isentar: true, porqueIsentou: "Serve para peças", pagamento: "pix" });
ok(fica.dia === null && fica.taxa === 0 && fica.pagamento === null && fica.isenta, "deixa com a BSH e isenta: sem data e nada a pagar");
ok(boa({ destino: "fica", dia: null, pagamento: "pix" }).taxa === 105, "deixa com a BSH e cobra a taxa");
const moto = boa({ destino: "motoboy" });
ok(moto.taxa + moto.motoboy === 135 && moto.pagamento === "depois", "motoboy soma R$ 30 à taxa");
ok(boa({ destino: "motoboy", isentar: true, porqueIsentou: "Cliente antigo" }).motoboy === 30 && erro({ destino: "motoboy", isentar: true, porqueIsentou: "x", pagamento: null }).includes("como"), "taxa isenta ainda paga o motoboy");

// Textos do Bling, lidos de volta pelas regras que já existem
const obs = (x: Recusa) => passosDaRecusa(x, "Vendedor Exemplo", hoje).linhas.join("\n");
ok(taxaNoBling(obs(boa({}))) && taxaAReceber(150, obs(boa({})), 0) === 105, "paga na retirada: libera a remontagem e continua devendo");
ok(taxaNoBling(obs(moto)) && taxaAReceber(150, obs(moto), 0) === 105 && obs(moto).includes("RECEBER NA ENTREGA"), "motoboy na entrega: está escrito e continua devendo");
ok(taxaAReceber(150, obs(boa({ pagamento: "pix" })), 0) === 0 && taxaAReceber(150, obs(fica), 0) === 0, "paga no Pix ou dispensada: nada a receber");
ok(!taxaNoBling(obs(boa({ destino: "fica", dia: null }))), "deixou a máquina e ainda deve: a taxa não aparece como resolvida");
const todas = [boa({}), boa({ pagamento: "pix" }), boa({ pagamento: "dinheiro" }), moto, boa({ destino: "motoboy", pagamento: "pix" }), fica];
ok(todas.every((x) => { const l = lerPagamento(obs(x)); return !l.pago && !l.conferir && !l.osCitadas.length; }), "nenhuma linha é confundida com valor pago");
ok(!obs(boa({ motivo: "Outro", detalhe: "Não quer pagar taxa" })).includes("Não quer"), "texto livre não vai ao Bling");
ok(passosDaRecusa(fica, "V", hoje).situacao === "Não aprovada" && passosDaRecusa(moto, "V", hoje).situacao === "Montar equipamento" && passosDaRecusa(moto, "V", hoje).data === "04/01/2027", "situação e data de cada destino");

// Mensagem
const msg = (x: Recusa, semEstadia = false) => mensagemRecusa(x, { numero: "99001", maquina: "Martelete", hoje, estadia, semEstadia });
ok(/R\$ 105,00/.test(msg(boa({}))) && /na retirada/.test(msg(boa({}))) && /7 dias/.test(msg(boa({}))) && /R\$ 2,00 por dia, além da taxa/.test(msg(boa({}))), "mensagem diz taxa, prazo e estadia");
ok(!/estadia/.test(msg(boa({}), true)) && !/estadia/.test(msg(moto)) && /total R\$ 135,00/.test(msg(moto)) && /na entrega/.test(msg(moto)), "sem estadia para a exceção e para o motoboy; total do motoboy");
ok(/dispensada/.test(msg(fica)) && !/remontar/.test(msg(fica)), "deixa com a BSH: não promete remontar");

ok(combinadoAReceber(null, 105) === 105 && combinadoAReceber(moto, 105) === 135 && combinadoAReceber(moto, null) === 135 && combinadoAReceber(moto, 0) === 30 && combinadoAReceber(fica, 105) === 0 && combinadoAReceber(boa({ pagamento: "pix" }), 105) === 0, "a receber: vale o combinado, mesmo antes de mudar o Bling");

// Estadia
const c = (combinada: string | null, pronta: string | null, dia: string, x = {}) => contaDaRecusada({ destino: "busca", combinada, pronta, semEstadia: false, ...x }, estadia, dia);
ok(c("2026-12-10", "2026-12-09", "2026-12-17").estadia === 0 && c("2026-12-10", "2026-12-09", "2026-12-18").estadia === 2 && c("2026-12-10", "2026-12-09", "2026-12-28").estadia === 22, "7 dias livres, o 8º paga a 1ª diária");
ok(c("2026-12-10", "2026-12-09", "2026-12-28").comeca === "2026-12-18", "1º dia de estadia");
ok(c("2026-12-10", "2026-12-20", "2026-12-28").estadia === 2, "oficina atrasou: conta de quando ficou pronta");
ok(c("2026-12-10", null, hoje).estadia === null && c("2026-12-10", null, hoje).aviso.includes("falta remontar"), "sem máquina pronta não cobra");
ok(c(null, "2026-12-09", "2026-12-16").estadia === 0 && c(null, "2026-12-09", "2026-12-17").estadia === 2 && c(null, "2026-12-09", hoje, { incerta: true }).estadia === null, "sem dia combinado: 7 dias desde que ficou remontada, e só com a data certa");
ok(c("2026-12-10", "2026-12-09", hoje, { semEstadia: true }).estadia === 0 && c("2026-12-10", "2026-12-09", hoje, { destino: "fica" }).estadia === 0, "exceção e máquina da BSH não pagam");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
