// Botão "Máquinas anteriores" (gestor, 24/12/2026). Dados fictícios.
// Uso: npm run teste:maquinas-ja-trouxe
import { maquinasDasOs, osDaMaquina, unidadesTrazidas, type EntradaDaMaquina, type OsDoCliente } from "../src/lib/maquinas-ja-trouxe.ts";
import { avaliarGarantia } from "../src/lib/historico-cliente.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}
const HOJE = "2026-12-24";
let n = 0;
const maq = (marca: string, modelo: string, serie = "", tensao = "127V") => {
  n++;
  return { id: `m${n}`, marca, modelo, tensao, numero_serie: serie || null, sem_serie: !serie, criado_em: `2026-11-${String(n).padStart(2, "0")}T12:00:00Z` };
};
type M = ReturnType<typeof maq>;
const os = (o: Partial<OsDoCliente>): OsDoCliente => ({ bling_id: 1, numero: "90001", data: "2026-11-20", equipamento: "MAQUINA", data_conclusao: "2026-12-01", situacao_nome: "Finalizada", numero_serie: null, ...o });
const ent = (m: string, situacao: string, criado_em: string, bling: number | null = null): EntradaDaMaquina => ({ maquina_id: m, situacao, criado_em, bling_os_id: bling });

// Relação: uma linha por máquina, a trazida por último primeiro
const D1 = maq("Bosch", "GBH 2-24 D"), S = maq("Makita", "HR2470", "xxx89889"), D2 = maq("Bosch", "GBH 2-24 D"), H = maq("Makita", "HR2470");
const l = unidadesTrazidas([D1, S, D2, H], [], [], HOJE);
igual("mesmo modelo sem série: linhas separadas, da mais recente para a mais antiga", l.map((u) => u.ids), [[H.id], [D2.id], [S.id], [D1.id]]);
igual("sem OS no sistema: data do cadastro", l[3].entradas, [{ data: "2026-11-01", blingId: "" }]);
igual("OS recente sobe a máquina", unidadesTrazidas([D1, S, D2, H], [ent(D1.id, "aberta", "2026-12-10T12:00:00Z")], [], HOJE)[0].ids, [D1.id]);

// Quando é a mesma máquina
const A = maq("Makita", "HR2470", "AAAA1"), A2 = maq("Makita", "HR 2470", "aaaa-1"), B = maq("Makita", "HR 2470", "BBBB2"), C = maq("Makita", "HR2470"), E = maq("Makita", "HR2470");
const contar = (ms: M[]) => unidadesTrazidas(ms, [], [], HOJE).map((u) => [u.ids.length, u.entradas.length]);
igual("mesma série: uma linha com as 2 datas", contar([A, A2]), [[2, 2]]);
igual("séries diferentes: duas máquinas", contar([A, B]), [[1, 1], [1, 1]]);
igual("série que não identifica (0000) não junta", contar([maq("Makita", "GA4530", "0000"), maq("Makita", "GA4530", "0000")]), [[1, 1], [1, 1]]);
igual("mesmo cadastro com 2 OS: as duas datas (dia de Manaus), sem as descartadas",
  unidadesTrazidas([C], [ent(C.id, "aberta", "2026-12-20T02:00:00Z", 5), ent(C.id, "aberta", "2026-12-10T12:00:00Z"), ent(C.id, "descartado", "2026-12-23T12:00:00Z")], [], HOJE)[0].entradas,
  [{ data: "2026-12-19", blingId: "5" }, { data: "2026-12-10", blingId: "" }]);

// Garantia do serviço: só com prova de ser a mesma máquina
const g = (ms: M[], o: Partial<OsDoCliente>, e: EntradaDaMaquina[] = []) => unidadesTrazidas(ms, e, [os(o)], HOJE).filter((u) => u.garantia).map((u) => [u.ids[0], u.garantia!.ate]);
const ligada = [ent(C.id, "aberta", "2026-11-20T12:00:00Z", 1)];
igual("sem ligação e sem série: não afirma garantia", g([C], {}), []);
igual("mesma série confirma", g([A, B], { numero_serie: "bbbb-2" }), [[B.id, "2027-03-01"]]);
igual("OS ligada ao cadastro confirma só nele", g([C, E], {}, ligada), [[C.id, "2027-03-01"]]);
igual("último dia ainda vale", g([C], { data_conclusao: "2026-09-25" }, ligada).length, 1);
igual("no dia 91 não vale mais", g([C], { data_conclusao: "2026-09-24" }, ligada), []);
for (const s of ["Finalizada sem conserto", "Não aprovada"]) igual(`${s} não tem garantia`, g([C], { situacao_nome: s }, ligada), []);

// Máquinas que só existem nas OS do Bling (clientes de antes do sistema novo)
const catalogo = [
  { servicoId: 1, nomeServico: "", preco: 80, marca: "Bosch", tipo: "Martelete", modelo: "GBH 2-24 D" },
  { servicoId: 2, nomeServico: "", preco: 40, marca: "Bosch", tipo: "Furadeira", modelo: "GSB 13 RE 127V" }, { servicoId: 3, nomeServico: "", preco: 45, marca: "Bosch", tipo: "Furadeira", modelo: "GSB 13 RE 220V" },
  { servicoId: 4, nomeServico: "", preco: 70, marca: "Makita", tipo: "Martelete", modelo: "HR2470" }, { servicoId: 5, nomeServico: "", preco: 75, marca: "Makita", tipo: "Martelo", modelo: "HR 2470" },
];
const lida = (equipamento: string, numero_serie: string | null = null) => {
  const m = maquinasDasOs([os({ equipamento, numero_serie })], [], catalogo)[0];
  return [m.marca, m.modelo, m.tensao, m.numero_serie, m.servico_bling_id];
};
igual("lê marca, modelo e tensão da OS e acha o serviço", lida("MARTELETE GBH 2-24 D 127V BOSCH\n1 PUNHO"), ["Bosch", "GBH 2-24 D", "127V", null, 1]);
igual("serviço da tensão certa", lida("FURADEIRA GSB 13 RE 220V BOSCH", "ABC123"), ["Bosch", "GSB 13 RE 220V", "220V", "ABC123", 3]);
igual("serviço em dúvida: não escolhe", lida("MARTELETE HR2470 MAKITA"), ["Makita", "HR2470", "", null, null]);
igual("bateria e outra marca", [lida("PARAFUSADEIRA GSR 1000 SMART BATERIA BOSCH"), lida("FURADEIRA DE IMPACTO DWD502-B2 220V DEWALT")], [["Bosch", "GSR 1000 SMART", "bateria", null, null], ["DeWalt", "DWD502-B2", "220V", null, null]]);
igual("sem modelo na OS: fica o nome dela", [lida("furadeira - 110v")[1], maquinasDasOs([os({ equipamento: "furadeira - 110v" })], [], [])[0].descricao], ["", "furadeira - 110v"]);
igual("remessa, nota ou nome repetido no campo não é série", [lida("GWS 850 127V", "REMESSA 4567")[3], lida("GWS 850 127V", "SN12345   REMESSA 4567")[3], lida("GWS 850 127V", "GWS 850")[3]], [null, "SN12345", null]);
igual("ficam de fora: a OS já ligada ao sistema, a de teste e a sem equipamento",
  maquinasDasOs([os({ bling_id: 5 }), os({ bling_id: 6, situacao_nome: "teste" }), os({ bling_id: 7, equipamento: " " }), os({ bling_id: 8 })], [ent(C.id, "aberta", "2026-12-20T12:00:00Z", 5)], []).map((m) => m.id), ["bling:8"]);
const hist = [os({ bling_id: 11, data: "2026-12-10", equipamento: "MARTELETE HR2470 127V MAKITA" }), os({ bling_id: 12, data: "2025-03-04", data_conclusao: "2025-03-10", equipamento: "MARTELETE HR2470 127V MAKITA" }), os({ bling_id: 13, data: "2025-05-05", data_conclusao: null, equipamento: "MARTELETE HR2470 MAKITA", numero_serie: "aaaa-1" })];
const so = unidadesTrazidas([...maquinasDasOs(hist, [], [])], [], hist, HOJE);
igual("cliente só do Bling: uma linha por OS, o mesmo modelo não se junta", so.map((u) => [u.maquina.id, u.entradas[0].data, u.garantia?.numero ?? ""]), [["bling:11", "2026-12-10", "90001"], ["bling:13", "2025-05-05", ""], ["bling:12", "2025-03-04", ""]]);
const junta = unidadesTrazidas<{ id: string; marca: string; modelo: string; numero_serie: string | null; sem_serie: boolean; criado_em?: string | null }>([A, ...maquinasDasOs(hist, [], [])], [], hist, HOJE).find((u) => u.ids.includes(A.id))!;
igual("mesma série no sistema e no Bling: uma linha, vale o cadastro do sistema", [junta.maquina.id, junta.ids.length, junta.entradas.map((e) => e.blingId)], [A.id, 2, ["", "13"]]);

// Destaque no histórico da esquerda
const v = (osBling: string[], serie: string) => ({ id: "x", nome: "x", osBling, serie });
igual("destaca a OS ligada (número ou texto)", [osDaMaquina({ bling_id: 5, numero_serie: null, equipamento: "HR2470" }, v(["5"], "")), osDaMaquina({ bling_id: 6, numero_serie: null, equipamento: "HR2470" }, v(["5"], ""))], [true, false]);
igual("destaca a mesma série; sem série não casa com sem série", [osDaMaquina({ bling_id: 9, numero_serie: "aaaa-1", equipamento: "HR2470" }, v([], "AAAA1")), osDaMaquina({ bling_id: 9, numero_serie: null, equipamento: "HR2470" }, v([], ""))], [true, false]);

// Retorno no histórico: verde só com a mesma série
const h = (serieOs: string | null, serie: string) => avaliarGarantia({ ...os({ numero_serie: serieOs }), equipamento: "HR2470", bling_id: 1, problema: null, total: null }, { tipo: "loja", serie }, HOJE).estado;
igual("histórico: mesma série dentro; sem série pede para conferir", [h("AAAA-1", "aaaa1"), h(null, "AAAA1"), h(null, "")], ["dentro", "sem-dado", "sem-dado"]);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
