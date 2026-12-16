"use client";

import { useState, useTransition } from "react";
import { salvarCapacidade } from "./acoes-pulse";
import { CAPACIDADE_MAX, CAPACIDADE_MIN, dataDoOrcamento, diaCurto } from "@/lib/agenda-orcamento";
import { hojeManaus } from "@/lib/atendimento";
import type { DadosAgenda } from "@/lib/agenda-servidor";

/**
 * Prazo do orçamento pela fila real (gestor, 16/12): uma linha só.
 * Fila = OS "Em aberto" no Bling; capacidade = orçamentos por dia útil (só o gestor muda).
 */
export default function PrazoOrcamento({ agenda, gestor }: { agenda: DadosAgenda; gestor: boolean }) {
  const [porDia, setPorDia] = useState(agenda.porDia);
  const [erro, setErro] = useState("");
  const [gravando, iniciar] = useTransition();
  const data = dataDoOrcamento(agenda.fila, porDia, hojeManaus(), new Set(agenda.feriados));

  function mudar(n: number) {
    if (n < CAPACIDADE_MIN || n > CAPACIDADE_MAX) return;
    const antes = porDia;
    setPorDia(n);
    setErro("");
    iniciar(async () => {
      const r = await salvarCapacidade(n);
      if (!r.ok) { setPorDia(antes); setErro(r.erro ?? "Não gravou."); }
    });
  }

  return (
    <div className="prazo-orcamento" data-teste="prazo-orcamento">
      <span>
        Fila de hoje: <strong data-teste="fila">{agenda.fila}</strong> OS esperando orçamento · prazo normal do orçamento:{" "}
        <strong data-teste="data-orcamento">{diaCurto(data)}</strong>
      </span>
      <span className="suave pequeno">
        ({porDia} por dia útil
        {gestor && !agenda.semParametro && (
          <span className="passo-capacidade">
            <button type="button" aria-label="Menos orçamentos por dia" disabled={gravando} onClick={() => mudar(porDia - 1)}>−</button>
            <button type="button" aria-label="Mais orçamentos por dia" disabled={gravando} onClick={() => mudar(porDia + 1)}>+</button>
          </span>
        )}
        )
      </span>
      {erro && <span className="mensagem erro pequeno">{erro}</span>}
    </div>
  );
}
