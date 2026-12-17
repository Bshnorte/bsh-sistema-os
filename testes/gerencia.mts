// Regras da página Gerência (pedaço 1): mapa de estações, fora do mapa e metas.
// Uso: node --experimental-strip-types testes/gerencia.mts
import {
  estacaoDe, desviosDaOs, lerMetas, metaFaturamento, ritmoDaMeta, destinoRecusada, mediana, METAS_INICIAIS, ESTACOES,
  aprovacoesNoMes, cascataDaDiferenca, fluxoDasEstacoes, ehPassivo, situacaoAprovada, situacaoSemConserto,
  type MudancaMapa, type RegistroSituacao,
} from "../src/lib/gerencia.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const est = (n: string) => estacaoDe(n)?.chave ?? null;

// Estações com os nomes reais das situações do Bling
ok(est("Em aberto") === "entrada", "Em aberto → Entrada");
ok(est("Orçada") === "orcamento", "Orçada → Orçamento");
ok(est("Aguardando consultor") === "consultor", "Aguardando consultor → Consultor");
ok(est("Liberado Para Negociação") === "negociacao" && est("Aguardando aprovação") === "negociacao", "Liberado / Aguardando aprovação → Negociação");
ok(est("Aprovada") === "pecas" && est("picking peças (aprovado)") === "pecas" && est("Aguardando componentes") === "pecas" && est("aguardando peça") === "pecas", "Aprovada / picking / componentes / peça → Peças");
ok(est("Consertar equipamento") === "oficina" && est("Em andamento") === "oficina", "Consertar equipamento / Em andamento → Oficina");
ok(est("serviço concluído") === "pronta", "Serviço concluído → Pronta");
ok(est("Não aprovada") === "sem_conserto" && est("Montar equipamento") === "sem_conserto" && est("remontado sem conserto") === "sem_conserto", "Não aprovada / Montar / Remontado → Sem conserto");
ok(est("Finalizada") === "saida" && est("Finalizada sem conserto") === "saida" && est("Sucata") === "saida", "Finalizada / sem conserto / Sucata → Saída");
ok(est("teste") === null && est("DUMMY") === null && est("") === null, "teste / DUMMY / vazio → fora do mapa");
ok(ESTACOES.every((e) => e.proximas.every((p) => ESTACOES.some((x) => x.chave === p))), "próximas permitidas existem");

// Fora do mapa
const hoje = "2026-12-19";
const base = { situacao: "Aguardando aprovação", data: "2026-12-15", data_prevista: null, data_conclusao: null, obs: "", dias: 1, faixa: "ok" as const };
const h = (s: string, v: string, origem: MudancaMapa["origem"] = "mudanca"): MudancaMapa => ({ situacao_nome: s, visto_em: `${v}T14:00:00Z`, origem });

ok(desviosDaOs({ ...base, data: "2026-12-10" }, [h("Orçada", "2026-12-17"), h("Liberado Para Negociação", "2026-12-18")], hoje).length === 0, "OS antiga (antes de 14/12) não entra nos alertas");
const pulou = desviosDaOs(base, [h("Em aberto", "2026-12-15", "nova"), h("Orçada", "2026-12-17"), h("Liberado Para Negociação", "2026-12-18")], hoje);
ok(pulou.length === 1 && pulou[0].tipo === "pulou" && /Orçamento.*Negociação/.test(pulou[0].texto), "Orçada → Liberado (sem consultor) = pulou estação");
ok(desviosDaOs(base, [h("Orçada", "2026-12-16"), h("Liberado Para Negociação", "2026-12-16")], hoje).length === 0, "mudança antes de 17/12 não é conferida (consultor não existia)");
ok(desviosDaOs(base, [h("Orçada", "2026-12-17"), h("Aguardando consultor", "2026-12-17"), h("Liberado Para Negociação", "2026-12-18"), h("Aguardando aprovação", "2026-12-18")], hoje).length === 0, "caminho certo não gera desvio");
const volta = desviosDaOs({ ...base, situacao: "Em aberto" }, [h("Aprovada", "2026-12-17"), h("Em aberto", "2026-12-18")], hoje);
ok(volta.some((d) => d.tipo === "voltou"), "Aprovada → Em aberto = caminho não permitido");
ok(desviosDaOs({ ...base, situacao: "Aguardando componentes" }, [h("Consertar equipamento", "2026-12-17"), h("Aguardando componentes", "2026-12-18")], hoje).every((d) => d.tipo !== "voltou"), "Oficina → componentes é permitido (intercorrência)");
ok(desviosDaOs({ ...base, situacao: "DUMMY" }, [], hoje).some((d) => d.tipo === "fora"), "situação fora do mapa");
ok(desviosDaOs({ ...base, faixa: "vermelho", dias: 6 }, [], hoje).some((d) => d.tipo === "prazo"), "faixa vermelha = parada além do prazo");
ok(desviosDaOs({ ...base, situacao: "Não aprovada", faixa: "vermelho", dias: 6 }, [], hoje).length === 0, "sem conserto: prazo de 30 dias fica para depois");
ok(desviosDaOs({ ...base, situacao: "Aguardando componentes", dias: 7 }, [], hoje).some((d) => d.tipo === "prazo" && /7 dias/.test(d.texto)), "componentes 7 dias = cobra PCP");
ok(desviosDaOs({ ...base, situacao: "Aguardando componentes", dias: 6 }, [], hoje).length === 0, "componentes 6 dias = ainda não");
ok(desviosDaOs({ ...base, situacao: "Aprovada", data_prevista: "2026-12-18" }, [], hoje).some((d) => d.tipo === "data_cliente"), "passou da data combinada sem estar pronta");
ok(desviosDaOs({ ...base, situacao: "Aprovada", data_prevista: "2026-12-19" }, [], hoje).length === 0, "data combinada é hoje = ainda não");
ok(desviosDaOs({ ...base, situacao: "serviço concluído", data_prevista: "2026-12-18" }, [], hoje).every((d) => d.tipo !== "data_cliente"), "pronta não recebe alerta de data do cliente");
ok(desviosDaOs({ ...base, situacao: "serviço concluído", data_conclusao: "2026-12-18" }, [], hoje).some((d) => d.tipo === "registro"), "pronta sem PAGAMENTO: = faltou registro");
ok(desviosDaOs({ ...base, situacao: "serviço concluído", data_conclusao: "2026-12-18", obs: "PAGAMENTO: NA RETIRADA" }, [], hoje).length === 0, "pronta com PAGAMENTO: ok");
ok(desviosDaOs({ ...base, situacao: "serviço concluído", data_conclusao: "2026-12-16" }, [], hoje).length === 0, "concluída antes de 17/12 não cobra a linha PAGAMENTO");

// Metas
ok(metaFaturamento(METAS_INICIAIS) === 94500, "meta inicial: 300 × 90% × R$ 350 = R$ 94.500");
const m = lerMetas({ entrada: "250", aprovacao: 85, ticket: 400, devolvidas: 0.8, repositorio: "20" });
ok(m.entrada === 250 && m.aprovacao === 0.85 && m.ticket === 400 && m.devolvidas === 0.8 && m.repositorio === 0.2, "lê metas digitadas (85 = 85%)");
ok(JSON.stringify(lerMetas(null)) === JSON.stringify(METAS_INICIAIS), "sem metas no banco = metas iniciais");
ok(lerMetas({ entrada: -3, ticket: "x" }).entrada === 300 && lerMetas({ ticket: "x" }).ticket === 350, "valor inválido volta ao inicial");

// Ritmo contra a meta (dezembro/2026: 26 dias de loja aberta sem feriados; 25/12 feriado = 25)
const feriados = new Set(["2026-12-25"]);
const r = ritmoDaMeta(150, 300, "2026-12-15", feriados);
// 1 a 15/12: 13 dias abertos (domingos 6 e 13 fechados); mês: 27 seg-sáb − 1 feriado = 26
ok(r.esperadoAteHoje === Math.round((300 * 13) / 26), `esperado até 15/12 = ${r.esperadoAteHoje}`);
ok(r.faixa === "verde" && r.projecao === 300, "150 em 13 dias = no ritmo, projeção 300");
ok(ritmoDaMeta(120, 300, "2026-12-15", feriados).faixa === "vermelho", "120 em 13 dias = abaixo (80%)");
ok(ritmoDaMeta(140, 300, "2026-12-15", feriados).faixa === "amarelo", "140 em 13 dias = pouco abaixo (93%)");

// Destino das não aprovadas
ok(destinoRecusada("Finalizada sem conserto") === "devolvida" && destinoRecusada("Sucata") === "repositorio", "devolvida / repositório");
ok(destinoRecusada("Não aprovada") === "na_loja" && destinoRecusada("remontado sem conserto") === "na_loja" && destinoRecusada("Finalizada") === null, "na loja / consertada");
ok(mediana([5, 1, 3]) === 3 && mediana([1, 2, 3, 4]) === 2.5 && mediana([]) === null, "mediana");

// G1: aprovadas no mês pela data da aprovação (decisão do gestor, 17/12/2026)
ok(situacaoAprovada("Aprovada") && situacaoAprovada("Consertar equipamento") && situacaoAprovada("serviço concluído") && situacaoAprovada("Finalizada"), "situações aprovadas");
ok(!situacaoAprovada("Finalizada sem conserto") && !situacaoAprovada("Aguardando aprovação") && !situacaoAprovada("Sucata"), "não aprovadas");
ok(situacaoSemConserto("Finalizada sem conserto") && situacaoSemConserto("Sucata") && situacaoSemConserto("Não aprovada") && !situacaoSemConserto("Finalizada"), "sem conserto");
const reg = (bling_id: number, situacao_nome: string, anterior: string | null, quando: string, origem: RegistroSituacao["origem"] = "mudanca"): RegistroSituacao =>
  ({ bling_id, situacao_nome, situacao_anterior_nome: anterior, visto_em: quando, origem });
const entradasOs = new Map<number, string | null>([[1, "2026-12-12"], [2, "2026-11-20"], [3, "2026-12-03"], [4, "2026-11-10"], [5, "2026-12-12"], [6, "2026-12-01"]]);
const ap = aprovacoesNoMes([
  reg(1, "Aguardando aprovação", "Liberado Para Negociação", "2026-12-14T15:00:00Z"),
  reg(1, "Aprovada", "Aguardando aprovação", "2026-12-15T15:00:00Z"),
  reg(1, "Consertar equipamento", "Aprovada", "2026-12-16T15:00:00Z"),
  reg(2, "Aprovada", "Aguardando aprovação", "2026-11-30T15:00:00Z"),
  reg(2, "Consertar equipamento", "Aprovada", "2026-12-02T15:00:00Z"),
  reg(3, "Aprovada", null, "2026-12-11T13:00:00Z", "inicio_registro"),
  reg(4, "Aguardando componentes", null, "2026-12-11T13:00:00Z", "inicio_registro"),
  reg(5, "Aprovada", "Aguardando aprovação", "2026-12-01T03:30:00Z"),
  reg(6, "Aprovada", "Aguardando aprovação", "2026-12-18T15:00:00Z"),
], "2026-12-01", "2026-12-17", entradasOs);
const apIds = ap.map((a) => a.bling_id).sort();
ok(JSON.stringify(apIds) === "[1,3]", `aprovadas no mês = [1,3] (veio ${JSON.stringify(apIds)})`);
ok(ap.find((a) => a.bling_id === 1)?.dia === "2026-12-15" && !ap.find((a) => a.bling_id === 1)?.estimada, "OS 1 aprovada em 15/12 (troca de estação depois não conta de novo)");
ok(ap.find((a) => a.bling_id === 3)?.estimada === true, "OS 3: entrou no mês e já estava aprovada no início do registro = estimada");
ok(!apIds.includes(2), "OS 2: aprovada em novembro, mudou de estação em dezembro = não conta");
ok(!apIds.includes(4), "OS 4: entrou em novembro, aprovada antes do registro = data desconhecida, fica fora");
ok(!apIds.includes(5), "OS 5: 01/12 03:30 UTC = 30/11 em Manaus = fora do mês");
ok(!apIds.includes(6), "OS 6: aprovada depois de hoje = fora");

// G1: cascata soma exatamente a diferença
const c = cascataDaDiferenca({ entradasEsperadas: 165, entraram: 148, decididas: 106, aprovadasSafra: 89, valorSafra: 25365, aprovadoNoMes: 25401, metas: { aprovacao: 0.9, ticket: 350 } });
const somaPartes = c.partes.reduce((s2, p) => s2 + p.valor, 0);
ok(Math.abs(somaPartes - c.diferenca) <= 3, `partes somam a diferença (${somaPartes} ≈ ${Math.round(c.diferenca)})`);
ok(Math.round(c.diferenca) === Math.round(165 * 0.9 * 350 - 25401), "diferença = ritmo hoje − aprovado no mês");
ok(c.partes.find((p) => p.chave === "entradas")!.valor === Math.round(17 * 0.9 * 350), "entradas: 17 a menos × 90% × R$ 350");
ok(c.partes.find((p) => p.chave === "sem_decisao")!.valor === Math.round(42 * 0.9 * 350), "sem decisão: 42 OS × 90% × R$ 350");
ok(c.partes.find((p) => p.chave === "outros_meses")!.valor === -36, "outros meses: negativo = ajudou");

// G2: fluxo da semana e gargalo
const fl = fluxoDasEstacoes([
  reg(10, "Orçada", "Em aberto", "2026-12-15T15:00:00Z"),
  reg(11, "Aguardando consultor", "Orçada", "2026-12-15T16:00:00Z"),
  reg(12, "Em aberto", null, "2026-12-16T15:00:00Z", "nova"),
  reg(13, "Aguardando componentes", "Aprovada", "2026-12-16T15:00:00Z"),
  reg(14, "Aprovada", null, "2026-12-11T13:00:00Z", "inicio_registro"),
  reg(15, "Orçada", "Em aberto", "2026-12-01T15:00:00Z"),
], "2026-12-11", "2026-12-17");
ok(fl.get("entrada")!.entrou === 1 && fl.get("entrada")!.saiu === 1, "Entrada: 1 entrou (nova), 1 saiu");
ok(fl.get("orcamento")!.entrou === 1 && fl.get("orcamento")!.saiu === 1 && fl.get("consultor")!.entrou === 1, "Orçamento e Consultor");
ok(fl.get("pecas")!.entrou === 0 && fl.get("pecas")!.saiu === 0, "Aprovada → componentes = mesma estação, não conta");

// G2: passivo antigo (> 90 dias no caminho aprovado)
ok(ehPassivo({ estacao: "pronta", data: "2026-09-01" }, "2026-12-17"), "pronta desde setembro = passivo");
ok(!ehPassivo({ estacao: "pronta", data: "2026-10-01" }, "2026-12-17"), "pronta desde outubro (77 dias) = não");
ok(!ehPassivo({ estacao: "negociacao", data: "2026-01-01" }, "2026-12-17"), "negociação antiga não é passivo (fora do caminho aprovado)");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
