// Registro do contato com o cliente no Painel: dias, volta à fila e próxima ação. Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/painel-contatos.mts
import { acaoDoContato, conferirContato, contatosPorOs, diaAnotado, diasSugeridos, diaUtil, OPCOES, RESPOSTAS, textoDoContato, type Contato } from "../src/lib/painel-contatos.ts";
import { assuntoDe, chips, emEspera, FILAS, filaDe, filtro, lerFiltros, paraConsulta, type OsFiltravel } from "../src/lib/painel-filtros.ts";
import { situacaoDoPainel } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const hoje = "2026-12-24"; // quinta, véspera de feriado
const fer = new Set(["2026-12-25"]);
const datas = { hoje, proximo: "2026-12-26" };
let id = 0;
const os = (situacao: string, x: Partial<OsFiltravel> = {}): OsFiltravel => {
  const s = situacaoDoPainel(situacao);
  return { bling_id: 1, numero: "1001", situacao, chave: s.chave, grupo: s.grupo, data: "2026-12-14", cliente: "Cliente Exemplo", pessoa: "fisica", maquina: "MARTELETE", marca: "Bosch",
    dias: 5, faixa: "ok", falta: 100, chance: null, vendedor: 1, acao: "Ligar", textoBusca: "", dataPrevista: null, taxaReceber: null, ...x };
};
/** Registra pela regra real, num dia, e devolve a OS com o contato. */
const falar = (o: OsFiltravel, resultado: string, x: { dia?: string; motivo?: string; em?: string } = {}): OsFiltravel => {
  const fila = assuntoDe(o), c = conferirContato({ fila, resultado, dia: x.dia, motivo: x.motivo }, x.em ?? hoje, fer);
  if (!c.ok) throw new Error(`${resultado}: ${c.erro}`);
  const l: Contato = { id: ++id, bling_id: o.bling_id, numero: o.numero, fila, resultado, dia: c.dia, motivo: c.motivo, obs: null, volta: c.volta, por: "u", quem: "Teste", quando: x.em ?? hoje, hora: "10:00" };
  return { ...o, contato: contatosPorOs([l], hoje).get(o.bling_id) };
};
const volta = (fila: string, resultado: string, dia?: string) => { const c = conferirContato({ fila, resultado, dia, motivo: "Preço" }, hoje, fer); return c.ok ? c.volta : c.erro; };

ok(Object.keys(OPCOES).join() === Object.keys(FILAS).join() && Object.values(OPCOES).flat().every((r) => r in RESPOSTAS), "cada fila tem suas respostas");
ok(volta("ap", "nao_respondeu") === "2026-12-26", "não respondeu: próximo dia de loja (sábado, pulando o feriado)");
ok(volta("ap", "caro") === "2026-12-28" && volta("ap", "autorizacao") === "2026-12-29", "dias úteis pulam feriado e fim de semana");
ok(diaUtil("2026-12-18", 4, fer) === "2026-12-24", "4 dias úteis depois de sexta");
ok(diasSugeridos("aceitou", "2026-12-18", fer).join() === "2026-12-24,2026-12-26,2026-12-28", "retirada a partir do prazo, só dias de loja");
ok(diasSugeridos("vem_buscar", hoje, fer)[0] === hoje && diasSugeridos("vem_buscar", "2026-12-27", fer)[0] === "2026-12-28", "vem buscar pode ser hoje, se a loja abre");
ok(volta("pr", "vem_buscar", hoje) === "2026-12-26" && volta("pr", "vem_buscar", "2026-12-30") === "2026-12-30", "vem buscar: volta no dia; hoje, volta no próximo");
ok(volta("ap", "retorno", hoje) === "Escolha um dia depois de hoje." && volta("ap", "retorno", "2026-12-25")!.includes("não abre") && volta("ap", "retorno", "2027-02-30") === "Escolha o dia." && volta("ap", "retorno", "2028-01-03")!.includes("longe"), "dias que não servem são recusados");
ok(!conferirContato({ fila: "ap", resultado: "vem_buscar" }, hoje, fer).ok && !conferirContato({ fila: "toString", resultado: "x" }, hoje, fer).ok && !conferirContato({ fila: "ap", resultado: "nao_vai", motivo: "zzz" }, hoje, fer).ok, "resposta de outra fila ou motivo inventado: recusa");

const ap = os("Aguardando aprovação");
let o = falar(ap, "nao_respondeu");
ok(filaDe(ap, datas) === "ap" && filaDe(o, datas) === "" && emEspera(o, hoje), "registrou: sai do Fazer hoje e espera");
ok(filaDe(o, { hoje: "2026-12-26", proximo: "2026-12-28" }) === "ap", "no dia marcado volta para a fila");
ok(acaoDoContato(o, hoje)!.titulo === "Volta à fila sáb 26/12" && acaoDoContato(o, "2026-12-26")!.titulo === "Tentar de novo", "próxima ação antes e depois da volta");
ok(filaDe({ ...o, ...os("serviço concluído"), contato: o.contato }, datas) === "pr", "mudou de situação no Bling: o contato antigo não segura");
o = falar(ap, "aceitou", { dia: "2026-12-30" });
ok(acaoDoContato(o, hoje)!.titulo === "Passar para Aprovada no Bling" && diaAnotado(o) === "2026-12-30", "aceitou: falta mudar no Bling");
ok(acaoDoContato({ ...o, ...os("Aprovada"), contato: o.contato }, hoje) === null, "já aprovada no Bling: some o lembrete");
const nova = os("Aguardando peça", { dataPrevista: "2026-12-23" });
o = falar(nova, "nova_data", { dia: "2026-12-30" });
ok(filaDe(nova, datas) === "ri" && filaDe(o, datas) === "" && acaoDoContato(o, hoje)!.titulo === "Lançar a nova data no Bling", "nova data combinada");
const d2 = { hoje: "2026-12-26", proximo: "2026-12-28" };
ok(filaDe(o, d2) === "ri" && filaDe({ ...o, dataPrevista: "2026-12-30" }, d2) === "" && diaAnotado({ ...o, dataPrevista: "2026-12-30" }) === null, "sem lançar no Bling volta; lançada, não volta");
o = falar(os("serviço concluído", { data: "2026-01-05" }), "vem_buscar", { dia: "2026-12-26" });
ok(filaDe(o, d2) === "pr", "OS antiga com dia combinado volta para a fila");
const re = os("Não aprovada");
ok(filaDe(falar(re, "nao_quer"), d2) === "" && filaDe(falar(re, "nova_proposta"), d2) === "re", "não quer mesmo sai da recuperação");
const outra = falar(ap, "nao_vai", { motivo: "Comprou outra" });
ok(filaDe({ ...outra, ...re, contato: outra.contato }, d2) === "", "comprou outra: não entra em Recuperar orçamento");

const f = lerFiltros({ fila: "de|ap" }, { meu: "", sits: "" }, []);
const passa = filtro(f, { ...datas, estadiaDesde: 8 });
ok(passa(falar(ap, "caro")) && passa(ap) && !passa(re) && paraConsulta(f, { meu: "", sits: "" }) === "fila=de%7Cap", "filtro Voltam outro dia junto com uma fila");
ok(chips(f, { hoje, meu: "", nomeVendedor: String })[0].texto === "Voltam outro dia", "chip do filtro");
const base = { bling_id: 1, numero: "1001", dia: null, motivo: null, obs: null, volta: "2026-12-26", por: "u", quem: "T", quando: hoje, hora: "10:00" };
const v = contatosPorOs([{ ...base, id: 5, fila: "ap", resultado: "nao_respondeu" }, { ...base, id: 4, fila: "ap", resultado: "nao_respondeu" }, { ...base, id: 3, fila: "ap", resultado: "caro" }, { ...base, id: 2, fila: "ap", resultado: "nao_respondeu" }], hoje).get(1)!;
ok(v.vezes === 2 && v.texto === "Não respondeu (2ª vez)", "conta só as tentativas seguidas");
ok(textoDoContato({ resultado: "nao_vai", dia: null, motivo: "Preço" }, hoje) === "Não vai consertar: preço", "texto do motivo");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
