// OS que vai ao Bling (pedaço 5). Uso: node --experimental-strip-types testes/os-para-bling.mts
import { remessaDoTexto } from "../src/lib/orcamento.ts";
import { retornoEmGarantia, ehGarantiaFabrica, nomeVendedorBling, linhaWhatsapp, CATEGORIA_GARANTIA, CATEGORIA_VENDA_SERVICOS, CONTATO_NOVO, proximoDoRodizio, proximoNumeroLivre, ehClienteTeste, faltasParaBling, MARCA_TESTE, montarCorpoOs, textoAcessorios, textoEquipamento, conferirOsGravada, ehOsDoAtendimento, MARCA_BSH_FLOW, pessoaDeContato, semWhatsappPorExcecao, temMarcaBshFlow, type EntradaParaBling } from "../src/lib/os-para-bling.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

const base: EntradaParaBling = {
  codigo: "ATD-000123", tipoAtendimento: "normal", data: "2026-12-16",
  cliente: { nome: "TESTE BSH", blingContatoId: 999 },
  maquina: { tipo: "Martelete", marca: "Makita", modelo: "HR2470", tensao: "220V", numeroSerie: " 12345 " },
  defeitosRapidos: ["Não liga"], defeitoRelatado: "parou  de repente", condicao: ["Carcaça: Boa", "Cabo: Bom"], condicaoObs: null,
  acessorios: [{ item: "punho" }, { item: "bateria", qtd: 2 }, { item: "outro", texto: "maleta azul" }], acessoriosNenhum: false, acessoriosObs: null,
  pedidosCliente: "ver escovas", servicoBlingId: 555, servicoDescricao: "SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA", valorServico: 150,
  taxaAnalise: 105, taxaDispensada: false, osAnteriorNumero: null, garantiaFabricante: null, garantiaLinha: null, notaFiscal: null, prazoCliente: null, vendedorBlingId: 14125501495, teste: true,
};

const c = montarCorpoOs(base);
ok(c.equipamento === "MARTELETE HR2470 220V MAKITA", "equipamento no padrão da loja (TIPO MODELO TENSÃO MARCA)");
ok(c.contato.id === 999 && !("numero" in c), "contato do Bling e SEM número (o Bling escolhe)");
ok(!("dataPrevista" in c), "data prevista em branco");
ok(c.numeroSerieEquipamento === "12345", "série sem espaços");
ok(montarCorpoOs({ ...base, notaFiscal: " 8134 " }).numeroSerieEquipamento === "12345     REMESSA 8134", "série + espaço + REMESSA no campo de série");
ok(montarCorpoOs({ ...base, maquina: { ...base.maquina, numeroSerie: null }, notaFiscal: "8134" }).numeroSerieEquipamento === "REMESSA 8134", "sem série: só a remessa");
const pz = montarCorpoOs({ ...base, prazoCliente: "2026-12-20" });
ok(pz.dataPrevista === "2026-12-20" && pz.observacoesInternas.includes("Cliente precisa até 20/12/2026"), "prazo do cliente na Data prevista e nas obs internas");
ok(montarCorpoOs(base).dataPrevista === undefined, "sem prazo: Data prevista em branco");
ok(montarCorpoOs({ ...base, tipoAtendimento: "garantia_fabricante", garantiaFabricante: "bosch", garantiaLinha: "profissional", notaFiscal: "555" }).numeroSerieEquipamento === "12345", "garantia de fábrica: NF não vira REMESSA na série");
ok(remessaDoTexto(montarCorpoOs({ ...base, notaFiscal: "8134" }).numeroSerieEquipamento) === "8134", "PDF/busca acham a remessa no campo de série");
ok(c.descricaoProblema.split("\n")[0] === "Não liga. parou de repente", "1ª linha do problema = defeito");
ok(!/garantia/i.test(c.descricaoProblema + c.observacoes + c.observacoesInternas), "OS normal não tem a palavra garantia (o Make decide por ela)");
ok(c.observacoesInternas.startsWith(MARCA_TESTE) && c.observacoesInternas.includes("ATD-000123"), "marca de teste e código interno nas obs internas");
ok(c.observacoes.includes("Acessórios: Punho, Bateria (2), maleta azul") && c.observacoes.includes("Carcaça: Boa"), "acessórios e condição nas observações");
const cn = montarCorpoOs({ ...base, condicao: ["Carcaça: 8", "Cabo e plugue: N/A", "Defeito: Oxidação"], condicaoObs: "risco leve" });
ok(cn.observacoes.split("\n")[1] === "Condição na entrada: notas de 0 a 10, só visual: Carcaça 8, Cabo e plugue N/A. Média 8,0 (1 de 6 avaliadas). Defeitos vistos: Oxidação. risco leve", "condição com notas na mesma linha das observações");
ok(JSON.stringify({ ...cn, observacoes: "" }) === JSON.stringify({ ...c, observacoes: "" }), "as notas não mudam nenhum outro campo do Bling");
ok(c.servicos.length === 1 && c.servicos[0].produto.id === 555 && c.servicos[0].valorUnitario === 150 && c.servicos[0].horas === 1 && c.servicos[0].valorTotal === 150 && c.servicos[0].precoLista === 150 && c.totalServicos === 150 && c.total === 150, "serviço com 1 hora e totais preenchidos (a API do Bling não calcula)");
ok(c.data === "2026-12-16", "data da entrada");
ok(c.vendedor.id === 14125501495, "vendedor do Bling (obrigatório)");
ok(faltasParaBling({ ...base, vendedorBlingId: null }).some((f) => f.includes("vendedor")), "sem vendedor não grava");
ok(proximoNumeroLivre(95031, new Set([95032, 95033])) === 95034 && proximoNumeroLivre(95031, new Set()) === 95032, "próximo número livre pula os ocupados");

const g = montarCorpoOs({ ...base, tipoAtendimento: "garantia_fabricante", garantiaFabricante: "bosch", garantiaLinha: "profissional", notaFiscal: "123" });
ok(g.descricaoProblema.includes("GARANTIA BOSCH (linha profissional) - NF 123"), "garantia de fabricante escreve GARANTIA BOSCH");
const r = montarCorpoOs({ ...base, tipoAtendimento: "retorno", osAnteriorNumero: "94990" });
ok(r.descricaoProblema.includes("Retorno de serviço da OS 94990") && !/garantia/i.test(r.descricaoProblema), "retorno cita a OS anterior sem 'garantia'");
ok(!montarCorpoOs({ ...base, teste: false }).observacoesInternas.includes(MARCA_TESTE), "fora do teste não marca");
ok(montarCorpoOs({ ...base, taxaDispensada: true }).observacoesInternas.includes("dispensada"), "taxa dispensada anotada");

ok(faltasParaBling({ ...base, cliente: { nome: "X", blingContatoId: null } }).length === 1, "falta contato do Bling");
let lancou = false;
try { montarCorpoOs({ ...base, servicoBlingId: null }); } catch { lancou = true; }
ok(lancou, "sem serviço do Bling não monta");
ok(textoEquipamento({ ...base.maquina, tensao: "bateria", modelo: "DHP490" }) === "MARTELETE DHP490 BATERIA MAKITA", "máquina a bateria");
ok(textoAcessorios({ acessorios: [], acessoriosNenhum: true, acessoriosObs: null }) === "Nenhum acessório", "nenhum acessório");
ok(ehClienteTeste("TESTE BSH") && ehClienteTeste("teste bsh marcus") && !ehClienteTeste("Marcus") && !ehClienteTeste("TESTE"), "só cliente TESTE BSH");

// Saída do modo teste (Marcus, 16/12/2026)
ok(c.categoria.id === CATEGORIA_VENDA_SERVICOS && g.categoria.id === CATEGORIA_GARANTIA, "categoria: Venda de Serviços; garantia de fábrica = Garantia");
ok(r.categoria.id === CATEGORIA_VENDA_SERVICOS, "retorno de serviço vai como Venda de Serviços");
ok(textoEquipamento({ ...base.maquina, tipo: "Martelos 2-4 kg" }, { "MARTELOS 2-4 KG": "MARTELETE" }) === "MARTELETE HR2470 220V MAKITA", "tabela de nomes: tipo do catálogo vira nome da loja");
ok(textoEquipamento({ ...base.maquina, tipo: "Esmerilhadeira Angular", marca: "Bosch", modelo: "GWS 9-125 S", tensao: "127V" }, { "ESMERILHADEIRA ANGULAR": "ESMERILHADEIRA" }) === "ESMERILHADEIRA GWS 9-125 S 127V BOSCH", "tabela de nomes sem acento e em maiúsculas");
ok(textoEquipamento({ ...base.maquina, tipo: "Serra mármore" }) === "SERRA MARMORE HR2470 220V MAKITA", "tipo fora da tabela sai como está, sem acento");
ok(proximoDoRodizio(null) === 14125501495 && proximoDoRodizio(14125501495) === 14131686065 && proximoDoRodizio(14131686065) === 14125501495, "rodízio Marcus/Neto alterna");
ok(faltasParaBling({ ...base, cliente: { nome: "Novo", blingContatoId: CONTATO_NOVO } }).length === 0, "cliente novo (será criado no Bling) não é falta");
ok(montarCorpoOs(base).vendedor.id === 14125501495 && montarCorpoOs({ ...base, vendedorBlingId: 15596042235 }).vendedor.id === 15596042235, "vendedor escolhido vai no corpo");

// Mensagens para a pessoa de contato (Marcus, 16/12/2026)
ok(linhaWhatsapp({ nome: "Pedro Ávila", telefone: "(92) 99999-8743" }) === "WHATSAPP: 92999998743 (PEDRO AVILA)", "marca WHATSAPP: número primeiro, nome sem acento");
ok(linhaWhatsapp({ nome: "X", telefone: "123" }) === "" && linhaWhatsapp(null) === "", "sem celular válido: sem marca");
ok(montarCorpoOs({ ...base, mensagensPara: { nome: "Pedro", telefone: "92999998743" } }).observacoesInternas.endsWith("WHATSAPP: 92999998743 (PEDRO)"), "marca vai nas obs internas");
ok(!montarCorpoOs(base).observacoesInternas.includes("WHATSAPP"), "sem pessoa escolhida: sem marca");

// Resumo/painel da OS de garantia (Marcus, 17/12/2026)
ok(nomeVendedorBling(14125501495) === "Marcus" && nomeVendedorBling(999) === null, "vendedor: nome pelo código do Bling");
ok(ehGarantiaFabrica({ categoria: String(CATEGORIA_GARANTIA), obsInternas: "x" }), "categoria Garantia = garantia de fábrica");
ok(ehGarantiaFabrica({ categoria: CATEGORIA_VENDA_SERVICOS, tipoSistema: "garantia_fabricante" }), "aberta como garantia no sistema");
ok(!ehGarantiaFabrica({ categoria: CATEGORIA_GARANTIA, obsInternas: "GARANTIA NEGADA: mau uso" }), "garantia negada volta a cobrar");
ok(!ehGarantiaFabrica({ categoria: CATEGORIA_VENDA_SERVICOS }), "OS normal não é garantia");

// Retorno que pode ser garantia da loja (Marcus, 17/12/2026: robô de Boas-vindas procura "garantia")
{
  const ret = { ...base, tipoAtendimento: "retorno" as const, osAnteriorNumero: "93735" };
  const g = montarCorpoOs({ ...ret, retornoDentroPrazo: true, mauUso: false });
  ok(/GARANTIA DA LOJA - EM ANÁLISE: retorno da OS 93735 \(mau uso avaliado pelo técnico\)/.test(g.descricaoProblema) && g.categoria.id === CATEGORIA_GARANTIA, "retorno no prazo sem mau uso visível: garantia EM ANÁLISE + categoria Garantia");
  ok(g.observacoesInternas.includes("taxa de análise informada R$ 105,00, cobrada só se a garantia for negada"), "retorno em análise: taxa informada para o caso de garantia negada");
  ok(!/garantia\s+negada/i.test(g.descricaoProblema + g.observacoes + g.observacoesInternas), "nunca escreve a marca de garantia negada na entrada (o Make leria como negada)");
  ok(g.descricaoProblema.split("\n")[0].startsWith("Não liga"), "1ª linha continua sendo o defeito");
  const fora = montarCorpoOs({ ...ret, retornoDentroPrazo: false, mauUso: false });
  ok(!/garantia/i.test(fora.descricaoProblema) && fora.categoria.id === CATEGORIA_VENDA_SERVICOS, "retorno fora do prazo: OS normal");
  const mau = montarCorpoOs({ ...ret, retornoDentroPrazo: true, mauUso: true });
  ok(!/garantia/i.test(mau.descricaoProblema) && mau.categoria.id === CATEGORIA_VENDA_SERVICOS, "retorno com mau uso: OS normal");
  ok(!retornoEmGarantia({ tipoAtendimento: "retorno", retornoDentroPrazo: true, mauUso: null }), "mau uso não informado: não é garantia");
  const fab = montarCorpoOs({ ...base, tipoAtendimento: "garantia_fabricante", garantiaFabricante: "bosch", garantiaLinha: "industrial", notaFiscal: "545545" });
  ok(/GARANTIA BOSCH \(linha industrial\) - NF 545545 - EM ANÁLISE/.test(fab.descricaoProblema), "garantia de fábrica entra EM ANÁLISE, com a palavra GARANTIA");
  ok(fab.observacoesInternas.includes("cobrada só se a garantia for negada") && !/garantia\s+negada/i.test(fab.observacoesInternas), "garantia de fábrica: taxa informada para o caso de recusa");
  ok(mau.observacoesInternas.includes("taxa de análise informada R$ 105,00") && !mau.observacoesInternas.includes("garantia"), "mau uso visível: taxa normal, sem falar de garantia");
}

// Conferência depois de gravar (20/12/2026): OS relida igual ao Bling devolve (formato real da 95063).
{
  const env = { numero: "95063", ...montarCorpoOs({ ...base, teste: false, prazoCliente: "2026-12-21", notaFiscal: "8134" }) };
  const lida = {
    id: 1, numero: "95063", data: env.data, dataPrevista: env.dataPrevista, equipamento: env.equipamento,
    numeroSerieEquipamento: env.numeroSerieEquipamento!.replace(/\s+/g, " "), descricaoProblema: env.descricaoProblema,
    observacoes: env.observacoes.replace(/\n/g, "\r\n"), observacoesInternas: "Taxa de orçamento informada ao cliente: R$ 35,00. " + env.observacoesInternas,
    contato: { id: 999, nome: "TESTE" }, vendedor: { id: 14125501495 }, categoria: { id: CATEGORIA_VENDA_SERVICOS },
    situacao: { id: 632, nome: "Em aberto" }, pecas: [], total: 150, totalServicos: 150,
    servicos: [{ horas: 1, produto: { id: 555, nome: "X" }, precoLista: 150, valorTotal: 150, valorUnitario: 150 }],
  };
  ok(conferirOsGravada(env, lida).length === 0, "conferência: OS igual = confirmada (espaços, \\r\\n e linha do Make na frente não contam)");
  const zero = conferirOsGravada(env, { ...lida, total: 0, totalServicos: 0 });
  ok(zero.some((x) => x.campo === "Total da OS" && x.noBling === "R$ 0,00"), "conferência: total R$ 0,00 no Bling = divergente (caso 95032)");
  ok(conferirOsGravada(env, { ...lida, contato: { id: 1 } }).some((x) => x.campo === "Cliente (contato)"), "conferência: cliente trocado = divergente");
  ok(conferirOsGravada(env, { ...lida, observacoesInternas: "outra coisa" }).some((x) => x.campo === "Observações internas"), "conferência: obs internas sem o texto do sistema = divergente");
  ok(conferirOsGravada(env, { ...lida, dataPrevista: "0000-00-00" }).some((x) => x.campo === "Data prevista"), "conferência: data prevista perdida = divergente");
  ok(conferirOsGravada(env, { ...lida, servicos: [] }).some((x) => x.campo.startsWith("Serviços")), "conferência: serviço sumiu = divergente");
  ok(conferirOsGravada(env, { ...lida, situacao: { nome: "Orçada" } }).some((x) => x.campo === "Situação"), "conferência: nasceu fora de Em aberto = divergente");
  ok(conferirOsGravada({ ...env, dataPrevista: undefined }, { ...lida, dataPrevista: "0000-00-00" }).length === 0, "conferência: sem prazo e Bling 0000-00-00 = igual");
  ok(ehOsDoAtendimento(lida.observacoesInternas, "ATD-000123") && !ehOsDoAtendimento(lida.observacoesInternas, "ATD-000012"), "código ATD identifica a OS (sem confundir ATD-000012 com ATD-000123)");
}


// Marca BSH FLOW (Marcus 20/12): só quando o sistema envia; o Make pula a OS que tem a marca.
ok(montarCorpoOs({ ...base, envioPeloSistema: true }).observacoesInternas.split("\n").includes(MARCA_BSH_FLOW), "OS do sistema leva a marca BSH FLOW");
ok(!montarCorpoOs({ ...base, envioPeloSistema: false }).observacoesInternas.includes("BSH FLOW"), "OS sem envio pelo sistema não leva a marca");
ok(temMarcaBshFlow(`Observação qualquer\n${MARCA_BSH_FLOW}`) && !temMarcaBshFlow("Entrada pelo Sistema de OS (ATD-1)") && !temMarcaBshFlow(undefined), "só OS com a marca sai pelo sistema; sem marca é do Make");
ok(semWhatsappPorExcecao(true, null) && semWhatsappPorExcecao(true, ""), "lista de exceção sem pessoa de contato: não manda WhatsApp");
ok(!semWhatsappPorExcecao(true, "92999998743") && !semWhatsappPorExcecao(false, null), "pessoa de contato tem prioridade; fora da lista manda normal");
// Pessoa de contato lida de volta das obs internas (prioridade sobre o celular do cadastro).
const pc = pessoaDeContato(`Entrada pelo Sistema de OS (ATD-1)\n${linhaWhatsapp({ nome: "Pedro Ávila", telefone: "(92) 99999-8743" })}\n${MARCA_BSH_FLOW}`);
ok(pc?.celular === "92999998743" && pc?.nome === "PEDRO AVILA", "pessoa de contato: número e nome");
ok(pessoaDeContato("WHATSAPP: 9298273381") ?.celular === "9298273381" && pessoaDeContato("sem linha") === null, "pessoa de contato sem nome / sem linha");
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
