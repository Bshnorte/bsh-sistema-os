import Link from "next/link";

/** As duas telas da Gerência. O número é o de compras esperando a decisão do gestor. */
export function AbasGerencia({ aqui, compras }: { aqui: "ciclo" | "compras"; compras: number }) {
  const estilo = { display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 } as const;
  const aba = (on: boolean) => ({ padding: "7px 14px", borderRadius: 99, border: `1px solid ${on ? "var(--marca)" : "#c3cfdb"}`, background: on ? "var(--marca-clara)" : "#fff", color: on ? "var(--marca-escura)" : "#33414f", textDecoration: "none", fontWeight: on ? 700 : 500, fontSize: 14.5 });
  return (
    <nav style={estilo} aria-label="Telas da Gerência">
      <Link href="/gerencia" style={aba(aqui === "ciclo")} aria-current={aqui === "ciclo" ? "page" : undefined}>Ciclo do dinheiro</Link>
      <Link href="/gerencia/compras" style={aba(aqui === "compras")} aria-current={aqui === "compras" ? "page" : undefined} data-teste="aba-compras">Compras para aprovar{compras > 0 && ` (${compras})`}</Link>
    </nav>
  );
}
