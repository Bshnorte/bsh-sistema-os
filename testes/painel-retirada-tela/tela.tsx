import { createRoot } from "react-dom/client";
import PainelNovo from "../../src/app/(sistema)/painel/PainelNovo";

const x = await (await fetch("/dados")).json();
createRoot(document.getElementById("raiz")!).render(
  <PainelNovo hoje={x.hoje} gestor meu="" sitsGuardadas="" lista={x.lista} encerradas={[]} maxEncerradas={500} vendedores={[{ codigo: 1, nome: "Vendedor Um", usuario_id: "u1" }]}
    mes={{ metrica: { mediaDia: 1, mediaMesAnterior: 1, mediaAno: 1 } as never, aprovacao: 0.8, ticket: 300, hoje: 0 }} resultado={null} estadiaDesde={8} cartoes={["atrasadas", "em_aberto"]} visoes={[]} eu="u1" contatos={[]} retiradas={location.hash === "#sem-sql" ? null : x.retiradas} />,
);
