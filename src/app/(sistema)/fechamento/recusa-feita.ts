import { mensagemRecusa, passosDaRecusa } from "@/lib/fechamento";
import type { Estadia } from "@/lib/painel";
import type { RecusaFeita } from "./dados";

// Da recusa já gravada saem de novo os passos do Bling e a mensagem: quem reabre a OS amanhã vê os mesmos.
export function passosDaRecusaFeita(r: RecusaFeita): { passos: string[]; linhas: string } {
  const p = passosDaRecusa(r, r.quem, r.quando);
  return { passos: [`Mudar a situação para ${p.situacao}`, ...(p.data ? [`Colocar a Data prevista: ${p.data}`] : []), "Colar nas Observações internas:"], linhas: p.linhas.join("\n") };
}
export const mensagemDaRecusaFeita = (r: RecusaFeita, o: { numero: string; maquina: string }, hoje: string, estadia: Estadia, semEstadia: boolean): string =>
  mensagemRecusa(r, { numero: o.numero, maquina: o.maquina, hoje, estadia, semEstadia });
