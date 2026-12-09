"use client";

import { useEffect, useState } from "react";
import { CONDICAO_EXTRAS, CONDICAO_LINHAS, valorCondicao } from "@/lib/atendimento";

/** Tensão da máquina da entrada, como está na tela agora ("" se ainda não escolhida). */
function tensaoDaTela(): string {
  const maquina = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (maquina && maquina.value !== "nova") return maquina.dataset.tensao ?? "";
  return (document.querySelector('input[name="tensao"]:checked') as HTMLInputElement | null)?.value ?? "";
}

/**
 * Condição física na entrada: 4 linhas de 3 opções (um toque por linha) e o
 * botão "Tudo bom", que marca a primeira opção de cada linha. Em máquina a
 * bateria a linha do cabo some (e não é gravada).
 */
export default function CondicaoFisica({ inicial, obs }: { inicial: string[]; obs: string }) {
  const [escolha, setEscolha] = useState<Record<string, string>>(() => {
    const e: Record<string, string> = {};
    for (const l of CONDICAO_LINHAS) {
      const achado = l.opcoes.find((o) => inicial.includes(valorCondicao(l.linha, o)));
      if (achado) e[l.campo] = achado;
    }
    return e;
  });
  const [bateria, setBateria] = useState(false);

  useEffect(() => {
    const ler = () => setBateria(tensaoDaTela() === "bateria");
    ler();
    // A tensão está em outro cartão (máquina): relê a cada mudança na tela.
    const aoMudar = () => setTimeout(ler, 0);
    document.addEventListener("change", aoMudar);
    document.addEventListener("click", aoMudar);
    return () => {
      document.removeEventListener("change", aoMudar);
      document.removeEventListener("click", aoMudar);
    };
  }, []);

  const linhas = CONDICAO_LINHAS.filter((l) => !(("soComFio" in l) && l.soComFio && bateria));

  return (
    <div className="cartao" data-teste="condicao-fisica">
      <div className="cartao-titulo-linha">
        <h2>Condição física *</h2>
        <button
          type="button"
          className="secundario pequeno"
          data-teste="condicao-tudo-bom"
          onClick={() => setEscolha((e) => ({ ...e, ...Object.fromEntries(linhas.map((l) => [l.campo, l.opcoes[0]])) }))}
        >
          ✓ Tudo bom
        </button>
      </div>
      <p className="suave pequeno">Obrigatório: o atendente marca o que vê, um toque em cada linha. Não precisa perguntar ao cliente.</p>
      {linhas.map((l) => (
        <fieldset key={l.campo} className="opcoes linha-condicao" data-linha={l.campo}>
          <legend>{l.linha}</legend>
          {l.opcoes.map((o) => (
            <label key={o}>
              <input
                type="radio"
                name={l.campo}
                value={valorCondicao(l.linha, o)}
                checked={escolha[l.campo] === o}
                onChange={() => setEscolha((e) => ({ ...e, [l.campo]: o }))}
              />{" "}
              {o}
            </label>
          ))}
        </fieldset>
      ))}
      {CONDICAO_EXTRAS.length > 0 && (
        <div className="opcoes">
          {CONDICAO_EXTRAS.map((x) => (
            <label key={x}><input type="checkbox" name="condicao" value={x} defaultChecked={inicial.includes(x)} /> {x}</label>
          ))}
        </div>
      )}
      <input name="condicao_obs" aria-label="Observação da condição" defaultValue={obs} maxLength={500} placeholder="Observação da condição (opcional)" />
    </div>
  );
}
