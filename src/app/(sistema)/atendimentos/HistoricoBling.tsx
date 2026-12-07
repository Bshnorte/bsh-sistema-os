"use client";

import { useEffect, useState } from "react";
import { classeSituacao, dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { dentroDaGarantia, mesmaMaquina, resumoFinanceiro, type OsHistorico } from "@/lib/historico-cliente";

type MaquinaAtual = { modelo: string; tensao: string };

/** Lê da tela o tipo de atendimento e a máquina da entrada (sem depender de outro componente). */
function lerDaTela(fixa: MaquinaAtual | null): { tipo: string; maquina: MaquinaAtual | null } {
  const tipo = (document.querySelector('input[name="tipo_atendimento"]:checked') as HTMLInputElement | null)?.value ?? "normal";
  if (fixa) return { tipo, maquina: fixa };
  const escolhida = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (escolhida && escolhida.value !== "nova") {
    return { tipo, maquina: { modelo: escolhida.dataset.modelo ?? "", tensao: escolhida.dataset.tensao ?? "" } };
  }
  const modelo = (document.querySelector('input[name="modelo"]') as HTMLInputElement | null)?.value ?? "";
  const tensao = (document.querySelector('input[name="tensao"]:checked') as HTMLInputElement | null)?.value ?? "";
  return { tipo, maquina: modelo.trim() ? { modelo, tensao } : null };
}

/**
 * Atendimentos anteriores no Bling: resumo do cliente, cores da garantia e,
 * com duplo clique, a OS inteira na tela (sem sair do atendimento).
 */
export default function HistoricoBling({ lista, maquinaFixa }: { lista: OsHistorico[]; maquinaFixa: MaquinaAtual | null }) {
  const [aberta, setAberta] = useState<OsHistorico | null>(null);
  const [tela, setTela] = useState<{ tipo: string; maquina: MaquinaAtual | null }>({ tipo: "normal", maquina: maquinaFixa });
  const resumo = resumoFinanceiro(lista);
  const hoje = hojeManaus();

  useEffect(() => {
    const atualizar = () => setTela(lerDaTela(maquinaFixa));
    atualizar();
    document.addEventListener("change", atualizar);
    document.addEventListener("input", atualizar);
    return () => {
      document.removeEventListener("change", atualizar);
      document.removeEventListener("input", atualizar);
    };
  }, [maquinaFixa]);

  useEffect(() => {
    if (!aberta) return;
    const fechar = (e: KeyboardEvent) => { if (e.key === "Escape") setAberta(null); };
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [aberta]);

  const garantia = tela.tipo === "retorno" || tela.tipo === "garantia_fabricante";
  function cor(o: OsHistorico): string {
    if (!garantia || !tela.maquina || !mesmaMaquina(o, tela.maquina.modelo, tela.maquina.tensao)) return "";
    const dentro = dentroDaGarantia(o.data_conclusao, hoje);
    return dentro === true ? " na-garantia" : dentro === false ? " fora-garantia" : "";
  }

  return (
    <>
      <div className="resumo-cliente" data-teste="resumo-cliente">
        <span><b>{resumo.aprovadas}</b> aprovadas</span>
        <span><b>{resumo.recusadas}</b> recusadas</span>
        <span><b>{resumo.andamento}</b> em processo</span>
        <span className="gasto">Gasto <b>{reais(resumo.gasto)}</b></span>
      </div>
      {garantia && (
        <p className="legenda-garantia pequeno" data-teste="legenda-garantia">
          Mesmo modelo e tensão: <span className="na-garantia">no prazo (90 dias da conclusão)</span>{" "}
          <span className="fora-garantia">fora do prazo</span>
        </p>
      )}
      <p className="suave pequeno" style={{ margin: "0 0 4px" }}>Dois cliques numa OS mostram ela inteira.</p>
      <ul className="lista-historico">
        {lista.map((o) => (
          <li key={o.bling_id} className={`os-historico${cor(o)}`} data-teste="os-historico" tabIndex={0}
            onDoubleClick={() => setAberta(o)} onKeyDown={(e) => { if (e.key === "Enter") setAberta(o); }}>
            <strong>OS {o.numero}</strong> <span className={`sit ${classeSituacao(o.situacao_nome)}`}>{o.situacao_nome ?? ""}</span>
            {o.total === null ? "" : <span className="suave"> · {reais(Number(o.total))}</span>}<br />
            <span className="suave">Entrada {dataCurta(o.data)}{o.data_conclusao ? ` · concluída ${dataCurta(o.data_conclusao)}` : ""}</span><br />
            {o.equipamento ?? ""}
            {o.numero_serie && o.numero_serie !== o.equipamento ? <span className="suave"> · série {o.numero_serie}</span> : null}
            {o.problema && <><br /><span className="suave">Defeito:</span> {o.problema}</>}
          </li>
        ))}
      </ul>

      {aberta && (
        <div className="os-sobreposta" role="dialog" aria-modal="true" aria-label={`OS ${aberta.numero}`} data-teste="os-aberta-bling">
          <div className="cartao">
            <button type="button" className="voltar" onClick={() => setAberta(null)} autoFocus data-teste="voltar-atendimento">← Voltar ao atendimento</button>
            <h2 className="titulo-os">OS {aberta.numero} <span className={`sit ${classeSituacao(aberta.situacao_nome)}`}>{aberta.situacao_nome ?? ""}</span></h2>
            <p className="suave">Do Bling, só leitura · entrada {dataCurta(aberta.data)}{aberta.data_conclusao ? ` · concluída ${dataCurta(aberta.data_conclusao)}` : ""}</p>
            <div className="campos-2">
              <p><span className="suave pequeno">Equipamento</span><br />{aberta.equipamento || "—"}</p>
              <p><span className="suave pequeno">Série</span><br />{aberta.numero_serie || "—"}</p>
              <p><span className="suave pequeno">Defeito relatado</span><br />{aberta.problema || "—"}</p>
              <p><span className="suave pequeno">Observações do serviço</span><br />{aberta.observacoes_servico || "—"}</p>
            </div>
            {[["Serviços", aberta.servicos ?? []], ["Peças", aberta.pecas ?? []]].map(([titulo, itens]) => (
              <div key={titulo as string}>
                <h3>{titulo as string}</h3>
                {(itens as OsHistorico["pecas"] & object).length === 0 ? <p className="suave pequeno">Nenhum.</p> : (
                  <table className="tabela-historico">
                    <thead><tr><th>Item</th><th>Qtd</th><th>Valor</th></tr></thead>
                    <tbody>
                      {(itens as NonNullable<OsHistorico["pecas"]>).map((i, n) => (
                        <tr key={n}><td>{i.nome}{i.codigo ? <span className="suave"> ({i.codigo})</span> : null}</td><td>{i.quantidade ?? 1}</td><td>{i.valor == null ? "—" : reais(Number(i.valor))}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
            <p className="total-os">Total <b>{aberta.total === null ? "—" : reais(Number(aberta.total))}</b></p>
          </div>
        </div>
      )}
    </>
  );
}
