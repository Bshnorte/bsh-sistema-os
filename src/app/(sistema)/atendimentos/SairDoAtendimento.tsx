"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { esquecerClienteAtual, lerClienteAtual } from "@/componentes/ClienteAtual";
import { entradaPreenchida, geracaoAtual, lerCampos, novaGeracao, ouvirGeracao, type CamposTela } from "@/lib/rascunho-entrada";
import { limparFotosPendentes, temFotosPendentes } from "./Fotos";

// Como a entrada nova estava antes do primeiro toque do atendente
// (prazo e outros valores calculados já estão lá; o que mudar depois é dele).
let base: CamposTela | null = null;

function formEntrada(): FormData | null {
  const f = document.getElementById("form-entrada");
  return f instanceof HTMLFormElement ? new FormData(f) : null;
}

/** Primeiro toque do atendente na entrada nova: guarda como a tela estava. */
export function marcarBaseEntrada() {
  if (base === null) base = lerCampos(formEntrada());
}

/** Entrada nova montada do zero: ninguém mexeu ainda. */
export function zerarBaseEntrada() {
  base = null;
}

/** Atendimento novo sem OS com algo preenchido (campos ou fotos esperando)? */
export function atendimentoPreenchido(): boolean {
  return entradaPreenchida(base, lerCampos(formEntrada()), temFotosPendentes());
}

/** Número da entrada nova: muda a cada "Novo atendimento", e a tela é montada vazia. */
export function useGeracaoEntrada(): number {
  return useSyncExternalStore(ouvirGeracao, geracaoAtual, () => 0);
}

/**
 * "+ Novo atendimento" e "Trocar cliente" (gestor, 15/12): começam do zero.
 * Se o atendimento atual tem algo preenchido e ainda não virou OS, pergunta antes.
 */
export default function SairDoAtendimento({ href = "/", className, teste, children }: {
  href?: string; className?: string; teste: string; children: React.ReactNode;
}) {
  const router = useRouter();
  const [perguntando, setPerguntando] = useState(false);

  function sair() {
    setPerguntando(false);
    const deixado = lerClienteAtual()?.id ?? null;
    esquecerClienteAtual();
    limparFotosPendentes();
    zerarBaseEntrada();
    novaGeracao(null, deixado);
    router.push(href);
  }

  return (
    <>
      <a href={href} className={className} data-teste={teste}
        onClick={(e) => {
          e.preventDefault();
          if (atendimentoPreenchido()) setPerguntando(true);
          else sair();
        }}>
        {children}
      </a>
      {perguntando && (
        <div className="sobreposto" role="dialog" aria-modal="true" aria-label="Sair do atendimento" onClick={() => setPerguntando(false)}>
          <div className="janela janela-sair" onClick={(e) => e.stopPropagation()} data-teste="perguntar-sair">
            <h2>Sair e perder tudo?</h2>
            <p>Este atendimento ainda não virou OS. O que foi preenchido (máquina, defeito, acessórios, fotos) será apagado.</p>
            <div className="linha-botoes">
              <button type="button" className="perigo" onClick={sair} data-teste="confirmar-sair" autoFocus>Sair e perder tudo</button>
              <button type="button" className="secundario" onClick={() => setPerguntando(false)} data-teste="cancelar-sair">Continuar o atendimento</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
