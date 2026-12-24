// Botão "Máquinas anteriores" (gestor, 24/12/2026). Dados fictícios.
// Uso: npm run teste:maquinas-ja-trouxe
import { osDaMaquina, unidadesTrazidas, type EntradaDaMaquina, type OsConcluida } from "../src/lib/maquinas-ja-trouxe.ts";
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
const os = (o: Partial<OsConcluida>): OsConcluida => ({ bling_id: 1, numero: "90001", data_conclusao: "2026-12-01", situacao_nome: "Finalizada", numero_serie: null, ...o });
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
const g = (ms: M[], o: Partial<OsConcluida>, e: EntradaDaMaquina[] = []) => unidadesTrazidas(ms, e, [os(o)], HOJE).filter((u) => u.garantia).map((u) => [u.ids[0], u.garantia!.ate]);
const ligada = [ent(C.id, "aberta", "2026-11-20T12:00:00Z", 1)];
igual("sem ligação e sem série: não afirma garantia", g([C], {}), []);
igual("mesma série confirma", g([A, B], { numero_serie: "bbbb-2" }), [[B.id, "2027-03-01"]]);
igual("OS ligada ao cadastro confirma só nele", g([C, E], {}, ligada), [[C.id, "2027-03-01"]]);
igual("último dia ainda vale", g([C], { data_conclusao: "2026-09-25" }, ligada).length, 1);
igual("no dia 91 não vale mais", g([C], { data_conclusao: "2026-09-24" }, ligada), []);
for (const s of ["Finalizada sem conserto", "Não aprovada"]) igual(`${s} não tem garantia`, g([C], { situacao_nome: s }, ligada), []);

// Destaque no histórico da esquerda
const v = (osBling: string[], serie: string) => ({ id: "x", nome: "x", osBling, serie });
igual("destaca a OS ligada (número ou texto)", [osDaMaquina({ bling_id: 5, numero_serie: null }, v(["5"], "")), osDaMaquina({ bling_id: 6, numero_serie: null }, v(["5"], ""))], [true, false]);
igual("destaca a mesma série; sem série não casa com sem série", [osDaMaquina({ bling_id: 9, numero_serie: "aaaa-1" }, v([], "AAAA1")), osDaMaquina({ bling_id: 9, numero_serie: null }, v([], ""))], [true, false]);

// Retorno no histórico: verde só com a mesma série
const h = (serieOs: string | null, serie: string) => avaliarGarantia({ ...os({ numero_serie: serieOs }), equipamento: "HR2470", bling_id: 1, data: null, problema: null, total: null }, { tipo: "loja", serie }, HOJE).estado;
igual("histórico: mesma série dentro; sem série pede para conferir", [h("AAAA-1", "aaaa1"), h(null, "AAAA1"), h(null, "")], ["dentro", "sem-dado", "sem-dado"]);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
