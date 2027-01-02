// "Entregar à oficina" com a baixa nativa do Bling (gestor, 01/01/2027): as regras, sem banco. Uso: npm run teste:oficina
import { baixaNativa, impedimentos, julgar, ritmo, textoEstado, type NaSacola } from "../src/lib/baixa-nativa.ts";
import { lerRegras, REGRAS_INICIAIS } from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };

ok(!baixaNativa(REGRAS_INICIAIS, "1") && !baixaNativa(lerRegras({ bling_baixa_nativa: true }), "1"), "começa desligada, e true não liga nada");
const teste = lerRegras({ bling_baixa_nativa: "teste", bling_so_os: [95100] });
ok(baixaNativa(teste, "95100") && !baixaNativa(teste, "95101") && !baixaNativa(lerRegras({ bling_baixa_nativa: "teste" }), "1"), "em teste só valem as OS escritas; lista vazia = nenhuma");

const p = (x: Partial<NaSacola>): NaSacola => ({ codigo: "A", nome: "ESCOVA", qtd: 2, tem: 2, usado: null, origem: "Estoque", ...x });
const A = { produto: 1, codigo: "A", nome: "ESCOVA", qtd: 2 }, tem = new Map([[1, 2]]);
ok(!impedimentos([p({})], [], [A], tem).length, "tudo na sacola e saldo exato: pode");
ok(/saldo no Bling é 1/.test(impedimentos([p({})], [], [A], new Map([[1, 1]])).join()), "falta saldo: diz a peça e os números");
ok(/só 1 de 2/.test(impedimentos([p({ tem: 1 })], [], [A], tem).join()), "entrega parcial não entra");
ok(/Hunter/.test(impedimentos([p({ origem: "Hunter OS 90001" })], [], [A], tem).join()), "peça do Hunter não entra");
ok(/sem entrada/.test(impedimentos([p({ origem: "Compra X", semEntrada: true })], [], [A], tem).join()), "comprada sem entrada não entra");
ok(!impedimentos([p({ origem: "Compra X" })], [], [A], tem).length, "comprada com entrada entra");
ok(/está a B/.test(impedimentos([p({ usado: "B" })], [], [A], tem).join()), "peça trocada por equivalente: o Bling baixaria a errada");
ok(/sem o cadastro/.test(impedimentos([p({})], ["Peça avulsa"], [A], tem).join()), "linha sem produto cadastrado não entra");

const i = (antes: number | null, depois: number | null, qtd = 1) => ({ produto: 1, codigo: "A", nome: "", qtd, antes, depois });
ok(julgar("baixa", [i(5, 4), i(0.3, 0.1, 0.2)], true).estado === "confirmada", "marcador e saldos: confirmada");
ok(julgar("baixa", [i(5, 5)], false, "saldo insuficiente").motivo === "saldo insuficiente", "nada mudou: recusada, com o que o Bling disse");
ok(julgar("baixa", [i(5, 4)], false).estado === "divergente", "saldo caiu sem o marcador: divergente");
ok(julgar("baixa", [i(5, 5)], true).estado === "divergente", "marcador sem o saldo cair: divergente");
ok(julgar("baixa", [i(5, 3)], true).estado === "divergente", "venda no meio: divergente, uma pessoa confere");
ok(julgar("baixa", [i(5, 4)], null).estado === "divergente" && julgar("baixa", [i(5, 5)], null).estado === "divergente", "sem ver o marcador nunca confirma nem recusa");
ok(julgar("baixa", [i(5, 4), i(3, 3)], true).estado === "divergente", "só uma das peças caiu: divergente");
ok(julgar("estorno", [i(4, 5)], false).estado === "confirmada" && julgar("estorno", [i(4, 4)], true).estado === "recusada", "estorno é o contrário");
ok(ritmo(1, 600) === 10 && ritmo(0, 600) === 60 && ritmo(3, 1200) === 60, "pergunta a cada 10 s com a loja aberta");
ok(textoEstado("estorno", "recusada") === "O Bling não fez a devolução", "texto da tela");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
