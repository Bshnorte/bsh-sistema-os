// Congelar OS no PCP. Uso: npm run teste:congelamento
import { geloVale, podeCongelar, recusaGelo, riscoDoGelo, textoAte } from "../src/lib/congelamento.ts";
import { responder } from "../src/lib/busca-pcp.ts";
import { completa, critica, fase, minutoManaus, montarQuadro, REGRAS_INICIAIS, sugerir, type Calendario, type Entrada, type Os, type Peca, type Pessoa } from "../src/lib/oficina.ts";
import { noPainel, temPicking, verOs } from "../src/lib/oficina-visao.ts";
import { linhaOs, slotsDe, vencidas } from "../src/lib/programacao.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const cal: Calendario = { feriados: new Set(["2027-01-01"]), ausencias: new Map() };
const equipe: Pessoa[] = [{ id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false }, { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false }];
const T = (s: string) => minutoManaus(`${s}:00-04:00`), agora = T("2027-01-13T10:20");
const peca = (sit: Peca["sit"] = ""): Peca => ({ chave: "X1", codigo: "X1", nome: "Rolamento", qtd: 1, tem: sit === "ok" ? 1 : 0, sit, origem: sit === "ok" ? "Estoque" : null, usado: null, lote: null, chega: null });
let id = 0;
const os = (st: Os["st"], saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Esmerilhadeira 9557HN", cli: "Cliente", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-10", saida, minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null,
  pecas: [peca(st === "oficina" ? "ok" : "")], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m,
});
const gelar = (o: Os, ate: string | null): Os => ({ ...o, gelo: { st: o.st, ate, motivo: "Cliente pediu para esperar", por: "Henrique", em: "2027-01-13T13:00:00Z" }, st: "congelada" });
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe, cal, regras: REGRAS_INICIAIS, agora, ...m });

// Dia e motivo
ok(!geloVale("2027-01-13", agora) && geloVale("2027-01-14", agora) && geloVale(null, agora), "no dia marcado já voltou; na véspera ainda não; manual não volta sozinha");
ok(geloVale("2027-01-14", T("2027-01-13T23:59")) && !geloVale("2027-01-14", T("2027-01-14T00:00")), "a virada é à meia-noite de Manaus");
ok(recusaGelo("2027-01-20", "  ", agora).includes("motivo") && recusaGelo("2027-01-13", "teste", agora).includes("depois de hoje") && recusaGelo("2027-02-30", "teste", agora).includes("calendário") && recusaGelo("2028-01-20", "teste", agora).includes("longe"), "recusa sem motivo, hoje, dia que não existe e longe demais");
ok(recusaGelo("2027-01-14", "teste", agora) === "" && recusaGelo(null, "teste", agora) === "", "amanhã e manual servem");
ok(podeCongelar("orcar") && podeCongelar("separar") && podeCongelar("remontar") && !podeCongelar("pronta") && !podeCongelar("impedida") && !podeCongelar("congelada"), "o que se congela");
ok(textoAte("2027-01-14", agora).startsWith("volta ") && textoAte(null, agora).includes("manual"), "previsão de liberação", textoAte("2027-01-14", agora));

// Fora da programação, das tarefas, da separação e da compra; a sacola continua dela
for (const st of ["orcar", "separar", "oficina", "remontar"] as const) {
  const o = os(st, "2027-01-20"), g = gelar(o, null), q0 = montarQuadro(ent([o])), q = montarQuadro(ent([g])), v = verOs(g, q), l = linhaOs(g, q, null);
  ok(slotsDe(q0).length > 0 && slotsDe(q).length === 0 && !q.pj.os.get(g.id), `${st}: congelada não ocupa ninguém`);
  ok(v.grupos.join() === "congeladas" && l.filtros.join() === "congeladas" && v.acao == null && l.acao == null && !v.temCompra && !temPicking(v) && noPainel(g), `${st}: só na lista Congeladas, sem ação`, [v.grupos, l.filtros, v.acao, l.acao]);
  ok(fase(g) === st && fase(o) === st, `${st}: guarda a fase para onde volta`);
}
{
  const g = gelar(os("separar", "2027-01-14", { sacola: 4, pecas: [peca("ok")] }), "2027-01-20"), q = montarQuadro(ent([g])), v = verOs(g, q);
  ok(v.sacola === 4 && completa(g) && !v.sacolaVazia, "a sacola e as peças continuam dela");
  ok(v.gelo?.motivo === "Cliente pediu para esperar" && v.gelo.por === "Henrique" && v.gelo.risco !== "", "a lista traz motivo, quem e o risco", v.gelo);
  ok(!sugerir(q, new Set()).length && !critica(g, q), "não vira sugestão nem crítica");
  const r = responder(`o que segura a ${g.n}`, q, { prontas: [], locais: new Map() } as never);
  ok(JSON.stringify(r).includes("ongelada"), "a busca diz que ela está congelada", r);
  ok(JSON.stringify(responder("quais estão congeladas", q, { prontas: [], locais: new Map() } as never)).includes(g.n), "pergunta: quais estão congeladas");
  const velha = gelar(os("separar", "2026-12-20"), null);
  ok(!vencidas(montarQuadro(ent([velha]))).length, "congelada não entra em propor nova data");
}
{
  // A vaga de quem congelou vai para a outra.
  const a = os("oficina", "2027-01-14"), b = os("oficina", "2027-01-15"), c = os("oficina", "2027-01-16"), antes = montarQuadro(ent([a, b, c])), depois = montarQuadro(ent([gelar(a, null), b, c]));
  ok(depois.pl.os.get(c.id)!.m!.s < antes.pl.os.get(c.id)!.m!.s, "congelou uma, a terceira adianta");
}

// Risco da data combinada
const x = { equipe, cal, regras: REGRAS_INICIAIS, agora };
ok(riscoDoGelo(os("oficina", "2027-01-14"), { st: "oficina", ate: "2027-01-14" }, x) !== "", "volta no dia da entrega: risco");
ok(riscoDoGelo(os("oficina", "2027-01-20"), { st: "oficina", ate: "2027-01-14" }, x) === "", "volta amanhã e sai quarta: sem risco");
ok(riscoDoGelo(os("oficina", "2027-01-15"), { st: "oficina", ate: null }, x) !== "" && riscoDoGelo(os("oficina", "2027-01-29"), { st: "oficina", ate: null }, x) === "", "manual: avisa só perto da data");
ok(riscoDoGelo(os("oficina", "2027-01-14", { dataFila: null }), { st: "oficina", ate: "2027-01-14" }, x) !== "", "data esperando o gestor decidir também conta");
ok(riscoDoGelo(os("separar", null), { st: "separar", ate: null }, x) === "", "sem data combinada: sem risco");
ok(riscoDoGelo(os("orcar", "2027-01-14", { minuto: 480 }), { st: "orcar", ate: "2027-01-14" }, x) !== "" && riscoDoGelo(os("orcar", "2027-01-15"), { st: "orcar", ate: "2027-01-14" }, x) === "", "orçamento: conta a hora em que o cliente vem");
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo."); process.exit(falhas ? 1 : 0);
