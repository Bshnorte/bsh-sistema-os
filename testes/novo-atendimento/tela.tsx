// Tela de teste: o botão "Novo atendimento" + a entrada nova, trocando o cliente como o servidor faria.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import EntradaNova from "@/app/(sistema)/atendimentos/EntradaNova";
import SairDoAtendimento from "@/app/(sistema)/atendimentos/SairDoAtendimento";
import HistoricoBling from "@/app/(sistema)/atendimentos/HistoricoBling";
import type { MaquinaDoCliente } from "@/app/(sistema)/atendimentos/EscolhaMaquina";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import type { OsHistorico } from "@/lib/historico-cliente";
import type { EntradaDaMaquina, OsDoCliente } from "@/lib/maquinas-ja-trouxe";
import { guardarClienteAtual } from "@/componentes/ClienteAtual";

type Trazidas = { maquinas: MaquinaDoCliente[]; entradas?: EntradaDaMaquina[]; osDoBling?: OsDoCliente[]; historico?: OsHistorico[]; antigas?: OsHistorico[]; catalogo?: MaquinaDoCatalogo[] };
const SEM_MAQUINAS: Trazidas = { maquinas: [] };

function Tela() {
  const [trazidas, setTrazidas] = useState<Trazidas>(SEM_MAQUINAS);
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(null);
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__navegar = (h: string) => { if (h === "/") { setCliente(null); setTrazidas(SEM_MAQUINAS); } };
    w.__escolher = (id: string, nome: string, t?: Trazidas) => { guardarClienteAtual({ id, nome }); setTrazidas(t ?? SEM_MAQUINAS); setCliente({ id, nome }); };
  }, []);
  return (
    <div className={`tela-atendimento com-perfil${cliente ? " com-historico" : ""}`}>
      {cliente && <aside className="cartao historico-cliente"><h2>Atendimentos anteriores no Bling</h2>
        {trazidas.historico && <HistoricoBling key={cliente.id} lista={trazidas.historico} antigas={trazidas.antigas} maquinaFixa={null} />}</aside>}
      <div className="coluna-principal">
      <SairDoAtendimento teste="novo-atendimento">+ Novo atendimento</SairDoAtendimento>
      <p data-teste="cliente">{cliente?.nome ?? "(cliente novo)"}</p>
      <EntradaNova cliente={cliente} inicialCliente={{}} maquinas={trazidas.maquinas} entradas={trazidas.entradas} osDoBling={trazidas.osDoBling} catalogo={trazidas.catalogo ?? []} servicos={[]} osAnteriores={[]}
        clienteNoBling={false} avisosBling={[]} contatos={[]} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("r")!).render(<Tela />);
