// Andamento na busca do PCP: feito, programado e previsto. Uso: npm run teste:programacao
import { andamento, type Feito } from "../src/lib/andamento.ts";
import { minutoManaus, montarQuadro, REGRAS_INICIAIS, type Calendario, type Entrada, type Os, type Peca, type Pessoa } from "../src/lib/oficina.ts";
let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const T = (s: string) => minutoManaus(`${s}:00-04:00`), agora = T("2027-01-13T10:20"), cal: Calendario = { feriados: new Set(), ausencias: new Map() };
const equipe: Pessoa[] = [{ id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false }, { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false }];
const peca = (sit: Peca["sit"], m: Partial<Peca> = {}): Peca => ({ chave: "X1", codigo: "X1", nome: "Rolamento", qtd: 1, tem: sit === "ok" ? 1 : 0, sit, origem: null, usado: null, lote: null, chega: null, ...m });
let id = 0;
const os = (st: Os["st"], m: Partial<Os> = {}): Os => ({ id: ++id, n: String(95000 + id), maq: "Esmerilhadeira", cli: "Cliente", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-10", saida: "2027-01-20", minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null, pecas: [peca("ok")], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m });
const ver = (o: Os, f: Feito[] = [], m: Partial<Entrada> = {}) => andamento(o, montarQuadro({ os: [o], emCurso: [], equipe, cal, regras: REGRAS_INICIAIS, agora, ...m }), f);
const e = (l: ReturnType<typeof ver>, t: string) => l.find((x) => x.t === t);
{
  const l = ver(os("orcar")); ok(l.length === 1 && e(l, "o")?.estagio === "programado" && e(l, "o")?.quem !== "", "a orçar: só o orçamento, com hora e técnico", l);
  const o = os("oficina"), m = ver(o, [{ id: o.id, t: "o", q: "janderson", fim: "2027-01-12T14:00:00Z" }, { id: o.id, t: "l", q: "gabriel", fim: "2027-01-12T18:30:00Z" }]);
  ok(e(m, "o")?.estagio === "feito" && e(m, "o")?.quem === "Janderson" && /10h/.test(e(m, "o")!.texto), "orçamento feito, com quem e quando", m);
  ok(e(m, "l")?.estagio === "feito" && e(m, "l")?.quem === "Gabriel" && e(m, "m")?.estagio === "programado", "lavada pelo Gabriel; montagem programada", m);
  const parou = ver(o, [], { emCurso: [{ id: o.id, t: "m", pessoa: "adayan", inicio: agora - 20 }] as never }); ok(e(parou, "m")?.estagio === "agora", "em andamento = agora", parou);
  const semData = ver(os("separar", { limpa: true, pecas: [peca("falta")] })); ok(e(semData, "m")?.estagio === "" && /rolamento/.test(e(semData, "m")!.texto), "peça sem data: não inventa horário", semData);
  const vindo = ver(os("separar", { limpa: true, pecas: [peca("comprada", { previsto: T("2027-01-14T15:00") } as Partial<Peca>)] })); ok(e(vindo, "m")?.estagio === "previsto" && /se a peça chegar/.test(e(vindo, "m")!.texto), "peça a caminho: previsto e condicionado", vindo);
  const g = os("separar"), c = ver({ ...g, st: "congelada", gelo: { st: "separar", ate: null, motivo: "x", por: "", em: "2027-01-13T12:00:00Z" } }); ok(c.every((x) => x.estagio === "" && x.texto === "congelada"), "congelada: nada programado", c);
  ok(ver(os("remontar")).map((x) => x.t).join() === "r", "remontar: só a remontagem"); ok(ver(os("impedida")).length === 0, "impedida sem trabalho feito: nenhuma etapa");
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo."); process.exit(falhas ? 1 : 0);
