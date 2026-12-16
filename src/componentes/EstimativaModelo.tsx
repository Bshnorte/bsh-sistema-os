"use client";

import { useEffect, useRef, useState } from "react";
import { maquinaDaTela } from "./LigacaoBiblioteca";
import { estimativaDoModelo } from "@/app/(sistema)/atendimentos/acoes-pulse";
import type { RespostaEstimativa } from "@/lib/estimativa-servidor";
import { emAlerta, MINIMO_APROVADAS, reaisCurto, VALOR_ALERTA } from "@/lib/estimativa-modelo";

const mesAno = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(2, 4)}` : "?");

/**
 * Estimativa de gasto do modelo (gestor, 16/12): uma linha só, ao lado da máquina.
 * Toque abre o detalhe (mediana, aprovação por faixa, problemas mais comuns).
 * Só leitura: números das OS do Bling já copiadas, recalculados 1x por dia.
 */
export default function EstimativaModelo() {
  const [r, setR] = useState<RespostaEstimativa | null>(null);
  const ultima = useRef("");

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    let vivo = true;
    const conferir = () => {
      clearTimeout(espera);
      espera = setTimeout(async () => {
        const modelo = maquinaDaTela().modelo;
        if (modelo === ultima.current) return;
        ultima.current = modelo;
        if (modelo.replace(/[^0-9A-Za-z]/g, "").length < 3) { setR(null); return; }
        try {
          const resp = await estimativaDoModelo(modelo);
          if (vivo && ultima.current === modelo) setR(resp);
        } catch {
          if (vivo) setR(null);
        }
      }, 450);
    };
    conferir();
    document.addEventListener("input", conferir);
    document.addEventListener("change", conferir);
    const eventos = ["bsh:servico-da-maquina", "bsh:marca-da-maquina"];
    eventos.forEach((e) => window.addEventListener(e, conferir));
    const relogio = setInterval(conferir, 2000);
    return () => {
      vivo = false;
      clearTimeout(espera);
      clearInterval(relogio);
      document.removeEventListener("input", conferir);
      document.removeEventListener("change", conferir);
      eventos.forEach((e) => window.removeEventListener(e, conferir));
    };
  }, []);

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
