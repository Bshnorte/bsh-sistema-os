"use client";

import { useState } from "react";
import type { SacolaConferida } from "@/lib/inventario";
import { dataHora, mandar, mandarSeguro, novaOperacao, SEM_REDE } from "./ajuda";
import type { Avisar } from "./Inventario";

const PORQUE: Partial<Record<SacolaConferida["sit"], string>> = { nova: "nova ou com outra OS", mudou: "peças diferentes", oficina: "peça já entregue na oficina", contando: "contagem já começada" };

/** O gestor já conferiu as sacolas: as que continuam iguais entram como contadas; as outras ficam para contar. */
export function Sacolas({ sessao, avisar, atualizar }: { sessao: number; avisar: Avisar; atualizar: () => Promise<void> }) {
  const [r, setR] = useState<{ lista: SacolaConferida[]; dia?: string } | null>(null), [ocupado, setOcupado] = useState(false);
  async function pedir(gravar: boolean) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const x = gravar ? await mandarSeguro({ acao: "sacolas", sessao, gravar }) : await mandar({ acao: "sacolas", op: novaOperacao(), sessao, gravar });
      if (x.erro) avisar(x.erro, true);
      else if (gravar) { setR(null); avisar("Sacolas conferidas registradas."); await atualizar(); }
      else setR({ lista: x.sacolas ?? [], dia: x.dia });
    } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  }
  const iguais = r?.lista.filter((x) => x.sit === "igual") ?? [], contar = r?.lista.filter((x) => PORQUE[x.sit]) ?? [];
  return (
    <section className="of-cx" data-teste="inv-sacolas"><h2>Sacolas já conferidas</h2>
      <p>Compara as sacolas de agora com a lista do dia em que foram conferidas. As que continuam iguais entram como contadas. Faça logo depois de abrir a contagem.</p>
      {r && <>
        <p data-teste="sac-iguais"><b>{iguais.length}</b> iguais à lista de {dataHora(r.dia)}{iguais.length > 0 && `: ${iguais.map((x) => x.l).join(", ")}`}.</p>
        {contar.length > 0 && <p data-teste="sac-contar"><b>{contar.length}</b> para contar: {contar.map((x) => `${x.l} (${PORQUE[x.sit]})`).join(", ")}.</p>}
      </>}
      <div className="of-acoes">{iguais.length > 0
        ? <button type="button" className="of-b ok" disabled={ocupado} onClick={() => void pedir(true)} data-teste="sac-gravar">Considerar {iguais.length} conferidas</button>
        : <button type="button" className="of-b" disabled={ocupado} onClick={() => void pedir(false)} data-teste="sac-ver">Comparar as sacolas</button>}</div>
    </section>
  );
}
