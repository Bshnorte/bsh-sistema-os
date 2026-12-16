import type { RespostaEstimativa } from "@/lib/estimativa-servidor";
import { emAlerta, MINIMO_APROVADAS, reaisCurto, VALOR_ALERTA } from "@/lib/estimativa-modelo";

const mesAno = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(2, 4)}` : "?");

/** Linha compacta da estimativa de gasto do modelo; toque abre o detalhe. Serve na entrada e na OS aberta. */
export default function LinhaEstimativa({ r }: { r: RespostaEstimativa | null }) {
  if (!r || r.tipo === "sem-tabela") return null;
  if (r.tipo === "nada" || r.tipo === "pouco") {
    return (
      <p className="estimativa-linha vazia" data-teste="estimativa-vazia">
        Estimativa: ainda sem histórico suficiente{r.tipo === "pouco" ? ` (${r.modelo}: ${r.aprovadas} OS aprovadas, precisa de ${MINIMO_APROVADAS})` : ""}.
      </p>
    );
  }
  const e = r.estimativa;
  const alerta = emAlerta(e);
  const acima = e.faixas.find((f) => f.rotulo.startsWith("acima"));
  return (
    <details className={`estimativa-linha${alerta ? " alerta" : ""}`} data-teste="estimativa">
      <summary>
        <span className="est-rotulo">Gasto típico</span> <strong>{e.modelo}</strong> · {reaisCurto(e.p25)}–{(e.p75 ?? 0).toLocaleString("pt-BR")} · <strong>{e.aprovacao}%</strong> aprovam
      </summary>
      <div className="est-detalhe">
        <p>
          Típico de quem aprova: <strong>{reaisCurto(e.mediana)}</strong>. Metade fica entre {reaisCurto(e.p25)} e {reaisCurto(e.p75)}.
          {e.medianaRecusada != null && <> Quem recusa costuma receber orçamento de {reaisCurto(e.medianaRecusada)}.</>}
        </p>
        {e.faixas.length > 0 && (
          <p className="est-faixas">
            Aprovação por valor:{" "}
            {e.faixas.map((f) => (
              <span key={f.rotulo} className={f.rotulo.startsWith("acima") ? "est-acima" : ""}>{f.rotulo} <strong>{f.aprovacao}%</strong></span>
            ))}
          </p>
        )}
        {acima && acima.aprovacao < 50 && <p className="est-aviso">Acima de {reaisCurto(VALOR_ALERTA)} só {acima.aprovacao}% aprovam: vale preparar o cliente.</p>}
        {e.problemas.length > 0 && (
          <div className="est-chips">
            {e.problemas.map((p) => (
              <span key={p.nome} className="chip-est" title={`${p.vezes} OS`}>{p.nome} · {reaisCurto(p.mediana)} · {p.aprovacao}%</span>
            ))}
          </div>
        )}
        <p className="est-fonte">
          {e.aprovadas + e.recusadas} OS deste modelo ({mesAno(e.de)} a {mesAno(e.ate)}), atualizado em {new Date(r.calculadoEm).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}. Problema = peça de maior valor trocada.
        </p>
      </div>
    </details>
  );
}
