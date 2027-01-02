// Aprovação comercial: regras e textos, sem banco. node --experimental-strip-types testes/decisao.mts
import { alvoDaAprovacao, camposDoValor, comLinhas, conferirAprovacao, decisaoLigada, lerConfigDecisao, linhasDaAprovacao, opcoesDeValor, passoDaDecisao, pendenciasParaAprovar, valoresDaOs, type PedidoAprovacao } from "../src/lib/decisao.ts";
import { chegadaDaPeca, diasDaEntrega } from "../src/lib/data-entrega.ts";
import { piorou, recomendar, type EntregaDaOs } from "../src/lib/recomendacao-entrega.ts";
import { minutoManaus, montarQuadro, REGRAS_INICIAIS, type Calendario, type Os, type Pessoa } from "../src/lib/oficina.ts";
import { canonicoDaOs, type OsDoBling } from "../src/lib/orcamento-tecnico.ts";
import { conferirContato } from "../src/lib/painel-contatos.ts";
import { previsaoDeCaixa, type AReceber } from "../src/lib/previsao-caixa.ts";
import { lerPagamento } from "../src/lib/painel.ts";

let n = 0, ruins = 0;
const ok = (c: unknown, nome: string, ver?: unknown) => { n++; if (!c) { ruins++; console.error("✗ " + nome, ver ?? ""); } };
const hoje = "2027-01-11", fer = new Set(["2027-01-20"]);
const os = (x: object = {}) => ({ id: 1, numero: "95000", contato: { id: 7 }, situacao: { id: 449531 }, servicos: [{ produto: { id: 1 }, horas: 1, valorUnitario: 150 }], pecas: [{ produto: { id: 2, codigo: "A1", nome: "Induzido" }, quantidade: 1, valorUnitario: 250 }], desconto: { valor: 0, unidade: "REAL" }, total: 400, ...x }) as unknown as OsDoBling;

// Chave
ok(!decisaoLigada(lerConfigDecisao(null), 95000) && !decisaoLigada(lerConfigDecisao({ modo: "x" }), 95000), "sem configuração: desligado");
ok(decisaoLigada(lerConfigDecisao({ modo: "escolhidas", so_os: [" 95000 "] }), 95000) && !decisaoLigada(lerConfigDecisao({ modo: "escolhidas", so_os: ["95000"] }), 95001), "escolhidas: só as da lista");

// Pendências
ok(!pendenciasParaAprovar(os(), null).length, "OS certa: nada impede", pendenciasParaAprovar(os(), null));
const impede = (o: OsDoBling, orc: Parameters<typeof pendenciasParaAprovar>[1] = null) => pendenciasParaAprovar(o, orc).join(" ");
ok(/sem cliente/.test(impede(os({ contato: {} }))) && /sem serviço/.test(impede(os({ servicos: [], total: 250 }))) && /sem preço: Induzido/.test(impede(os({ pecas: [{ produto: { nome: "Induzido" }, quantidade: 1, valorUnitario: 0 }], total: 150 }))), "cadastro incompleto trava");
ok(/não bate/.test(impede(os({ total: 380 }))), "soma que não bate trava");
ok(/não concluiu/.test(impede(os(), { estado: "rascunho", envio: "", pendentes: [] })) && /diferentes/.test(impede(os(), { estado: "concluido", envio: "divergente", pendentes: [] })) && /Falta resolver: x\./.test(impede(os(), { estado: "concluido", envio: "confirmado", pendentes: [{ texto: "x" }, { texto: "y", resolvida: {} }] })), "pendência do técnico trava");

// Valores
ok(JSON.stringify(valoresDaOs(os({ desconto: { valor: 10, unidade: "PERCENTUAL" }, total: 360 }))) === '{"cheio":400,"desconto":40,"total":360}', "desconto em % vira reais");
ok(JSON.stringify(valoresDaOs(os({ desconto: { valor: 30, unidade: "REAL" }, total: 370 }))) === '{"cheio":400,"desconto":30,"total":370}', "desconto em reais");
const sem = opcoesDeValor(valoresDaOs(os()), null), com = opcoesDeValor(valoresDaOs(os({ desconto: { valor: 30, unidade: "REAL" }, total: 370 })), null);
ok(sem.map((o) => `${o.id}${o.valor}`).join() === "bling400,pix380", "sem desconto: orçamento e Pix", sem);
ok(com.map((o) => `${o.id}${o.valor}`).join() === "bling370,cheio400", "com desconto: o do Bling e o cheio", com);

// Conferência
const p: PedidoAprovacao = { impressao: "", opcao: "bling", condicao: "Na retirada", recebido: 0, dia: "2027-01-15" };
const c = (x: Partial<PedidoAprovacao>, pago = 0, op = sem) => conferirAprovacao({ ...p, ...x }, op, pago, hoje, fer);
const erro = (x: Partial<PedidoAprovacao>, pago = 0) => { const r = c(x, pago); return r.ok ? "" : r.erro; };
const r1 = c({}); ok(r1.ok && r1.a.aReceber === 400 && r1.a.receberEm === "2027-01-15" && r1.a.recebido === 0, "na retirada: tudo a receber no dia", r1);
const r2 = c({ condicao: "Parte agora, parte na retirada", recebido: 150 }, 50); ok(r2.ok && r2.a.jaPago === 50 && r2.a.recebido === 150 && r2.a.aReceber === 200, "recebido e a receber separados", r2);
const r3 = c({ opcao: "pix", condicao: "Pix", recebido: 380 }); ok(r3.ok && r3.a.desconto === 20 && r3.a.aReceber === 0 && r3.a.receberEm === null, "Pix pago inteiro", r3);
ok(/Pix só vale/.test(erro({ opcao: "pix", condicao: "Pix", recebido: 100 })) && /Pix só vale/.test(erro({ opcao: "pix" })), "valor do Pix exige o Pix pago");
ok(/passa do que falta/.test(erro({ condicao: "Pix", recebido: 401 })) && /condição não é/.test(erro({ recebido: 10 })) && /Confira o valor/.test(erro({ condicao: "Pix", recebido: NaN })), "recebido conferido");
ok(/dinheiro entra/.test(erro({ condicao: "Faturado" })) && c({ condicao: "Faturado", receberEm: "2027-02-10" }).ok, "faturado pede o dia do dinheiro");
ok(/depois de hoje/.test(erro({ dia: hoje })) && /não abre/.test(erro({ dia: "2027-01-20" })) && /Escolha o dia/.test(erro({ dia: "2027-02-30" })) && /mudou no Bling/.test(erro({ opcao: "combinado" })), "dia e valor conferidos");

// O que vai ao Bling
const base = canonicoDaOs(os()), a3 = (r3 as Extract<typeof r3, { ok: true }>).a, alvo = alvoDaAprovacao(base, { desconto: 0, total: 400 }, a3);
ok(alvo.total === "380.00" && JSON.stringify(camposDoValor(os(), alvo)) === '{"desconto":{"valor":20,"unidade":"REAL"},"total":380}', "só desconto e total mudam", [alvo, camposDoValor(os(), alvo)]);
ok(JSON.stringify({ ...alvo, desconto: base.desconto, total: base.total }) === JSON.stringify(base), "peças e serviço iguais");
ok(!Object.keys(camposDoValor(os({ desconto: { valor: 20, unidade: "REAL" }, total: 380 }), alvo)).length, "já gravado: nada a mandar");
const linhas = linhasDaAprovacao((r2 as Extract<typeof r2, { ok: true }>).a, "Marcos Silva", hoje), obs = comLinhas("TAXA R$ 70,00\nPG R$ 50,00 em 05/01", linhas), pg = lerPagamento(obs);
ok(pg.pago === 200 && !pg.conferir, "recebido soma ao que já estava pago; a receber não", [obs, pg]);
ok(comLinhas(obs, linhas) === obs && obs.startsWith("TAXA R$ 70,00\n"), "escrever de novo não repete nem apaga");
ok(!/garantia|inviavel|inviável/i.test(obs), "sem palavras do robô");

// Passos
const passo = { base, canonico: alvo, destino: 647, origens: [449531, 42609], adiante: [700], agora: base, obsCertas: false, dataCerta: false, situacao: 449531 };
ok(passoDaDecisao(passo) === "gravar" && passoDaDecisao({ ...passo, agora: alvo, obsCertas: true, dataCerta: true }) === "situacao" && passoDaDecisao({ ...passo, agora: alvo, obsCertas: true, dataCerta: true, situacao: 647 }) === "pronto", "gravar, situação, pronto");
ok(passoDaDecisao({ ...passo, agora: alvo, obsCertas: true, dataCerta: true, situacao: 700 }) === "pronto", "a oficina já andou: não volta a situação");
ok(passoDaDecisao({ ...passo, agora: canonicoDaOs(os({ total: 450 })) }) === "divergente" && passoDaDecisao({ ...passo, situacao: 635 }) === "divergente", "mudou no meio: para");

// Negociação: objeções e próximo contato
const neg = conferirContato({ fila: "ap", resultado: "caro", objecoes: ["Quer parcelar", "inventada"], proximo: "2027-01-21" }, hoje, fer);
ok(neg.ok && neg.volta === "2027-01-21" && neg.objecoes.join() === "Quer parcelar", "próximo contato no dia escolhido, só objeção conhecida", neg);
ok(!conferirContato({ fila: "ap", resultado: "caro", proximo: "2027-01-20" }, hoje, fer).ok && conferirContato({ fila: "ap", resultado: "retorno", dia: "2027-01-14", proximo: "2027-01-21" }, hoje, fer).ok, "loja fechada não vale; retorno usa o dia dele");

// Caixa
const rec = (x: Partial<AReceber>): AReceber => ({ blingId: 1, numero: "1", cliente: "", tipo: "aprovada", valor: 100, entrou: 0, dia: hoje, conferir: false, ...x });
const cx = previsaoDeCaixa([rec({}), rec({ dia: "2027-01-10", entrou: 30 }), rec({ dia: "2027-02-01", valor: 50.1 }), rec({ entrou: 100 }), rec({ dia: null, valor: 7 })], hoje);
ok(cx.total === 227.1 && cx.faixas.map((f) => `${f.chave}${f.total}`).join() === "atrasado70,semana100,depois50.1,sem_dia7", "caixa por dia, sem o que já entrou", cx);

// Datas: oficina de mentira, com três pessoas
const cal: Calendario = { feriados: fer, ausencias: new Map() }, agora = minutoManaus(`${hoje}T08:00:00-04:00`);
const equipe: Pessoa[] = [{ id: "a", nome: "Teste A", papel: "tecnico", coordenador: true }, { id: "b", nome: "Teste B", papel: "tecnico", coordenador: false }, { id: "c", nome: "Teste C", papel: "auxiliar", coordenador: false }];
let id = 10;
const outra = (saida: string): Os => ({ id: ++id, n: String(id), maq: "FURADEIRA TESTE", cli: "", marca: "", modelo: "", tensao: "", porte: "maior", demolidor: false, bling: "", st: "oficina", entrada: "2027-01-04", saida, minuto: 600, proposta: null, limpa: true, prioridade: false, sacola: null, pecas: [], esperaLavar: false, semPecaOk: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null });
const quadro = (l: Os[]) => montarQuadro({ os: l, emCurso: [], equipe, cal, regras: REGRAS_INICIAIS, agora });
const nova = { id: 1, n: "95000", maq: "MARTELETE TESTE", porte: "media" as const, demolidor: false };
const livre = diasDaEntrega(quadro([]), nova);
ok(livre.dias.length === 8 && livre.sugerida === "2027-01-15" && !livre.dias.some((d) => d.iso === "2027-01-20" || d.iso === "2027-01-17"), "oficina vazia: sugere o 4º dia útil, sem domingo nem feriado", livre);
const t0 = performance.now(), cheia = diasDaEntrega(quadro(Array.from({ length: 150 }, (_, i) => outra(["2027-01-13", "2027-01-15", "2027-01-18"][i % 3]))), nova), ms = performance.now() - t0;
ok(cheia.sugerida !== "2027-01-15" && cheia.dias.some((d) => d.estado !== "cabe"), "oficina cheia: não sugere o dia que não cabe", cheia);
ok(ms < 4000, "conta rápida", ms);
// Recomendação pela condição do cliente, sem nova conta
const de = (entrega: EntregaDaOs["entrega"], faltam: EntregaDaOs["faltam"] = []): EntregaDaOs => ({ entrega, faltam, adianta: false }), iso = (d: string) => d;
ok(livre.primeira! < livre.sugerida! && recomendar(de(livre), "normal", iso).dia === livre.sugerida && recomendar(de(livre), "pressa", iso).dia === livre.primeira, "sem pressa, o prazo da loja; com pressa, o primeiro possível", livre);
ok(/prazo da loja/.test(recomendar(de(livre), "normal", iso).porque) && /Antes disso/.test(recomendar(de(cheia), "normal", iso).porque), "o porquê diz se foi o prazo ou a oficina cheia", recomendar(de(cheia), "normal", iso));
const meia = diasDaEntrega(quadro(Array.from({ length: 14 }, () => outra("2027-02-10"))), nova), adi = recomendar(de(meia), "adiantado", iso);
ok(meia.folgada!.uso <= 1 && adi.dia === meia.folgada!.iso && adi.dia! >= meia.sugerida! && /% ocupada|quase não há/.test(adi.porque), "adiantado: dia de oficina mais livre, nunca antes do prazo", { meia, adi });
const q0 = quadro([]), ch = chegadaDaPeca(q0, 12 * 1440), tarde = diasDaEntrega(q0, nova, { chegada: ch });
ok(tarde.chegada === "2027-01-24" && tarde.primeira! > tarde.chegada && tarde.dias[0].estado === "nao", "peça que demora: nenhuma data antes dela", tarde);
ok(/sem confirmação/.test(recomendar(de(tarde, [{ nome: "x", confirmada: false }]), "normal", iso).porque) && !/sem confirmação/.test(recomendar(de(tarde, [{ nome: "x", confirmada: true }]), "normal", iso).porque), "diz quando o fornecedor ainda não confirmou");
ok(diasDaEntrega(q0, nova, { incluir: "2027-02-12" }).dias.at(-1)!.iso === "2027-02-12", "dia fora da lista também é conferido");
ok(piorou("cabe", "aperta") && piorou(null, "nao") && !piorou("nao", "nao") && !piorou("aperta", "cabe") && recomendar(de(null), "normal", iso).dia === null, "só avisa se piorou; sem programação não inventa data");
console.log(`datas: ${Math.round(ms)} ms com 150 máquinas`);

console.log(ruins ? `${ruins} de ${n} com falha` : `${n} testes certos.`);
process.exit(ruins ? 1 : 0);
