import type { Cenario } from "@/lib/cenarios-revisao";

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number | null) => (v == null ? "indeterminada" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

/** Atual x alternativas (BSH Flow v1.0, seção 4). Só simulação: o orçamento no Bling não muda. */
export function TabelaCenarios({ cenarios }: { cenarios: Cenario[] }) {
  if (cenarios.length < 2) return null;
  const linhas: [string, (c: Cenario) => string][] = [
    ["Receita", (c) => reais(c.receita)],
    ["Custo das peças", (c) => reais(c.custoPecas)],
    ["Lucro da OS (antes de impostos)", (c) => reais(c.saldo)],
    ["Margem das peças", (c) => pct(c.margemPecas)],
    ["Aprovação histórica da faixa", (c) => c.aprovacao],
    ["Peças que vêm de fora", (c) => String(c.pecasFora)],
  ];
  return (
    <div data-teste="cenarios">
      <h3>Atual x alternativas</h3>
      <div className="tabela-rolagem">
        <table className="tabela-painel">
          <thead><tr><th />{cenarios.map((c) => <th key={c.id} className="num">{c.titulo}</th>)}</tr></thead>
          <tbody>{linhas.map(([rot, f]) => <tr key={rot}><td>{rot}</td>{cenarios.map((c) => <td key={c.id} className="num nowrap">{f(c)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {cenarios.filter((c) => c.id !== "atual").map((c) => (
        <p key={c.id} className="pequeno"><strong>{c.titulo}:</strong> {c.descricao} <em>{c.condicao}</em>
          {c.id === "alternativa" && <> Peças que ficam: {c.pecas.length ? c.pecas.map((x) => x.nome || x.codigo).join(", ") : "nenhuma"}.</>}
          {c.naoAchados.length > 0 && <span className="mensagem aviso"> Códigos citados pela IA que não estão na OS (ignorados): {c.naoAchados.join(", ")}.</span>}
        </p>
      ))}
      <p className="suave pequeno">Simulação: o orçamento no Bling não muda. O saldo não deduz impostos, comissão e demais custos. Aprovação histórica não é garantia individual.</p>
    </div>
  );
}

/** Frase de oportunidade do topo (só quando há alternativa condicionada). */
export function textoOportunidade(cenarios: Cenario[]): string | null {
  const atual = cenarios.find((c) => c.id === "atual");
  const alt = cenarios.find((c) => c.id === "alternativa");
  if (!atual || !alt) return null;
  const eco = atual.receita > 0 ? Math.round(((atual.receita - alt.receita) / atual.receita) * 1000) / 10 : null;
  const quanto = eco != null && eco > 0 ? ` (economia de ${eco.toLocaleString("pt-BR")}% para o cliente)` : "";
  return `${alt.descricao.replace(/\.$/, "")}, por aproximadamente ${reais(alt.receita)}${quanto}. ${alt.condicao}`;
}
