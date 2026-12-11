"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import BotaoEtiqueta from "../etiqueta/BotaoEtiqueta";
import { classeSituacao, dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { avaliarGarantia, mesmaMaquina, resumoFinanceiro, type Avaliacao, type CasoGarantia, type OsHistorico } from "@/lib/historico-cliente";

type MaquinaAtual = { modelo: string; tensao: string; serie?: string };
type Tela = { tipo: string; maquina: MaquinaAtual | null; fabricante: string; linha: string; dataNota: string };

/** Lê da tela o tipo de atendimento, a garantia e a máquina da entrada (sem depender de outro componente). */
function lerDaTela(fixa: MaquinaAtual | null): Tela {
  const valor = (sel: string) => (document.querySelector(sel) as HTMLInputElement | null)?.value ?? "";
  const tipo = valor('input[name="tipo_atendimento"]:checked') || "normal";
  const garantia = { fabricante: valor('input[name="garantia_fabricante"]'), linha: valor('input[name="garantia_linha"]:checked'), dataNota: valor('input[name="garantia_data_compra"]') };
  if (fixa) return { tipo, maquina: fixa, ...garantia };
  const escolhida = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (escolhida && escolhida.value !== "nova") {
    return { tipo, maquina: { modelo: escolhida.dataset.modelo ?? "", tensao: escolhida.dataset.tensao ?? "", serie: escolhida.dataset.serie ?? "" }, ...garantia };
  }
  const modelo = valor('input[name="modelo"]');
  const tensao = valor('input[name="tensao"]:checked');
  const serie = valor('input[name="numero_serie"]');
  return { tipo, maquina: modelo.trim() ? { modelo, tensao, serie } : null, ...garantia };
}

/**
 * Atendimentos anteriores no Bling: resumo do cliente, cores da garantia e,
 * com duplo clique, a OS inteira na tela (sem sair do atendimento).
 */
export default function HistoricoBling({ lista, maquinaFixa }: { lista: OsHistorico[]; maquinaFixa: MaquinaAtual | null }) {
  const [aberta, setAberta] = useState<OsHistorico | null>(null);
  const [tela, setTela] = useState<Tela>({ tipo: "normal", maquina: maquinaFixa, fabricante: "", linha: "", dataNota: "" });
  const resumo = resumoFinanceiro(lista);
  const hoje = hojeManaus();

  useEffect(() => {
    // Lê de novo no quadro seguinte: campos que aparecem com a escolha (linha Bosch, data da nota) já estão na tela.
    const atualizar = () => { setTela(lerDaTela(maquinaFixa)); requestAnimationFrame(() => setTela(lerDaTela(maquinaFixa))); };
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

  // Qualquer garantia escolhida (loja, Bosch ou Makita) destaca as máquinas do mesmo modelo e tensão.
  const caso: CasoGarantia | null = tela.tipo === "retorno" ? { tipo: "loja" }
    : tela.tipo === "garantia_fabricante" && tela.fabricante
      ? { tipo: "fabrica", fabricante: tela.fabricante, linha: tela.linha, dataNota: tela.dataNota, serie: tela.maquina?.serie ?? "" }
      : null;
  function avaliar(o: OsHistorico): Avaliacao | null {
    if (!caso || !tela.maquina || !mesmaMaquina(o, tela.maquina.modelo, tela.maquina.tensao)) return null;
    return avaliarGarantia(o, caso, hoje);
  }
  const classe = (a: Avaliacao | null) => (!a ? "" : a.estado === "dentro" ? " na-garantia" : a.estado === "fora" ? " fora-garantia" : " fora-garantia sem-dado");
  const marcadas = caso && tela.maquina ? lista.filter((o) => avaliar(o)).length : 0;

  return (
    <>
      <div className="resumo-cliente" data-teste="resumo-cliente">
        <div><span>Aprovadas</span><b>{resumo.aprovadas}</b></div>
        <div><span>Recusadas</span><b>{resumo.recusadas}</b></div>
        <div><span>Em processo</span><b>{resumo.andamento}</b></div>
        <div className="gasto"><span>Gasto</span><b>{reais(resumo.gasto)}</b></div>
      </div>
      {caso && (
        <div className="legenda-garantia pequeno" data-teste="legenda-garantia">
          <span className="na-garantia">no prazo da garantia</span>{" "}
          <span className="fora-garantia">fora do prazo</span>{" "}
          <span className="fora-garantia sem-dado">sem dado para confirmar</span>
          <br />
          {!tela.maquina
            ? "Escolha ou digite a máquina da entrada para destacar as do mesmo modelo e tensão."
            : marcadas === 0
              ? `Nenhuma OS do ${tela.maquina.modelo} nesta lista.`
              : `${marcadas} OS do mesmo modelo e tensão (${caso.tipo === "loja" ? "garantia da loja: 90 dias da conclusão" : `garantia ${tela.fabricante === "makita" ? "Makita: 1 ano" : "Bosch: 1 ano profissional, 2 industrial"} da nota fiscal`}).`}
        </div>
      )}
      <p className="suave pequeno" style={{ margin: "0 0 4px" }}>Dois cliques numa OS mostram ela inteira.</p>
      <ul className="lista-historico">
        {lista.map((o) => { const a = avaliar(o); return (
          <li key={o.bling_id} className={`os-historico${classe(a)}`} data-teste="os-historico" tabIndex={0}
            onDoubleClick={() => setAberta(o)} onKeyDown={(e) => { if (e.key === "Enter") setAberta(o); }}>
            <strong>OS {o.numero}</strong> <span className={`sit ${classeSituacao(o.situacao_nome)}`}>{o.situacao_nome ?? ""}</span>
            {o.total === null ? "" : <span className="suave"> · {reais(Number(o.total))}</span>}<br />
            <span className="suave">Entrada {dataCurta(o.data)}{o.data_conclusao ? ` · concluída ${dataCurta(o.data_conclusao)}` : ""}</span><br />
            {o.equipamento ?? ""}
            {o.numero_serie && o.numero_serie !== o.equipamento ? <span className="suave"> · série {o.numero_serie}</span> : null}
            {o.problema && <><br /><span className="suave">Defeito:</span> {o.problema}</>}
            {a && <><br /><span className="motivo-garantia" data-teste="motivo-garantia">{a.estado === "dentro" ? "✓ " : "⚠ "}{a.motivo}</span></>}
          </li>
        ); })}
      </ul>

      {/* Por cima da tela inteira (fora da coluna, para nada ficar na frente). */}
      {aberta && createPortal(
        <div className="os-sobreposta" role="dialog" aria-modal="true" aria-label={`OS ${aberta.numero}`} data-teste="os-aberta-bling">
          <div className="cartao">
            <button type="button" className="voltar" onClick={() => setAberta(null)} autoFocus data-teste="voltar-atendimento">← Voltar ao atendimento</button>
            <h2 className="titulo-os">OS {aberta.numero} <span className={`sit ${classeSituacao(aberta.situacao_nome)}`}>{aberta.situacao_nome ?? ""}</span></h2>
            <p><BotaoEtiqueta blingId={Number(aberta.bling_id)} numero={String(aberta.numero)} /></p>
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
        </div>,
        document.body,
      )}
    </>
  );
}
