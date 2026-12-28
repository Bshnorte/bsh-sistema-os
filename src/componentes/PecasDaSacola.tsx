import type { SacolaDaOs } from "@/lib/pecas-da-os";

/** O que está na sacola e o que falta, sem valores. Painel do comercial e PCP usam a mesma lista. */
export function PecasDaSacola({ dados: { sacola, dentro, faltam } }: { dados: SacolaDaOs }) {
  const lista = (l: typeof dentro, teste: string) => (
    <table className="tabela-orcamento" data-teste={teste}>
      <thead><tr><th>Peça</th><th className="num">Qtd</th><th>{l === dentro ? "De onde veio" : "Situação"}</th></tr></thead>
      <tbody>
        {l.map((p) => (
          <tr key={p.chave}><td><span className="suave pequeno">{p.codigo || "sem código"}</span><br />{p.nome}</td><td className="num">{p.qtd}</td><td>{p.detalhe}</td></tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      {sacola == null && dentro.length > 0 && <p className="suave pequeno">As peças já foram para a oficina e o número da sacola ficou livre.</p>}
      <h3>{sacola != null ? "Na sacola" : "Separadas para esta OS"}</h3>
      {dentro.length ? lista(dentro, "sacola-dentro") : <p className="suave">Nenhuma peça na sacola agora.</p>}
      {faltam.length > 0 && <><h3>Faltam</h3>{lista(faltam, "sacola-faltam")}</>}
    </>
  );
}
