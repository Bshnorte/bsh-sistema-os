// "Máquinas que já trouxe" (gestor, 24/12/2026). Dados fictícios.
// Uso: npm run teste:maquinas-ja-trouxe
import { agruparTrazidas, linhasVisiveis, textoTemModelo, type EntradaDaMaquina, type OsConcluida } from "../src/lib/maquinas-ja-trouxe.ts";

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
igual("print: 16 máquinas viram 11 linhas", l.length, 11);
igual("print: as repetidas dizem 2x", l.filter((x) => x.vezes === 2).map((x) => x.maquina.modelo).sort(), ["GBH 2-24 D", "GSB 13 RE 127V", "GSR 120 LI", "GWS 12-125 S", "HR2470"]);
igual("a linha usa a máquina com série", l.find((x) => x.maquina.modelo === "HR2470")?.maquina.numero_serie, "xxx89889");
igual("mais recentes primeiro", l.slice(0, 3).map((x) => x.maquina.modelo), ["GSR 120 LI", "GSB 13 RE 127V", "GBH 2-24 D"]);
igual("recolhida mostra 3", linhasVisiveis(l, false, "nova").length, 3);
igual("recolhida mantém a escolhida à vista", linhasVisiveis(l, false, "m4").map((x) => x.maquina.modelo).at(-1), "GWS 850");
igual("aberta mostra todas", linhasVisiveis(l, true, "nova").length, 11);

// Série e tensão
const A = maq("Makita", "HR2470", "AAAA1"), B = maq("Makita", "HR 2470", "BBBB2"), C = maq("Makita", "HR2470"), D = maq("Makita", "HR2470", "", "220V");
igual("séries diferentes separam; sem série não entra em nenhuma das duas", agruparTrazidas([A, B, C], [], [], HOJE).length, 3);
igual("127 V e 220 V não se juntam", agruparTrazidas([C, D], [], [], HOJE).length, 2);

// Quantas vezes trouxe
const ent = (m: string, situacao: string, criado_em: string, bling: number | null = null): EntradaDaMaquina => ({ maquina_id: m, situacao, criado_em, bling_os_id: bling });
const r = agruparTrazidas([A, C], [ent(A.id, "aberta", "2026-12-20T12:00:00Z"), ent(A.id, "aberta", "2026-12-10T12:00:00Z"), ent(A.id, "descartado", "2026-12-23T12:00:00Z")], [], HOJE)[0];
igual("conta as OS da máquina, sem as descartadas", [r.vezes, r.ultima.slice(0, 10)], [3, "2026-12-20"]);

// Garantia do serviço
const g = (ms: Parameters<typeof agruparTrazidas>[0], o: Partial<OsConcluida>, e: EntradaDaMaquina[] = []) =>
  agruparTrazidas(ms, e, [os(o)], HOJE).filter((x) => x.garantia).map((x) => [x.maquina.id, x.garantia!.ate, x.garantia!.conferir]);
igual("90 dias da conclusão", g([C], { equipamento: "MARTELETE HR 2470 MAKITA 127V" }), [[C.id, "2027-03-01", false]]);
igual("último dia ainda vale", g([C], { equipamento: "HR2470", data_conclusao: "2026-09-25" }).length, 1);
igual("no dia 91 não vale mais", g([C], { equipamento: "HR2470", data_conclusao: "2026-09-24" }), []);
igual("finalizada sem conserto não tem garantia", g([C], { equipamento: "HR2470", situacao_nome: "Finalizada sem conserto" }), []);
igual("não aprovada não tem garantia", g([C], { equipamento: "HR2470", situacao_nome: "Não aprovada" }), []);
igual("tensão diferente não é a mesma", g([D], { equipamento: "HR2470 127V" }), []);
igual("série decide entre duas iguais", g([A, B], { equipamento: "HR2470", numero_serie: "bbbb-2" }), [[B.id, "2027-03-01", false]]);
igual("série de outra unidade não vale", g([A], { equipamento: "HR2470", numero_serie: "ZZZZ9" }), []);
igual("sem série e duas iguais: pede para conferir", g([A, B], { equipamento: "HR2470" }).map((x) => x[2]), [true, true]);
igual("OS aberta neste sistema liga direto na máquina", g([A, B], { bling_id: 77, equipamento: "HR2470" }, [ent(A.id, "aberta", "2026-11-20T12:00:00Z", 77)]), [[A.id, "2027-03-01", false]]);
const comG = agruparTrazidas(print, [], [os({ equipamento: "ESMERILHADEIRA GWS 850 BOSCH" })], HOJE);
igual("a que está na garantia sobe ao topo", comG[0].maquina.modelo, "GWS 850");

// O código inteiro do modelo
for (const [t, m, e] of [
  ["ESMERILHADEIRA GWS 12-125 S 127V", "GWS 1", false], ["GWS 12-125 S 127V", "GWS 12-125 S", true], ["GBH 2-24 DFR", "GBH 2-24 D", false],
  ["GBH2-24D 220V", "GBH 2-24 D", true], ["MARTELETE GBH 2-24 D BOSCH", "GBH 2-24 D", true], ["GSB 13 RE 127 V", "GSB 13 RE 127V", true], ["GSB 13 RE - 220v", "GSB 13 RE", true],
] as const) igual(`"${t}" ${e ? "é" : "não é"} ${m}`, textoTemModelo(t, m), e);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
