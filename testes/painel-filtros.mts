// Filtros, fila "Fazer hoje" e metas do Painel novo. Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/painel-filtros.mts
import {
  alternar, aReceber, chips, diaBr, emRisco, filaDe, filtro, lerFiltros, limpar, limitesDaMeta, metaDoPeriodo, ordenarPainel, paraConsulta,
  periodoEntrada, proximoAberto, realizado, seloDoRitmo, situacoesDoCartao, type FiltrosPainel, type OsFiltravel,
} from "../src/lib/painel-filtros.ts";
import { situacaoDoPainel, taxaAReceber } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const hoje = "2026-12-18"; // sexta
const feriados = new Set(["2026-12-25"]);
const datas = { hoje, proximo: proximoAberto(hoje, feriados) };
const ctx = { ...datas, estadiaDesde: 8 };
let id = 0;
const os = (numero: string, situacao: string, x: Partial<OsFiltravel> = {}): OsFiltravel => {
  const s = situacaoDoPainel(situacao);
  return { bling_id: ++id, numero, situacao, chave: s.chave, grupo: s.grupo, data: "2026-12-14", cliente: "Cliente Exemplo", pessoa: "fisica", maquina: "MARTELETE GBH 2-24 D", marca: "Bosch",
    dias: 1, faixa: "ok", falta: 100, chance: null, vendedor: 1, acao: "", textoBusca: "", dataPrevista: null, taxaReceber: null, ...x };
};
const L = [
  os("1001", "Em aberto", { data: hoje, falta: 0, vendedor: null }),
  os("1002", "Aguardando aprovação", { dias: 5, faixa: "vermelho", chance: { rotulo: "Alta" }, falta: 480, cliente: "Norte Obras Ltda", pessoa: "juridica", vendedor: 2 }),
  os("1003", "Aguardando aprovação", { dias: 1, chance: { rotulo: "Média" }, maquina: "PARAFUSADEIRA HP1640", marca: "Makita" }),
  os("1004", "Aprovada", { dataPrevista: "2026-12-19", falta: 372, marca: "Vonder" }),
  os("1005", "Aguardando componentes", { dataPrevista: "2026-12-28", falta: 700, textoBusca: "cliente pediu para ligar a tarde" }),
  os("1006", "serviço concluído", { dias: 9, faixa: "vermelho", falta: 350 }),
  os("1007", "serviço concluído", { dias: 1, dataPrevista: "2026-12-22", marca: "Makita", falta: 0 }),
  os("1008", "Não aprovada", { faixa: "vermelho", falta: 610, taxaReceber: 95 }),
  os("1009", "remontado sem conserto", { falta: 350, taxaReceber: 0, marca: "DeWalt" }),
  os("1010", "serviço concluído", { dias: 300, faixa: "vermelho", data: "2026-01-05", falta: 900 }),
];
const nomes = [...new Map(L.map((o) => [o.situacao, { nome: o.situacao, chave: o.chave, grupo: o.grupo }])).values()];
const P = { meu: "", sits: "" };
const ler = (q: string, p = P) => lerFiltros(Object.fromEntries(new URLSearchParams(q)), p, nomes);
const nums = (f: FiltrosPainel) => L.filter((o) => filtro(f, ctx)(o)).map((o) => o.numero).join();

// Um clique marca, outro desmarca, várias ao mesmo tempo
let f = ler("");
ok(nums(f) === L.map((o) => o.numero).join(), "sem filtro: todas as abertas, inclusive as recusadas");
f = alternar(alternar(f, "sits", "Em aberto"), "sits", "Aguardando aprovação");
ok(nums(f) === "1001,1002,1003", "Em aberto + Aguardando aprovação ao mesmo tempo");
ok(nums(alternar(f, "sits", "Em aberto")) === "1002,1003", "clicar de novo desmarca só aquela");
ok(alternar(f, "sits", "").sits.length === 0, "Todas abertas desmarca tudo");
ok(nums(alternar(f, "marca", "Makita")) === "1003", "situação e marca se somam");
ok(nums(ler("marca=outras")) === "1004" && nums(ler("marca=outras|Makita")) === "1003,1004,1007", "Outras marcas, sozinha e junto com Makita");
ok(nums(ler("marca=DeWalt")) === "1009" && nums(ler("marca=Skil")) === "" && nums(ler("marca=DeWalt|Makita")) === "1003,1007,1009", "Skil e DeWalt têm botão próprio e saem de Outras");
ok(nums(ler("vend=sem")) === "1001" && nums(ler("vend=2|sem")) === "1001,1002", "Sem vendedor, sozinho e junto com outro");
ok(nums(ler("c_prazo=atrasadas&pf=pj")) === "1002", "prazo e empresa");
ok(nums(ler("c_min=400")) === "1002,1005,1010", "mínimo usa o que se recebe (recusada conta só a taxa)");
ok(nums(ler("c_min=1.000")) === "" && nums(ler("c_min=480,00")) === "1002,1005,1010", "mínimo aceita 1.000 e 480,00");

// URL: ida e volta, visões antigas, vendedor e cookie
f = ler("sits=Em aberto|Aprovada&marca=Bosch&c_chance=alta|media&per=mes&ordem=valor&fila=ap|ri");
ok(JSON.stringify(ler(paraConsulta(f, P))) === JSON.stringify(f), "URL guarda tudo e lê igual");
ok(ler("g=componente").sits.join() === "Aguardando componentes" && ler("g=mes").per === "mes" && ler("g=atrasadas").g === "atrasadas", "visão antiga por cartão continua valendo");
ok(ler("c_sit=recusadas").sits.length === 2 && ler("sits=padrao").sits.length === 0 && ler("c_maq=makita").q === "makita" && ler("c_chance=media").chance.join() === "media", "visões antigas por coluna continuam valendo");
const V = { meu: "2", sits: "" };
ok(ler("", V).vend.join() === "2" && ler("vend=todos", V).vend.length === 0, "vendedor abre com as dele; todos = todas");
ok(paraConsulta(ler("", V), V) === "" && paraConsulta(limpar(ler("", V)), V) === "vend=todos", "Limpar tudo do vendedor mostra todas");
const C = { meu: "", sits: "Aprovada" };
ok(ler("", C).sits.join() === "Aprovada" && paraConsulta(alternar(ler("", C), "sits", "Aprovada"), C) === "sits=todas", "situação lembrada no computador; desmarcar vale");
ok(ler("marca=<x>&fila=zz&per=zz&de=ontem&c_prazo=zz&vend=abc").fila.length === 0 && nums(ler("fila=zz&per=zz&de=ontem&c_prazo=zz&vend=abc")).split(",").length === 10, "valor estranho na URL não quebra nem filtra");

// Busca
ok(nums(ler("q=1004")) === "1004" && nums(ler("q=norte obras")) === "1002" && nums(ler("q=ltda norte")) === "1002", "busca por nº e por cliente, em qualquer ordem");
ok(nums(ler("q=hp 1640")) === "1003" && nums(ler("q=parafusadeira makita hp1640")) === "1003", "busca de máquina com ou sem espaço");
ok(nums(ler("q=GBH224")).split(",").length === 9 && nums(ler("q=ligar a tarde")) === "1005", "GBH224 acha GBH 2-24; observação interna também");
ok(nums(ler("q=---")) === "", "busca só com sinais não mostra tudo");

// Fazer hoje
const fila = (n: string) => filaDe(L.find((o) => o.numero === n)!, datas);
ok(fila("1002") === "ap" && fila("1003") === "", "aprovar: só com 2 dias ou mais sem resposta");
ok(datas.proximo === "2026-12-19" && fila("1004") === "ri" && fila("1005") === "", "compromisso em risco: até o próximo dia de loja");
ok(proximoAberto("2026-12-24", feriados) === "2026-12-26" && proximoAberto("2026-12-26", feriados) === "2026-12-28", "próximo dia pula feriado e domingo");
ok(fila("1006") === "pr" && fila("1007") === "", "pronta com retirada combinada para depois não entra");
ok(fila("1008") === "re" && fila("1009") === "tx", "recuperar orçamento e devolver sem conserto");
ok(fila("1010") === "" && nums(ler("fila=pr")) === "1006", "OS com mais de 90 dias fica fora da fila");
ok(nums(ler("fila=ap|ri")) === "1002,1004", "duas filas ao mesmo tempo");
ok(!emRisco(L[5], datas), "pronta nunca é compromisso em risco");

// Valor
ok(aReceber(L[7]) === 95 && aReceber(L[8]) === 0 && aReceber(L[1]) === 480, "recusada recebe só a taxa; paga = zero");
ok(taxaAReceber(130, "", 0) === 95 && taxaAReceber(130, "PG R$ 95", 95) === 0 && taxaAReceber(130, "PG R$ 40", 40) === 55, "taxa: 70% de 130 = 95; menos o pago");
ok(taxaAReceber(130, "taxa dispensada pelo gestor", 0) === 0 && taxaAReceber(130, "LIBERADO SEM PAGAMENTO POR ANA em 18/12, VAI PAGAR NA RETIRADA", 0) === 95, "taxa dispensada zera; liberada sem pagamento continua devendo");

// Ordem
ok(ordenarPainel(L, "", datas)[0].numero === "1004", "mais urgentes: compromisso em risco primeiro");
ok(ordenarPainel(L, "valor", datas)[0].numero === "1010" && ordenarPainel(L, "paradas", datas)[0].numero === "1010" && ordenarPainel(L, "recentes", datas)[0].numero === "1001", "maior valor, mais paradas, mais recentes");
ok(situacoesDoCartao("potencial", nomes)!.sort().join() === "Aguardando componentes,Aprovada,serviço concluído", "Potencial marca de aprovadas até prontas");

// Chips
const ch = chips(ler("sits=Aprovada|Em aberto&q=abc&c_chance=media&per=7d"), { hoje, meu: "", nomeVendedor: String });
ok(ch.map((c) => c.texto).join("; ") === 'Aprovada; Em aberto; "abc"; Chance média; Entrada: Últimos 7 dias', "chips dizem o que está filtrando");
ok((ch[0].tirar.sits as string[]).join() === "Em aberto", "✕ tira só um");

// Datas e metas
ok(diaBr("2026-12-22", hoje) === "ter 22/12" && diaBr("2025-03-10", hoje) === "10/03/2025" && diaBr("2027-01-04", hoje) === "seg 04/01", "data com dia da semana; antiga com o ano");
ok(JSON.stringify(periodoEntrada({ per: "semana", de: "", ate: "" }, hoje)) === '{"de":"2026-12-13","ate":"2026-12-19"}', "semana da entrada de domingo a sábado, como no Bling");
ok(periodoEntrada({ per: "", de: "2026-12-10", ate: "" }, hoje)!.ate === "2026-12-10", "só uma data = aquele dia");
// Dezembro/2026: 27 dias de segunda a sábado, menos o Natal = 26 abertos; até 18/12 = 16.
const m = metaDoPeriodo(300, "mes", hoje, feriados);
ok(m.meta === 300 && m.esperado === Math.round((300 * 16) / 26), "meta do mês e esperado até hoje: " + m.esperado);
const s = metaDoPeriodo(300, "semana", hoje, feriados);
ok(s.meta === Math.round((300 * 6) / 26) && s.esperado === Math.round((300 * 5) / 26), "semana: 6 dias de loja, 5 passados");
ok(metaDoPeriodo(300, "hoje", "2026-12-27", feriados).meta === 0, "domingo: sem meta do dia");
ok(JSON.stringify(limitesDaMeta("semana", "2026-12-01")) === '{"de":"2026-12-01","ate":"2026-12-06"}', "semana não passa do mês");
const ev = [{ dia: "2026-12-18", v: 1, valor: 100 }, { dia: "2026-12-14", v: 2, valor: 50 }, { dia: "2026-12-02", v: null, valor: 30 }];
ok(realizado(ev, "mes", hoje, []).valor === 180 && realizado(ev, "semana", hoje, []).qtd === 2 && realizado(ev, "hoje", hoje, []).qtd === 1 && realizado(ev, "mes", hoje, ["sem"]).valor === 30, "realizado por período e vendedor");
ok(seloDoRitmo(100, 100) === "ok" && seloDoRitmo(92, 100) === "amarelo" && seloDoRitmo(80, 100) === "vermelho", "selo do ritmo");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
