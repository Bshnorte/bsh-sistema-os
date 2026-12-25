"use client";

import "../pcp/oficina.css";
import "../oficina/setor.css";
import { useEffect, useState, useTransition } from "react";
import { abrirData, colocarData, type ParaColocar, type RData, type Taxa } from "./acoes";

const TAXAS: [Taxa, string][] = [["pix", "Paga por Pix"], ["dinheiro", "Paga em dinheiro"], ["liberar", "Liberar sem pagamento, vai pagar na retirada"]];

/** O cliente confirmou e pagou (ou o vendedor liberou): põe a data em que ele busca a máquina remontada. */
export function ColocarData({ id, pronto }: { id: number; pronto: (texto: string) => void }) {
  const [d, setD] = useState<ParaColocar | null>(null), [erro, setErro] = useState(""), [copiar, setCopiar] = useState<RData["copiar"] | null>(null);
  const [confirmou, setConfirmou] = useState(false), [taxa, setTaxa] = useState<Taxa | null>(null), [dia, setDia] = useState("");
  const [enviando, iniciar] = useTransition();
  useEffect(() => {
    let vivo = true;
    abrirData(id).then((r) => {
      if (!vivo) return;
      if (!r.dados) return setErro(r.erro ?? "Não consegui abrir agora.");
      setD(r.dados);
      setDia((r.dados.dias.find((x) => x.iso === r.dados!.atual) ?? r.dados.dias.find((x) => !x.cheio))?.iso ?? "");
    }).catch(() => vivo && setErro("Não consegui abrir agora."));
    return () => { vivo = false; };
  }, [id]);
  if (!d) return <p className={erro ? "of-r" : "of-s"}>{erro || "Abrindo…"}</p>;
  if (copiar) return (
    <div className="of-comb" role="status" data-teste="copiar-data"><b>Falta escrever na OS {d.n}, no Bling</b>
      <p>Data prevista: <b>{copiar.data}</b></p>{copiar.linha && <p>Observações internas: <b>{copiar.linha}</b></p>}
      <p className="of-s">Assim que o Bling for lido de novo, em até 5 minutos, a máquina entra na agenda sozinha.</p></div>
  );
  const op = d.dias.find((x) => x.iso === dia), falta = !confirmou ? "Falta o cliente confirmar." : !d.taxaOk && !taxa ? "Falta marcar a taxa." : !op ? "Escolha o dia. Sem data a máquina não é liberada." : op.cheio ? `A remontagem de ${op.remonta.toLowerCase()} está cheia. Escolha outro dia.` : "";
  return (
    <form className="of-v-fo" data-teste="colocar-data" onSubmit={(e) => {
      e.preventDefault(); setErro("");
      iniciar(async () => {
        const r: RData = await colocarData(id, { confirmou, taxa: d.taxaOk ? null : taxa, dia }).catch(() => ({ erro: "Sem resposta do sistema. Confira a internet e tente de novo." }));
        if (r.erro) setErro(r.erro); else if (r.copiar) setCopiar(r.copiar); else pronto(r.ok ?? "Data colocada.");
      });
    }}>
      <label><input type="checkbox" checked={confirmou} onChange={(e) => setConfirmou(e.target.checked)} data-teste="confirmou" />O cliente confirmou que vem buscar</label>
      {d.taxaOk ? <p className="of-o">✓ Taxa de análise já registrada no Bling</p> : (
        <fieldset><legend>Taxa de análise</legend>
          {TAXAS.map(([k, n]) => <label key={k}><input type="radio" name={`taxa-${id}`} checked={taxa === k} onChange={() => setTaxa(k)} data-teste={`taxa-${k}`} />{n}</label>)}
          <small>Só gestor e vendedor marcam. Fica gravado quem marcou. No Pix, confira antes se o dinheiro entrou.</small>
        </fieldset>
      )}
      <label className="sel">Dia em que o cliente busca<select value={dia} onChange={(e) => setDia(e.target.value)} data-teste="dia-busca"><option value="">Escolha o dia</option>{d.dias.map((x) => <option key={x.iso} value={x.iso}>{x.titulo}{x.cheio ? " (cheio)" : ""}</option>)}</select></label>
      <small data-teste="explica">{falta || `A oficina remonta até ${op!.remonta.toLowerCase()}. A ocupação da remontagem nesse dia vai de ${op!.antes}% para ${op!.depois}%.`}</small>
      {erro && <p className="of-r" role="alert">{erro}</p>}
      <button className="of-b p" disabled={Boolean(falta) || enviando} data-teste="confirmar-data">{enviando ? "Salvando…" : "Colocar na agenda"}</button>
    </form>
  );
}
