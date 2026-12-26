// Saída de peça lançada pelo sistema (gestor, 26/12/2026). Uso: npm run teste:oficina
import { baixaRecusada, lancaEstoque, naoBate, pecasParaBaixar, pecaTexto, separarPorSaldo } from "../src/lib/estoque-os.ts";
import { lerRegras, REGRAS_INICIAIS } from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };

const so = lerRegras({ bling_estoque: true, bling_so_os: [95100] });
ok(!lancaEstoque(REGRAS_INICIAIS, "95100") && !lancaEstoque(lerRegras({ bling_estoque: "true" }), "95100"), "começa desligado e só liga com true de verdade");
ok(lancaEstoque(so, "95100") && !lancaEstoque(so, "95101") && lancaEstoque(lerRegras({ bling_estoque: true }), "1"), "no teste, só a OS escolhida");

const REAL = "Ordem nº 95100: a situação foi alterada de Aprovada para consertar equipamento, mas nem todas as ações automáticas foram executadas. Você não tem permissao para";
ok(baixaRecusada(REAL) && !baixaRecusada("") && !baixaRecusada("Saldo insuficiente para o produto 153504-2."), "só lança quando o Bling recusou por permissão; sem aviso o Bling já baixou");

const { pecas, semCadastro } = pecasParaBaixar([
  { produto: { id: 1, codigo: "A" }, quantidade: 1 }, { produto: { id: 1, codigo: "A" }, quantidade: "0.5" }, { produto: { id: 2, codigo: "B" }, quantidade: 3 },
  { produto: { id: 0 }, descricao: "Peça avulsa", quantidade: 1 }, { produto: { id: 3, codigo: "C" }, quantidade: 0 },
]);
ok(pecas.length === 2 && pecas[0].qtd === 1.5 && pecas[1].qtd === 3 && semCadastro.join() === "Peça avulsa", "junta a peça repetida, separa a sem cadastro e pula quantidade zero", { pecas, semCadastro });
const s = separarPorSaldo(pecas, new Map([[1, 1.5], [2, 2]]), new Set());
ok(s.lancar.map((p) => p.produto).join() === "1" && s.semSaldo.map((p) => p.produto).join() === "2", "saldo exato baixa, saldo menor não");
ok(separarPorSaldo(pecas, new Map([[2, 9]]), new Set([1])).lancar.map((p) => p.produto).join() === "2" && !separarPorSaldo(pecas, new Map(), new Set([1, 2])).semSaldo.length, "a que já saiu não sai de novo");
ok(["Aprovada", "Impedida", "Montar equipamento", "Sucata", "Em aberto", "Orçada", "Não aprovada", "Aguardando componentes", "aguardando peça"].every(naoBate), "OS voltou para antes do conserto: não bate");
ok(!["Consertar equipamento", "Em andamento", "Serviço concluído", "Finalizada", "Garantia"].some(naoBate), "em conserto ou pronta: a peça está na máquina");
ok(pecaTexto({ codigo: "643563-9", nome: "GUIA", qtd: 1 }) === "1 de 643563-9", "texto da peça");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
