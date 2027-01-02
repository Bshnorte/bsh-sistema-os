// A ordem dos orçamentos, o técnico que ajuda e as datas em risco. Uso: npm run teste:programacao
import { naLojaHoje, prioridadeDoOrcamento, type HistoricoOrc } from "../src/lib/prioridade-orcamento.ts";
import { minutoManaus, montarQuadro, programar, REGRAS_INICIAIS, type Calendario, type Entrada, type Os, type Peca, type Pessoa, type PrioridadeOrc } from "../src/lib/oficina.ts";
import { linhaOs } from "../src/lib/programacao.ts";
import { emRisco } from "../src/lib/risco.ts";
let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const T = (s: string) => minutoManaus(`${s}:00-04:00`), agora = T("2027-01-13T10:20"), cal: Calendario = { feriados: new Set(), ausencias: new Map() };
const equipe: Pessoa[] = [{ id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false }, { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false }];
const peca: Peca = { chave: "X1", codigo: "X1", nome: "Rolamento", qtd: 1, tem: 1, sit: "ok", origem: null, usado: null, lote: null, chega: null };
let id = 0;
const os = (st: Os["st"], m: Partial<Os> = {}): Os => ({ id: ++id, n: String(95000 + id), maq: "Esmerilhadeira", cli: "Cliente", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-13", saida: null, minuto: null, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null, pecas: [peca], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m });
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe, cal, regras: REGRAS_INICIAIS, agora, ...m });
const zero: HistoricoOrc = { aprovadas: 0, recusadas: 0, antecipadas: 0 }, pri = (o: Os, h = zero, loja = false) => prioridadeDoOrcamento(o, h, loja, agora, cal);

ok(naLojaHoje("2027-01-13T12:00:00Z", agora) && !naLojaHoje("2027-01-12T12:00:00Z", agora) && !naLojaHoje(null, agora), "na loja vale só no dia marcado");
ok(pri(os("orcar"), zero, true).nivel === 0 && pri(os("orcar")).nivel === 3, "cliente na loja = prioridade zero");
ok(pri(os("orcar", { saida: "2027-01-14" })).nivel === 2 && pri(os("orcar", { saida: "2027-01-20" })).nivel === 3, "resposta prometida para amanhã passa na frente dos pontos");
ok(pri(os("orcar", { entrada: "2027-01-11" })).nivel === 2 && /2 dias/.test(pri(os("orcar", { entrada: "2027-01-11" })).porque.join()), "parada há 2 dias úteis não espera mais");
const bom = pri(os("orcar"), { aprovadas: 5, recusadas: 1, antecipadas: 2 }), ruim = pri(os("orcar"), { aprovadas: 1, recusadas: 4, antecipadas: 0 });
ok(bom.pontos > pri(os("orcar")).pontos && ruim.pontos < pri(os("orcar")).pontos, "histórico sobe e desce", [bom, ruim]); ok(!/R\$|\d{3}/.test([...bom.porque, ...ruim.porque].join()), "o porquê não mostra valor");

const orc = (p: PrioridadeOrc, m: Partial<Os> = {}) => os("orcar", { orc: p, ...m }), n3 = (pontos: number): PrioridadeOrc => ({ nivel: 3, pontos, porque: [] }), loja: PrioridadeOrc = { nivel: 0, pontos: 0, porque: ["cliente esperando na loja"] };
{
  const a = orc(n3(0)), b = orc(n3(30)), c = orc({ nivel: 2, pontos: 0, porque: [] }), d = orc(loja), e = orc(n3(0), { prioridade: true });
  const pl = programar(ent([a, b, c, d, e], { equipe: equipe.slice(0, 1) })), l = [a, b, c, d, e].sort((x, y) => pl.os.get(x.id)!.o!.s - pl.os.get(y.id)!.o!.s).map((o) => o.id);
  ok(l.join() === [d, e, c, b, a].map((o) => o.id).join(), "ordem: na loja, passada na frente, prometida, pontos", l);
}
{
  // Janderson ocupado: o cliente na loja vai com o Adayan, antes da montagem folgada dele.
  const a = orc(n3(0)), l = orc(loja), m = os("oficina", { saida: "2027-01-22" }), pl = programar(ent([a, l, m], { emCurso: [{ id: a.id, t: "o", pessoa: "janderson", inicio: agora - 5 }] }));
  ok(pl.os.get(l.id)!.o!.q === "adayan" && pl.os.get(l.id)!.o!.s === agora && pl.os.get(m.id)!.m!.s > agora, "o livre atende o cliente na loja", pl.os.get(l.id));
  // Os dois no meio de um serviço: ninguém é interrompido.
  const p2 = programar(ent([a, l, m], { emCurso: [{ id: a.id, t: "o", pessoa: "janderson", inicio: agora - 5 }, { id: m.id, t: "m", pessoa: "adayan", inicio: agora - 5 }] }));
  ok(p2.os.get(m.id)!.m!.fazendo && p2.os.get(a.id)!.o!.fazendo && p2.os.get(l.id)!.o!.s > agora, "não interrompe quem já começou", p2.os.get(l.id));
  // A montagem do Adayan é para amanhã, no limite: a entrega combinada não atrasa pelo orçamento.
  const fim = T("2027-01-13T17:00"), justo = [1, 2, 3, 4].map(() => os("oficina", { saida: "2027-01-14" })), antes = programar(ent([a, ...justo], { emCurso: [{ id: a.id, t: "o", pessoa: "janderson", inicio: agora - 5 }] })), depois = programar(ent([a, l, ...justo], { emCurso: [{ id: a.id, t: "o", pessoa: "janderson", inicio: agora - 5 }] }));
  const tarde = (p: ReturnType<typeof programar>) => justo.reduce((s, o) => s + Math.max(0, p.os.get(o.id)!.m!.e - fim), 0);
  ok(depois.os.get(l.id)!.o!.q === "janderson" || tarde(depois) <= tarde(antes), "a ajuda não atrasa entrega", [tarde(antes), tarde(depois)]);
}
{
  const l = Array.from({ length: 9 }, () => orc(n3(0))), pl = programar(ent(l)), q = (p: string) => l.filter((o) => pl.os.get(o.id)!.o!.q === p).length;
  ok(q("adayan") > 0 && q("janderson") >= q("adayan"), "muito orçamento e Adayan livre: ele ajuda", [q("janderson"), q("adayan")]);
  const x = linhaOs(orc(loja), montarQuadro(ent([orc(loja)])), null); ok(/na loja/.test(x.porque), "a linha conta o porquê", x.porque);
}
{
  const r = os("separar", { saida: "2027-01-14", limpa: false, pecas: [] }), cheio = Array.from({ length: 30 }, () => os("oficina", { saida: "2027-01-14" })), folga = os("oficina", { saida: "2027-01-29" }), q = montarQuadro(ent([r, ...cheio, folga])), l = emRisco(q);
  ok(l.length > 0 && !l.some((o) => o.id === folga.id), "em risco: só quem o cliente chega antes", l.length); ok(emRisco(q, new Set(l.map((o) => o.id))).length === 0, "quem já foi avisado sai");
  ok(!emRisco(montarQuadro(ent([os("oficina", { saida: "2027-01-12" })]))).length, "a que já passou do dia fica nas Críticas");
}
{
  const grande = [...Array.from({ length: 40 }, () => orc(n3(0))), ...Array.from({ length: 60 }, (_, i) => os("oficina", { saida: `2027-01-${14 + (i % 15)}` }))], t = performance.now(); montarQuadro(ent(grande)); const ms = Math.round(performance.now() - t);
  ok(ms < 400, `40 orçamentos e 60 montagens em ${ms} ms`);
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo."); process.exit(falhas ? 1 : 0);
