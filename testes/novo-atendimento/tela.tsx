// Tela de teste: o botão "Novo atendimento" + a entrada nova, trocando o cliente como o servidor faria.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import EntradaNova from "@/app/(sistema)/atendimentos/EntradaNova";
import CondicaoFisica from "@/app/(sistema)/atendimentos/CondicaoFisica";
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
/** #condicao-lida: a condição física como aparece na OS já aberta (nova e antiga). */
function Lidas() {
  return (
    <div style={{ maxWidth: 470 }}>
      <div id="nova"><CondicaoFisica editavel={false} obs="risco leve" inicial={["Carcaça: 0", "Cabo e plugue: N/A", "Componentes metálicos externos: Não avaliado", "Parafusos e fixações: 7", "Limpeza e contaminação: 8", "Conservação estética geral: 9", "Defeito: Carcaça trincada ou quebrada"]} /></div>
      <div id="antiga"><CondicaoFisica editavel={false} obs="" inicial={["Carcaça: Riscada", "Cabo: Bom", "Partes metálicas: Oxidadas", "Estado geral: Regular"]} /></div>
    </div>
  );
}
createRoot(document.getElementById("r")!).render(location.hash === "#condicao-lida" ? <Lidas /> : <Tela />);
