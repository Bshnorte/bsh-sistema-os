// Retirada de máquinas: quem pode sair, saldo e papel. Nada é impresso.
// Uso: node --experimental-strip-types testes/retirada.mts
import { ESTADIA_INICIAL } from "../src/lib/painel.ts";
import { atrasada, horaDeUrgencia, prontaParaSair, saldoDaRetirada, somarSaldos, tempoDaRetirada, textoDaUrgencia, textoDoTotal, type ContaDaRetirada } from "../src/lib/retirada.ts";
import { comandosRetirada, quandoNoPapel } from "../src/lib/retirada-papel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

ok(prontaParaSair("serviço concluído") === "servico_concluido" && prontaParaSair("Remontado sem conserto") === "remontado", "as duas situações do Bling que podem sair");
ok(["Em andamento", "Aprovada", "Montar equipamento", "Não aprovada", "Finalizada", "Finalizada sem conserto", "", null].every((s) => prontaParaSair(s) === null), "nenhuma outra");

const base: ContaDaRetirada = { pronta: "servico_concluido", garantia: false, valor: 131, falta: 131, pago: 0, conferirPagamento: false, obs: "", taxa: null, dias: 2, estimado: false, semEstadia: false, combinado: null };
const s = (x: Partial<ContaDaRetirada>) => saldoDaRetirada({ ...base, ...x }, ESTADIA_INICIAL).valor;
ok(s({}) === 131, "serviço concluído: o que falta");
ok(s({ falta: 31, pago: 100, obs: "PG R$ 100,00" }) === 31 && s({ falta: 0, pago: 131, obs: "PG R$ 131" }) === 0, "abate o adiantamento; tudo pago = zero");
ok(s({ dias: 7 }) === 131 && s({ dias: 8 }) === 133 && s({ dias: 10 }) === 137 && s({ dias: 40, semEstadia: true }) === 131, "estadia do 8º dia em diante; lista de exceção não paga");
ok(s({ falta: 0, pago: 131, dias: 10 }) === 6, "serviço pago, mas a estadia corre");
ok(s({ dias: 40, estimado: true }) === null && s({ dias: 5, estimado: true }) === 131 && s({ dias: null }) === null, "data só estimada: confere quando passa do prazo");
ok(s({ dias: 40, semEstadia: null }) === null && s({ semEstadia: null }) === 131, "sem ler a lista de exceção, só confere se houver estadia");
ok(s({ conferirPagamento: true }) === null && s({ obs: "cliente deu sinal" }) === null, "pagamento escrito sem valor: conferir");
ok(s({ valor: null, falta: null }) === null && s({ valor: 0, falta: 0 }) === null, "sem total ou total zero: nunca supõe zero");
ok(s({ garantia: true, valor: 0, falta: 0 }) === 0 && s({ garantia: true }) === null && s({ garantia: true, valor: 0, falta: 0, dias: 30 }) === null, "garantia de fábrica: zero só com a OS zerada e no prazo");
ok(s({ combinado: 120 }) === null && s({ combinado: 131.02 }) === 131 && s({ combinado: undefined }) === null, "desconto combinado que não está no Bling: conferir");

const r = (x: Partial<ContaDaRetirada>) => s({ pronta: "remontado", taxa: 84, recusa: { combinado: null, motoboy: 0, estadia: 0 }, ...x });
ok(r({}) === 84 && r({ recusa: { combinado: 104, motoboy: 20, estadia: 6 } }) === 110, "remontada: taxa, motoboy e estadia; vale o combinado na recusa");
ok(r({ taxa: 0, pago: 84, obs: "PG R$ 84" }) === 0 && r({ taxa: 0, obs: "TAXA PAGA NO PIX em 25/12" }) === 0 && r({ taxa: 0, obs: "taxa pago em dinheiro" }) === 0 && r({ taxa: 0, obs: "taxa dispensada" }) === 0, "taxa paga ou dispensada: zero");
ok(r({ taxa: 0 }) === null && r({ taxa: 0, recusa: { combinado: 0, motoboy: 0, estadia: 0 } }) === 0, "taxa zero sem explicação: conferir; isenta na recusa: zero");
ok(r({ recusa: { combinado: null, motoboy: 0, estadia: null }, dias: 3 }) === 84 && r({ recusa: { combinado: null, motoboy: 0, estadia: null }, dias: 9 }) === null, "remontada sem data certa: só confere depois do prazo");
ok(r({ recusa: undefined }) === null, "não leu a recusa: conferir");

const partes = (x: Partial<ContaDaRetirada>) => { const y = saldoDaRetirada({ ...base, ...x }, ESTADIA_INICIAL); return [y.valor, (y.linhas ?? []).map((l) => `${l.rotulo} ${l.valor}`).join("; "), Math.round((y.linhas ?? []).reduce((t, l) => t + l.valor * 100, 0)) / 100].join(" | "); };
ok(partes({ itens: { servicos: 120, pecas: 80 }, valor: 181, falta: 131, pago: 50, obs: "PG R$ 50", dias: 10 }) === "137 | Serviço 120; Peças 80; Desconto -19; Já pago -50; Taxa de armazenagem 6 | 137", "linhas separadas somam o total");
ok(partes({ itens: { servicos: 131, pecas: 0 } }) === "131 | Serviço 131 | 131" && partes({}) === "131 | Serviço e peças 131 | 131" && partes({ itens: { servicos: 50, pecas: 10 } }) === "131 | Serviço e peças 131 | 131", "sem peça ou desconto não há linha; itens que não explicam o total viram uma linha só");
const rem = { pronta: "remontado" as const, taxa: 84 };
ok(partes({ ...rem, recusa: { combinado: 104, motoboy: 20, estadia: 6 } }) === "110 | Taxa de análise 84; Motoboy 20; Taxa de armazenagem 6 | 110" && partes({ ...rem, taxa: 44, pago: 40, obs: "PG R$ 40", recusa: { combinado: null, motoboy: 0, estadia: 0 } }) === "44 | Taxa de análise 84; Já pago -40 | 44", "remontada: taxa, motoboy, pago e estadia");

const semData = { rotulo: "Taxa de armazenagem", valor: null }, duvida = saldoDaRetirada({ ...base, dias: 40, estimado: true, falta: 31, pago: 100, obs: "PG R$ 100" }, ESTADIA_INICIAL);
ok(partes({ dias: 40, estimado: true }) === " | Serviço e peças 131; Taxa de armazenagem null | 131" && partes({ ...rem, dias: 40, recusa: { combinado: null, motoboy: 0, estadia: null } }) === " | Taxa de análise 84; Taxa de armazenagem null | 84", "sem a data certa, o resto aparece e só a armazenagem fica a conferir");
ok(textoDoTotal([duvida]) === "R$ 31,00 em aberto e 1 valor a conferir", "a parte conhecida entra no total da tela");

const l = [{ valor: 131, motivo: "" }, { valor: 0, motivo: "" }, { valor: null, motivo: "x" }];
ok(somarSaldos(l).valor === 131 && textoDoTotal(l) === "R$ 131,00 em aberto e 1 valor a conferir" && textoDoTotal(l.slice(0, 2)) === "R$ 131,00 em aberto" && textoDoTotal([l[1]]) === "sem saldo em aberto" && textoDoTotal([l[2], l[2]]) === "2 valores a conferir", "total do lote diz quantos falta conferir");

const papel = { numero: "94959", maquina: "ESMERILHADEIRA M9510 MAKITA", cliente: "Maxwel de Almeida Exemplo", saldo: 137 as number | null, linhas: [{ rotulo: "Serviço", valor: 120 }, { rotulo: "Peças", valor: 80 }, { rotulo: "Desconto", valor: -19 }, { rotulo: "Já pago", valor: -50 }, { rotulo: "Taxa de armazenagem", valor: 6 }], atendente: "Neto", quando: "2026-12-31T18:30:00Z" };
const limpo = (x: string) => x.replace(/\x1d\xf9\x20\x01|\x1d\xf9\x1f1|\x1d!.|\x1bE.|\x1ba.|\x1bt.|\x1b@|\x1bi/gs, "");
const t = limpo(comandosRetirada(papel));
console.log(t.trimEnd());
ok(t.includes("OS 94959") && t.includes("TOTAL EM ABERTO\nR$ 137,00") && t.includes("Atendente: Neto\n31/12/2026 - 14:30") && /^Desconto {20,}- R\$ 19,00$/m.test(t) && t.includes("Cliente: Maxwel de Almeida Exemplo"), "papel do modelo, hora de Manaus");
ok(quandoNoPapel("2027-01-01T03:59:00Z") === "31/12/2026 - 23:59", "a virada do dia é a de Manaus");
const zero = limpo(comandosRetirada({ ...papel, saldo: 0 })), duv = limpo(comandosRetirada({ ...papel, saldo: null, linhas: undefined }));
ok(zero.includes("SEM SALDO EM ABERTO") && !zero.includes("TOTAL EM ABERTO"), "sem saldo");
ok(duv.includes("VALOR EM ABERTO\nCONFERIR VALOR") && !duv.includes("R$"), "sem certeza: CONFERIR VALOR");
const parte = limpo(comandosRetirada({ ...papel, saldo: null, linhas: [{ rotulo: "Serviço", valor: 120 }, semData] }));
ok(/^Taxa de armazenagem +CONFERIR$/m.test(parte) && parte.includes("TOTAL SEM A TAXA DE ARMAZENAGEM\nR$ 120,00") && !parte.includes("CONFERIR VALOR") && !parte.includes("TOTAL EM ABERTO"), "só a armazenagem a conferir: o total diz que é sem ela");
const cru = comandosRetirada(papel);
ok(cru.split("\x1bi").length === 2 && cru.endsWith("\x1d\xf9\x1f1") && !cru.includes("\x1d\xf95"), "um corte, devolve o modo e não grava nada na impressora");
ok(comandosRetirada({ ...papel, maquina: "M".repeat(90), cliente: "c".repeat(90) }).split("\n").every((x) => limpo(x).length <= 40), "nada passa da largura da bobina");

const q = "2027-01-04T12:00:00Z", mais = (m: number) => Date.parse(q) + m * 60000;
ok(!atrasada(q, mais(9.9)) && atrasada(q, mais(10)) && !horaDeUrgencia(q, mais(119), new Set()) && horaDeUrgencia(q, mais(120), new Set()), "10 minutos e 2 horas, nos limites");
ok([5, 60, 130, 1500, 5000, -3].map((m) => tempoDaRetirada(q, mais(m))).join() === "5 min,1 h,2 h 10 min,1 dia,3 dias,0 min", "tempo por extenso; relógio atrasado não fica negativo");
const muitas = Array.from({ length: 20 }, (_, i) => ({ numero: `9${i}000`, maquina: "M".repeat(90), cliente: "c".repeat(90), atendente: "Neto", pedida_em: q }));
ok(textoDaUrgencia(muitas, mais(130)).length <= 1000 && textoDaUrgencia(muitas, mais(130)).includes("e mais 10") && textoDaUrgencia(muitas, mais(130)).endsWith("no Painel."), "lote cheio cabe na mensagem");

console.log(falhas ? `${falhas} FALHA(S)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
