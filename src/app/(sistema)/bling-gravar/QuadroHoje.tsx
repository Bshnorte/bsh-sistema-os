import Link from "next/link";
import { Bolinha } from "./Luzes";
import type { EnvioOs } from "@/lib/entrada-envio";

export type GravadaPeloMake = { id: string; blingNumero: string | null; cliente: string };

/** Quadro de hoje: 4 bolinhas por OS (vermelhas no topo). Mostrado no Atendimento e em Gravar no Bling. */
export default function QuadroHoje({ hoje, peloMake, linkLuzes, destaque }: {
  hoje: EnvioOs[]; peloMake: GravadaPeloMake[]; linkLuzes: (envioId: string) => string; destaque?: string | null;
}) {
  if (hoje.length === 0 && peloMake.length === 0) return null;
  return (
    <div className="cartao" data-teste="quadro-hoje">
      <h2>Quadro de hoje</h2>
      <p className="pequeno suave">Bolinhas: Bling · Etiqueta · Mensagem · Entrega. Vermelho sobe para o topo. Até a virada, só as OS do TESTE BSH saem pelo sistema; as outras seguem pelo botão do Make.</p>
      <table className="pequeno">
        <tbody>
          {hoje.map((e) => (
            <tr key={e.id} data-teste="linha-hoje" className={e.id === destaque ? "selecionada" : undefined}>
              <td><strong>{e.numero}</strong></td><td>{e.cliente}</td>
              <td><span style={{ display: "inline-flex", gap: 4 }}>{[e.luz_bling, e.luz_etiqueta, e.luz_mensagem, e.luz_entrega].map((l, i) => <Bolinha key={i} luz={l} tamanho={12} />)}</span></td>
              <td>{e.avisado_a_mao_em ? <span className="suave">avisado à mão</span> : null}</td>
              <td><Link className="botao secundario" href={linkLuzes(e.id)} data-teste="ver-luzes">Ver luzes</Link></td>
            </tr>
          ))}
          {peloMake.map((o) => (
            <tr key={o.id}>
              <td><strong>{o.blingNumero}</strong></td><td>{o.cliente}</td><td colSpan={2}><span className="etiqueta">pelo botão do Make</span></td><td></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
