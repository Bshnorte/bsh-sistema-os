"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clienteNavegador } from "@/lib/supabase/navegador";
import { lerPlanilha } from "@/lib/planilha-leitor";
import { PLANILHAS, diasDesde, lerPlanilhaMakita, type EstoqueMakita, type ItemMakita, type TipoPlanilha } from "@/lib/makita";

export type LoteAtivo = { tipo: TipoPlanilha; arquivo: string; vigencia: string; linhas: number; ativado_em: string };

type Pendente = { tipo: TipoPlanilha; arquivo: string; vigencia: string; linhas: (ItemMakita | EstoqueMakita)[]; repetidos: number };

const PARTE = 1000;
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Manaus" });
const n = (x: number) => x.toLocaleString("pt-BR");

// Três quadros de planilha: data da última atualização, aviso de planilha
// velha e (só gestor) envio que troca a tabela inteira depois de confirmar.
export default function EnvioPlanilhas({ lotes, gestor }: { lotes: LoteAtivo[]; gestor: boolean }) {
  const router = useRouter();
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const [lendo, setLendo] = useState<TipoPlanilha | null>(null);
  const [progresso, setProgresso] = useState<{ tipo: TipoPlanilha; feito: number; total: number; etapa: string } | null>(null);
  const [erro, setErro] = useState<{ tipo: TipoPlanilha; texto: string } | null>(null);
  const [ok, setOk] = useState<string>("");

  async function escolher(tipo: TipoPlanilha, arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(null);
    setOk("");
    setPendente(null);
    setLendo(tipo);
    try {
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      const leitura = lerPlanilhaMakita(lerPlanilha(bytes), tipo);
      if (leitura.linhas.length === 0) throw new Error("A planilha não tem nenhuma linha com código.");
      setPendente({ tipo, arquivo: arquivo.name, vigencia: leitura.vigencia, linhas: leitura.linhas, repetidos: leitura.avisos.length });
    } catch (e) {
      setErro({ tipo, texto: e instanceof Error ? e.message : "Não consegui ler a planilha." });
    } finally {
      setLendo(null);
    }
  }

  async function trocar() {
    if (!pendente) return;
    const p = pendente;
    const supabase = clienteNavegador();
    setErro(null);
    setProgresso({ tipo: p.tipo, feito: 0, total: p.linhas.length, etapa: "Enviando" });
    try {
      const { data: lote, error: e1 } = await supabase.rpc("makita_novo_lote", {
        p_tipo: p.tipo, p_arquivo: p.arquivo, p_vigencia: p.vigencia, p_linhas: p.linhas.length,
      });
      if (e1 || !lote) throw new Error(e1?.message ?? "não criou o envio");
      const tabela = p.tipo === "estoque" ? "makita_estoque" : "makita_itens";
      for (let i = 0; i < p.linhas.length; i += PARTE) {
        const parte = p.linhas.slice(i, i + PARTE).map((l) => ({ lote_id: lote, ...l }));
        let tentativa = 0;
        for (;;) {
          const { error } = await supabase.from(tabela).insert(parte);
          if (!error) break;
          if (++tentativa >= 3) throw new Error(error.message);
          await new Promise((r) => setTimeout(r, 1500 * tentativa));
        }
        setProgresso({ tipo: p.tipo, feito: Math.min(i + PARTE, p.linhas.length), total: p.linhas.length, etapa: "Enviando" });
      }
      setProgresso({ tipo: p.tipo, feito: p.linhas.length, total: p.linhas.length, etapa: "Trocando a tabela" });
      const { error: e2 } = await supabase.rpc("makita_ativar_lote", { p_lote: lote });
      if (e2) throw new Error(e2.message);
      setProgresso({ tipo: p.tipo, feito: p.linhas.length, total: p.linhas.length, etapa: "Limpando a tabela antiga" });
      for (let i = 0; i < 20; i++) {
        const { data: apagou, error: e3 } = await supabase.rpc("makita_limpar_antigos");
        if (e3 || !apagou) break;
      }
      setPendente(null);
      setOk(`Tabela "${PLANILHAS.find((x) => x.tipo === p.tipo)?.nome}" trocada: ${n(p.linhas.length)} itens. A busca já usa a nova.`);
      router.refresh();
    } catch (e) {
      setErro({ tipo: p.tipo, texto: `O envio não terminou (${e instanceof Error ? e.message : "erro"}). A tabela anterior continua valendo. Tente de novo.` });
    } finally {
      setProgresso(null);
    }
  }

  return (
    <section className="mk-ups" aria-label="Planilhas da Makita">
      {PLANILHAS.map((pl) => {
        const lote = lotes.find((l) => l.tipo === pl.tipo);
        const dias = lote ? diasDesde(lote.ativado_em) : null;
        const velho = dias === null || dias > pl.limiteDias;
        const pend = pendente?.tipo === pl.tipo ? pendente : null;
        const prog = progresso?.tipo === pl.tipo ? progresso : null;
        const err = erro?.tipo === pl.tipo ? erro.texto : "";
        return (
          <div key={pl.tipo} className={`mk-up${velho ? " velho" : ""}`} data-teste={`planilha-${pl.tipo}`}>
            <div>
              <h3>{pl.nome}</h3>
              <div className="dt">
                {!lote ? "Ainda não enviada" : dias === 0 ? "Atualizada hoje" : `Atualizada ${dataCurta(lote.ativado_em)} · há ${dias} dia${dias === 1 ? "" : "s"}`}
              </div>
            </div>
            {gestor && (
              <label className={`mk-btn${progresso ? " desligado" : ""}`}>
                {lendo === pl.tipo ? "Lendo…" : "Enviar planilha"}
                <input
                  type="file"
                  accept=".xlsx,.xlsb,.xlsm"
                  hidden
                  disabled={Boolean(progresso)}
                  data-teste={`arquivo-${pl.tipo}`}
                  onChange={(e) => { escolher(pl.tipo, e.target.files?.[0]); e.target.value = ""; }}
                />
              </label>
            )}
            <div className="sub">
              {lote && !velho
                ? `${n(lote.linhas)} itens${lote.vigencia ? ` · vigência ${lote.vigencia}` : ""} · envio ${pl.frequencia}`
                : lote
                  ? `Mais de ${pl.limiteDias} dias sem atualizar. ${gestor ? "Envie" : "O gestor precisa enviar"} a planilha nova (envio ${pl.frequencia}).`
                  : `Envio ${pl.frequencia}.`}
            </div>
            {pend && !prog && (
              <div className="mk-conf" data-teste="confirmar-troca">
                Trocar a tabela <b>inteira</b>?{" "}
                {lote ? <>Sai a de {dataCurta(lote.ativado_em)} ({n(lote.linhas)} itens) e entra </> : <>Entra </>}
                <b>{pend.arquivo}</b> ({n(pend.linhas.length)} itens{pend.vigencia ? `, vigência ${pend.vigencia}` : ""}).
                {pend.repetidos > 0 && <span className="mk-nota-peq"> {pend.repetidos} código(s) repetido(s) na planilha entram uma vez só.</span>}
                <div className="acts">
                  <button type="button" className="mk-btn pri" onClick={trocar} data-teste="trocar-tabela">Trocar tabela</button>
                  <button type="button" className="mk-btn" onClick={() => setPendente(null)}>Cancelar</button>
                </div>
              </div>
            )}
            {prog && (
              <div className="mk-conf" role="status">
                {prog.etapa}… {n(prog.feito)} de {n(prog.total)}
                <progress max={prog.total} value={prog.feito} />
                <span className="mk-nota-peq">Não feche esta tela até terminar.</span>
              </div>
            )}
            {err && <div className="mk-conf erro" role="alert">{err}</div>}
          </div>
        );
      })}
      {ok && <p className="mk-ok-envio" role="status">{ok}</p>}
    </section>
  );
}
