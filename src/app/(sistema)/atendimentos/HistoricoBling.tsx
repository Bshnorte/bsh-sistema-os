"use client";

import { useEffect, useState } from "react";
import { EVENTO_USAR_MAQUINA } from "../maquinas/FormMaquina";
import { JanelaResumo } from "../resumo/ResumoOS";
import { classeSituacao, dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { avaliarGarantia, mesmaMaquina, resumoFinanceiro, type Avaliacao, type CasoGarantia, type OsHistorico } from "@/lib/historico-cliente";
import { EVENTO_VER_MAQUINA, type VerMaquina } from "@/lib/maquinas-ja-trouxe";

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
 * com um clique, o Resumo da OS por cima da tela (sem sair do atendimento).
 */
export default function HistoricoBling({ lista, antigas = [], maquinaFixa }: {
  lista: OsHistorico[];
  /** OS das máquinas do cliente que ficaram fora da lista: só aparecem quando a máquina delas é vista. */
  antigas?: OsHistorico[];
  maquinaFixa: MaquinaAtual | null;
}) {
  const [aberta, setAberta] = useState<OsHistorico | null>(null);
  const [tela, setTela] = useState<Tela>({ tipo: "normal", maquina: maquinaFixa, fabricante: "", linha: "", dataNota: "" });
  // Máquina clicada em "Máquinas anteriores" (gestor, 24/12): as OS dela ficam destacadas aqui.
  // Ver não muda a máquina que está sendo cadastrada; isso só no botão "Usar esta máquina".
  const [vista, setVista] = useState<VerMaquina | null>(null);
  const daVista = vista ? [...lista, ...antigas].filter((o) => vista.osBling.includes(String(o.bling_id))) : [];
  const naTela = [...lista, ...daVista.filter((o) => antigas.includes(o))];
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
    const ver = (e: Event) => { e.preventDefault(); setVista((e as CustomEvent<VerMaquina>).detail); };
    window.addEventListener(EVENTO_VER_MAQUINA, ver);
    return () => window.removeEventListener(EVENTO_VER_MAQUINA, ver);
  }, []);
  useEffect(() => {
    if (!vista) return;
    const alvo = document.querySelector<HTMLElement>("[data-vista]");
    const coluna = alvo?.closest<HTMLElement>("aside");
    if (!alvo || !coluna) return;
    // Tela larga: rola só a coluna; tela estreita (colunas empilhadas): leva a página até a OS.
    if (coluna.scrollHeight > coluna.clientHeight + 4) coluna.scrollTo({ top: alvo.getBoundingClientRect().top - coluna.getBoundingClientRect().top + coluna.scrollTop - 12 });
    else alvo.scrollIntoView({ block: "nearest" });
  }, [vista]);

  function usarVista() {
    window.dispatchEvent(new CustomEvent(EVENTO_USAR_MAQUINA, { detail: vista?.id }));
    setVista(null);
    document.querySelector("[data-teste=passo-maquina]")?.scrollIntoView({ block: "nearest" });
  }
  const botaoUsar = (
    <button type="button" className="usar-vista" data-teste="usar-vista" onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); usarVista(); }}>Usar esta máquina no atendimento</button>
  );

  // Qualquer garantia escolhida (loja, Bosch ou Makita) destaca as máquinas do mesmo modelo e tensão.
  const caso: CasoGarantia | null = tela.tipo === "retorno" ? { tipo: "loja", serie: tela.maquina?.serie ?? "" }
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
      <p className="suave pequeno" style={{ margin: "0 0 4px" }}>Clique numa OS para ver o resumo dela.</p>
      {vista && daVista.length === 0 && (
        <div className="maquina-sem-os os-vista" data-teste="maquina-sem-os" data-vista>
          <strong>{vista.nome}</strong><br />
          <span className="suave">Sem OS ligada a esta máquina.</span>
          {botaoUsar}
        </div>
      )}
      <ul className="lista-historico">
        {naTela.map((o) => { const a = avaliar(o); return (
          <li key={o.bling_id} className={`os-historico${classe(a)}${daVista.includes(o) ? " os-vista" : ""}`} data-teste="os-historico" data-vista={daVista[0] === o || undefined} tabIndex={0}
            onClick={() => setAberta(o)} onKeyDown={(e) => { if (e.key === "Enter") setAberta(o); }}>
            <strong>OS {o.numero}</strong> <span className={`sit ${classeSituacao(o.situacao_nome)}`}>{o.situacao_nome ?? ""}</span>
            {o.total === null ? "" : <span className="suave"> · {reais(Number(o.total))}</span>}<br />
            <span className="suave">Entrada {dataCurta(o.data)}{o.data_conclusao ? ` · concluída ${dataCurta(o.data_conclusao)}` : ""}</span><br />
            {o.equipamento ?? ""}
            {o.numero_serie && o.numero_serie !== o.equipamento ? <span className="suave"> · série {o.numero_serie}</span> : null}
            {o.problema && <><br /><span className="suave">Defeito:</span> {o.problema}</>}
            {a && <><br /><span className="motivo-garantia" data-teste="motivo-garantia">{a.estado === "dentro" ? "✓ " : "⚠ "}{a.motivo}</span></>}
            {daVista[0] === o && botaoUsar}
          </li>
        ); })}
      </ul>

      {/* Resumo da OS por cima da tela inteira (gestor, 13/12/2026). */}
      {aberta && <JanelaResumo blingId={Number(aberta.bling_id)} onFechar={() => setAberta(null)} />}
    </>
  );
}
