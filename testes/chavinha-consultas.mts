// Chavinha: perguntas naturais sobre listas de OS (sem IA).
// Uso: node --experimental-strip-types testes/chavinha-consultas.mts
import { entenderPedido, umaLetra } from "../src/lib/chavinha.ts";
import { entraNaConsulta, fraseDaLista, fraseDaSituacao, periodoDaSaida, SITUACOES, situacaoParecida, SUGESTOES } from "../src/lib/chavinha-consultas.ts";

let falhas = 0;
const ok = (c: boolean, t: string, veio?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || veio === undefined ? "" : `  -> ${JSON.stringify(veio)}`)); if (!c) falhas++; };
/** Resumo do que ela entendeu: "situações|saída|quem". */
const le = (t: string) => {
  const p = entenderPedido(t);
  if (p.tipo !== "consulta") return p.tipo === "cliente" ? `cliente:${p.nome}` : p.tipo;
  const c = p.consulta;
  return [c.situacoes.join(c.qualquer ? "/" : "+"), c.saida ?? "", c.quem ? `${c.quem.papel ?? "?"}:${c.quem.nome}` : ""].join("|") + (p.nota ? "|nota" : "");
};
const caso = (t: string, esperado: string) => { const v = le(t); ok(v === esperado, `"${t}" = ${esperado}`, v); };

caso("quais as os em aprovada?", "aprovada||"); // frase real do gestor, 25/12/2026
caso("Quais OS estão aprovadas", "aprovada||");
caso("quantas aprovadas temos agora?", "aprovada||");
caso("me mostra as impedidas", "impedidas||");
caso("me mande as aprovadas", "aprovada||");
caso("tem alguma impedida?", "impedidas||");
caso("o que falta lavar?", "lavar||");
caso("quais máquinas não foram lavadas", "lavar||");
caso("montagem programada", "montagem||");
caso("o que está na oficina", "montagem||");
caso("quais estão esperando peça", "peca||");
caso("aguardando componentes", "componentes||");
caso("o que tem para separar", "separar||");
caso("prontas para a oficina", "prontas||");
caso("quais estão prontas?", "concluida||");
caso("serviço concluído", "concluida||");
caso("não aprovadas", "nao_aprovada||");
caso("quais não foram aprovadas", "nao_aprovada||");
caso("aguardando aprovação do cliente", "aguardando_aprovacao||");
caso("quais as máquinas paradas?", "paradas||");
caso("quais estão atrasadas", "criticas||");
caso("quais para remontar", "remontar||");
caso("OS em aberto", "em_aberto||");
caso("quais faltam orçar", "em_aberto||");
caso("aprovadas e impedidas", "aprovada/impedidas||");
caso("aprovadas que falta lavar", "aprovada+lavar||");
// Data de saída
caso("o que sai amanhã?", "|amanha|");
caso("quais OS saem hoje", "|hoje|");
caso("aprovadas que saem na sexta", "aprovada|sexta|");
caso("aprovadas sem data de saída", "aprovada|sem_data|");
caso("o que tem para entregar dia 26/12", "|26/12|");
caso("quais saem essa semana", "|semana|");
caso("quais saem nesta semana", "|semana|");
caso("o que sai segunda-feira", "|segunda|");
caso("o que tem para sair?", "perguntar");
// Quem
caso("o que está com o Janderson?", "||oficina:Janderson");
caso("fila do Gabriel", "||oficina:Gabriel");
caso("aprovadas da Bertolini", "aprovada||?:Bertolini");
caso("quais as OS impedidas do João da Silva?", "impedidas||?:João Silva");
caso("aprovadas do cliente Gabriel", "aprovada||cliente:Gabriel");
// Nunca inverte nem ignora calado
caso("quais não estão impedidas", "perguntar");
caso("aprovadas menos as da bertolini", "perguntar");
caso("quais as finalizadas", "perguntar");
caso("quais foram aprovadas hoje?", "aprovada|||nota");
caso("aprovadas com valor acima de 500", "aprovada||?:valor acima 500");
// O que já funcionava continua
caso("consegue me dizer as maquinas o jonathan?", "cliente:jonathan");
caso("todas as OS não finalizadas da Bertolini", "cliente:Bertolini");
caso("OS abertas do jonathan", "cliente:jonathan");
caso("quanto o jonathan deve", "cliente:jonathan");
caso("a 95078 foi aprovada?", "os");
caso("mude a 95064 para aprovada", "ainda_nao");
caso("me avise quando for aprovada", "ainda_nao");
caso("mande as aprovadas para o cliente", "ainda_nao");
for (const t of ["bom dia", "obrigado", "tudo bem?", "vou almoçar e volto mais tarde"]) caso(t, "sem_numero");
// Todo botão que ela oferece é entendido por ela
for (const s of SITUACOES) { const f = fraseDaSituacao(s.chave)!; caso(f, `${s.chave}||`); }
ok(SUGESTOES.every((t) => entenderPedido(t).tipo === "consulta"), "todas as sugestões funcionam");
ok(situacaoParecida("aprovda", umaLetra) === "OS em Aprovada" && situacaoParecida("impedias", umaLetra) === "Impedida" && situacaoParecida("jonathan", umaLetra) === null, "situação com letra errada é sugerida; nome de cliente não");

// Datas (25/12/2026 é sexta)
const H = "2026-12-25";
ok(periodoDaSaida("amanha", H)?.de === "2026-12-26" && periodoDaSaida("sexta", H)?.de === H && periodoDaSaida("segunda", H)?.de === "2026-12-28", "amanhã, sexta e segunda");
ok(periodoDaSaida("semana", H)?.ate === "2026-12-26" && periodoDaSaida("05/01", H)?.de === "2027-01-05" && periodoDaSaida("20/12", H)?.de === "2026-12-20", "semana até sábado; 05/01 é do ano que vem");
ok(periodoDaSaida("31/02", H)?.de === "9999-12-31", "data que não existe não acha nada");

// Filtro
const os = (situacao: string, grupos: string[], saida: string | null) => ({ situacao, grupos, saida });
const c = (situacoes: string[], qualquer = false, saida: string | null = null) => ({ situacoes, qualquer, saida });
ok(entraNaConsulta(os("Aprovada", [], null), c(["aprovada"]), H) && !entraNaConsulta(os("Não aprovada", [], null), c(["aprovada"]), H) && !entraNaConsulta(os("Aguardando aprovação", [], null), c(["aprovada"]), H), "Aprovada não traz Não aprovada nem Aguardando aprovação");
ok(entraNaConsulta(os("Aprovada", ["lavar"], null), c(["aprovada", "lavar"]), H) && !entraNaConsulta(os("Aprovada", [], null), c(["aprovada", "lavar"]), H), "duas ao mesmo tempo");
ok(entraNaConsulta(os("Impedida", ["impedidas"], null), c(["aprovada", "impedidas"], true), H), "uma ou outra");
ok(entraNaConsulta(os("Aprovada", [], "2026-12-26"), c([], false, "amanha"), H) && !entraNaConsulta(os("Aprovada", [], null), c([], false, "amanha"), H) && entraNaConsulta(os("Aprovada", [], null), c([], false, "sem_data"), H), "saída amanhã e sem data");
ok(fraseDaLista(12, c(["aprovada"], false, "amanha"), H, null) === "São 12 OS em Aprovada, com saída amanhã (26/12):", "frase com saída", fraseDaLista(12, c(["aprovada"], false, "amanha"), H, null));
ok(fraseDaLista(0, c(["impedidas"]), H, null) === "Nenhuma OS em Impedida agora." && fraseDaLista(1, c([], false, "sem_data"), H, null) === "É 1 OS sem data de saída:", "nenhuma e uma");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
