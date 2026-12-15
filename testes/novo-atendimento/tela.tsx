// Tela de teste: o botão "Novo atendimento" + a entrada nova, trocando o cliente como o servidor faria.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import EntradaNova from "@/app/(sistema)/atendimentos/EntradaNova";
import SairDoAtendimento from "@/app/(sistema)/atendimentos/SairDoAtendimento";
import { guardarClienteAtual } from "@/componentes/ClienteAtual";

function Tela() {
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(null);
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__navegar = (h: string) => { if (h === "/") setCliente(null); };
    w.__escolher = (id: string, nome: string) => { guardarClienteAtual({ id, nome }); setCliente({ id, nome }); };
  }, []);
  return (
    <div>
      <SairDoAtendimento teste="novo-atendimento">+ Novo atendimento</SairDoAtendimento>
      <p data-teste="cliente">{cliente?.nome ?? "(cliente novo)"}</p>
      <EntradaNova cliente={cliente} inicialCliente={{}} maquinas={[]} catalogo={[]} servicos={[]} osAnteriores={[]}
        clienteNoBling={false} avisosBling={[]} contatos={[]} />
    </div>
  );
}
createRoot(document.getElementById("r")!).render(<Tela />);
