import { NOME_NIVEL, type Risco } from "@/lib/riscos-revisao";

// Radar de riscos (BSH Flow v1.0, gestor 20/12/2026): 4 cartões compactos com cor E texto.
// Tocar no cartão abre as evidências, a ação e o responsável.
export function RadarRiscos({ riscos }: { riscos: Risco[] }) {
  return (
    <div className="radar-riscos" data-teste="radar-riscos">
      {riscos.map((r) => (
        <details key={r.chave} className={`radar-risco nivel-${r.nivel}`} data-teste={`risco-${r.chave}`}>
          <summary>
            <span className="radar-titulo">{r.titulo}</span>
            <span className="radar-nivel">{NOME_NIVEL[r.nivel]}</span>
            <span className="radar-motivo">{r.principal}</span>
          </summary>
          <ul>{r.motivos.map((m, i) => <li key={i}>{m}</li>)}</ul>
          <p className="pequeno"><strong>Ação:</strong> {r.acao} <span className="suave">· {r.responsavel}</span></p>
        </details>
      ))}
    </div>
  );
}

export type Indicador = { rotulo: string; valor: string; alerta?: boolean };
export function Indicadores({ itens }: { itens: Indicador[] }) {
  return (
    <div className="indicadores-revisao" data-teste="indicadores">
      {itens.map((x) => (
        <div key={x.rotulo} className={x.alerta ? "alerta" : undefined}><small>{x.rotulo}</small><strong>{x.valor}</strong></div>
      ))}
    </div>
  );
}

/** Evidências de um risco no topo da aba correspondente (2º nível). */
export function EvidenciasRisco({ risco }: { risco: Risco | null }) {
  if (!risco) return null;
  return (
    <div className={`evidencias-risco nivel-${risco.nivel}`} data-teste={`evidencias-${risco.chave}`}>
      <p><strong>Risco {risco.titulo.toLowerCase()}: {NOME_NIVEL[risco.nivel]}</strong></p>
      <ul>{risco.motivos.map((m, i) => <li key={i}>{m}</li>)}</ul>
      <p className="pequeno"><strong>Ação:</strong> {risco.acao} <span className="suave">· {risco.responsavel}</span></p>
    </div>
  );
}
