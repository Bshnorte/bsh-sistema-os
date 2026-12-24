// "Máquinas que já trouxe" (gestor, 24/12/2026). Dados fictícios.
// Uso: npm run teste:maquinas-ja-trouxe
import { agruparTrazidas, linhaTem, linhasVisiveis, textoTemModelo, type EntradaDaMaquina, type OsConcluida } from "../src/lib/maquinas-ja-trouxe.ts";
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
const os = (o: Partial<OsConcluida>): OsConcluida => ({ bling_id: 1, numero: "90001", data_conclusao: "2026-12-01", situacao_nome: "Finalizada", equipamento: "", numero_serie: null, ...o });

// As 16 máquinas do print do gestor
const print = [
  maq("Bosch", "GBH 2-24 D"), maq("Makita", "HR2470", "xxx89889"), maq("Bosch", "GSB 13 RE 127V", "xxkkkdfakjdaf"), maq("Bosch", "GWS 850"),
  maq("Bosch", "GWS 12-125 S"), maq("Makita", "HR2470"), maq("Bosch", "GSS 140"), maq("Bosch", "GWS 12-125 S"), maq("Bosch", "GWS 11-125"),
  maq("Bosch", "GWS 1"), maq("Bosch", "GWS 9-125 S"), maq("Bosch", "GKS 130"), maq("Bosch", "GBH 2-24 D"), maq("Bosch", "GSB 13 RE 127V"),
  maq("Bosch", "GSR 120 LI", "", "bateria"), maq("Bosch", "GSR 120 LI", "", "bateria"),
];
const l = agruparTrazidas(print, [], [], HOJE);
const linhaDe = (id: string) => l.find((x) => linhaTem(x, id))!;
igual("print: nenhuma máquina some", l.flatMap((x) => x.unidades.flatMap((u) => u.ids)).length, 16);
igual("nada se soma só pelo modelo", l.every((x) => x.unidades.every((u) => u.vezes === 1)), true);
igual("mesmo modelo sem série: uma linha com 2 entradas e as datas", linhaDe("m1").unidades.map((u) => u.entradas[0].data), ["2026-11-13", "2026-11-01"]);
igual("com série e sem série não se misturam", [linhaDe("m2") === linhaDe("m6"), linhaDe("m2").unidades.length], [false, 1]);
igual("recolhida mostra 3", linhasVisiveis(l, false, "nova").length, 3);
igual("recolhida mantém a escolhida à vista", linhaTem(linhasVisiveis(l, false, "m4").at(-1)!, "m4"), true);
igual("aberta mostra todas", linhasVisiveis(l, true, "nova").length, l.length);

// Quando é a mesma máquina
const A = maq("Makita", "HR2470", "AAAA1"), A2 = maq("Makita", "HR 2470", "aaaa-1"), B = maq("Makita", "HR 2470", "BBBB2"), C = maq("Makita", "HR2470"), D = maq("Makita", "HR2470", "", "220V"), E = maq("Makita", "HR2470");
const unidades = (ms: Parameters<typeof agruparTrazidas>[0], e: EntradaDaMaquina[] = []) => agruparTrazidas(ms, e, [], HOJE).flatMap((x) => x.unidades.map((u) => [u.ids.length, u.vezes]));
igual("mesma série: uma máquina, trouxe 2x", unidades([A, A2]), [[2, 2]]);
igual("séries diferentes: duas máquinas", unidades([A, B]), [[1, 1], [1, 1]]);
igual("127 V e 220 V não dividem a linha", agruparTrazidas([C, D], [], [], HOJE).length, 2);
igual("série que não identifica (0000) não junta", unidades([maq("Makita", "GA4530", "0000"), maq("Makita", "GA4530", "0000")]), [[1, 1], [1, 1]]);
const ent = (m: string, situacao: string, criado_em: string, bling: number | null = null, numero = ""): EntradaDaMaquina => ({ maquina_id: m, situacao, criado_em, bling_os_id: bling, bling_numero: numero, codigo: "ATD-1" });
const r = agruparTrazidas([C], [ent(C.id, "aberta", "2026-12-20T02:00:00Z", 5, "95050"), ent(C.id, "aberta", "2026-12-10T12:00:00Z"), ent(C.id, "descartado", "2026-12-23T12:00:00Z")], [], HOJE)[0].unidades[0];
igual("mesmo cadastro com 2 OS: trouxe 2x, com OS e dia de Manaus, sem as descartadas", [r.vezes, r.entradas], [2, [{ data: "2026-12-19", os: "95050" }, { data: "2026-12-10", os: "ATD-1" }]]);

// Garantia do serviço: só com prova de ser a mesma máquina
const todas = (ms: Parameters<typeof agruparTrazidas>[0], o: Partial<OsConcluida>, e: EntradaDaMaquina[] = []) => agruparTrazidas(ms, e, [os(o)], HOJE).flatMap((x) => x.unidades);
const g = (...a: Parameters<typeof todas>) => todas(...a).filter((u) => u.garantia).map((u) => [u.ids[0], u.garantia!.ate]);
const parecidas = (...a: Parameters<typeof todas>) => todas(...a).filter((u) => u.parecida).map((u) => u.ids[0]).sort();
igual("modelo igual NÃO dá garantia, só pede para conferir", [g([C], { equipamento: "HR 2470 127V" }), parecidas([C], { equipamento: "HR 2470 127V" })], [[], [C.id]]);
igual("mesma série confirma", g([A, B], { equipamento: "HR2470", numero_serie: "bbbb-2" }), [[B.id, "2027-03-01"]]);
igual("OS ligada ao cadastro confirma", g([C, E], { bling_id: 77, equipamento: "HR2470" }, [ent(C.id, "aberta", "2026-11-20T12:00:00Z", 77)]), [[C.id, "2027-03-01"]]);
igual("e não respinga na outra do mesmo modelo", parecidas([C, E], { bling_id: 77, equipamento: "HR2470" }, [ent(C.id, "aberta", "2026-11-20T12:00:00Z", 77)]), []);
const ligada = [ent(C.id, "aberta", "2026-11-20T12:00:00Z", 1)];
igual("último dia ainda vale", g([C], { data_conclusao: "2026-09-25" }, ligada).length, 1);
igual("no dia 91 não vale mais", g([C], { data_conclusao: "2026-09-24" }, ligada), []);
for (const s of ["Finalizada sem conserto", "Não aprovada"]) igual(`${s} não tem garantia`, g([C], { situacao_nome: s }, ligada), []);
igual("série de outra unidade: nem parecida", parecidas([A], { equipamento: "HR2470", numero_serie: "ZZZZ9" }), []);
igual("tensão diferente: nem parecida", parecidas([D], { equipamento: "HR2470 127V" }), []);
const topo = agruparTrazidas([C, E, B], ligada, [os({ equipamento: "HR2470" })], HOJE);
igual("a confirmada sobe ao topo, na linha dela", [topo[0].unidades.map((u) => u.ids[0]), topo.length], [[C.id], 3]);

// Retorno no histórico: verde só com a mesma série
const h = (serieOs: string | null, serie: string) => avaliarGarantia({ ...os({ equipamento: "HR2470", numero_serie: serieOs }), bling_id: 1, data: null, problema: null, total: null }, { tipo: "loja", serie }, HOJE).estado;
igual("histórico: mesma série dentro; sem série pede para conferir", [h("AAAA-1", "aaaa1"), h(null, "AAAA1"), h(null, "")], ["dentro", "sem-dado", "sem-dado"]);

// O código inteiro do modelo
for (const [t, m, e] of [
  ["ESMERILHADEIRA GWS 12-125 S 127V", "GWS 1", false], ["GWS 12-125 S 127V", "GWS 12-125 S", true], ["GBH 2-24 DFR", "GBH 2-24 D", false],
  ["GBH2-24D 220V", "GBH 2-24 D", true], ["MARTELETE GBH 2-24 D BOSCH", "GBH 2-24 D", true], ["GSB 13 RE 127 V", "GSB 13 RE 127V", true], ["GSB 13 RE - 220v", "GSB 13 RE", true],
] as const) igual(`"${t}" ${e ? "é" : "não é"} ${m}`, textoTemModelo(t, m), e);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
