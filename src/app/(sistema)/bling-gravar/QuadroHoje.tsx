import Link from "next/link";
import { avisarAgora } from "./acoes";
import BotaoEnviar from "./BotaoEnviar";
import { Bolinha } from "./Luzes";
import type { EnvioOs } from "@/lib/entrada-envio";

export type GravadaSemAviso = { id: string; blingNumero: string | null; cliente: string };

/** Quadro de hoje: 4 bolinhas por OS (vermelhas no topo). Mostrado no Atendimento e em Gravar no Bling. */
export default function QuadroHoje({ hoje, semAviso, tela, linkLuzes, destaque }: {
  hoje: EnvioOs[]; semAviso: GravadaSemAviso[]; tela: "atendimento" | "bling-gravar"; linkLuzes: (envioId: string) => string; destaque?: string | null;
}) {
  if (hoje.length === 0 && semAviso.length === 0) return null;
  return (
    <div className="cartao" data-teste="quadro-hoje">
      <h2>Quadro de hoje</h2>
      <p className="pequeno suave">Bolinhas: Bling · Etiqueta · Mensagem · Entrega. Vermelho sobe para o topo.</p>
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
          {semAviso.map((o) => (
            <tr key={o.id} data-teste="linha-sem-aviso">
              <td><strong>{o.blingNumero}</strong></td><td>{o.cliente}</td><td colSpan={2}><span className="etiqueta nao">etiqueta e mensagem não saíram pelo sistema</span></td>
              <td><form action={avisarAgora}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="tela" value={tela} />
                <BotaoEnviar texto="Imprimir e avisar agora" enviando="Imprimindo e avisando…" teste="avisar-agora-quadro" secundario /></form></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
