"use client";
import { tipoVisivel } from "@/lib/formatos";
import CampoNotaFiscal from "./CampoNotaFiscal";

import { useState } from "react";
import { useRouter } from "next/navigation";
import FormMaquina, { EVENTO_MARCA, EVENTO_SERVICO } from "../maquinas/FormMaquina";
import type { EstadoMaquina } from "../maquinas/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { reais } from "@/lib/atendimento";

export type MaquinaDoCliente = {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  tensao?: string;
  numero_serie: string | null;
  sem_serie: boolean;
  servico_bling_id: number | null;
  rascunho: string | null;
};

/**
 * Passo 2 da tela de trabalho: escolhe uma máquina do cliente com um toque
 * ou preenche a máquina nova ali mesmo. Nada é gravado aqui: tudo vai junto
 * no botão final do atendimento.
 */
export default function EscolhaMaquina({
  maquinas,
  clienteId,
  clienteNome,
  catalogo,
  avisoCatalogo,
  estado,
  children,
}: {
  maquinas: MaquinaDoCliente[];
  clienteId: string;
  clienteNome: string;
  catalogo: MaquinaDoCatalogo[];
  avisoCatalogo?: string;
  estado?: EstadoMaquina;
  /** Acessórios entregues: fazem parte do conjunto da máquina (gestor, 08/12). */
  children?: React.ReactNode;
}) {
  // Abre sempre com a máquina NOVA em branco (gestor, 08/12): as máquinas que o
  // cliente já trouxe ficam só como atalho, nenhuma vem marcada.
  const [escolha, setEscolha] = useState("nova");
  const [nf, setNf] = useState("");
  const campoNf = <CampoNotaFiscal valor={nf} aoMudar={setNf} />;
  const preco = (id: number | null) => catalogo.find((c) => c.servicoId === id)?.preco;

  const router = useRouter();
  function escolher(valor: string, servico: number | null, rascunho: string | null = null) {
    setEscolha(valor);
    const m = maquinas.find((x) => x.id === valor);
    if (m) window.dispatchEvent(new CustomEvent(EVENTO_MARCA, { detail: m.marca }));
    // Máquina com atendimento já começado: abre aquele atendimento aqui mesmo (sem duplicar).
    if (rascunho) {
      router.push(`/?os=${rascunho}`);
      return;
    }
    window.dispatchEvent(new CustomEvent(EVENTO_SERVICO, { detail: servico }));
  }

  return (
    <section className="cartao passo" data-teste="passo-maquina">
      <h2><span className="n">2</span>Máquina</h2>
      {maquinas.length > 0 && (
        <div className="opcoes lista-maquinas" role="radiogroup" aria-label="Máquina">
          <label>
            <input type="radio" name="maquina_id" value="nova" required checked={escolha === "nova"} onChange={() => escolher("nova", null)} />{" "}
            Máquina nova
          </label>
          <span className="rotulo-atalho suave pequeno">Já trouxe antes (toque para usar):</span>
          {maquinas.map((m) => (
            <label key={m.id}>
              <input type="radio" name="maquina_id" value={m.id} required checked={escolha === m.id} data-modelo={m.modelo} data-tensao={m.tensao ?? ""} data-serie={m.sem_serie ? "" : m.numero_serie ?? ""} data-marca={m.marca}
                onChange={() => escolher(m.id, m.servico_bling_id, m.rascunho)} />{" "}
              {m.marca} {m.modelo}
              <span className="suave">{tipoVisivel(m.tipo) && ` · ${tipoVisivel(m.tipo)}`} · {m.sem_serie ? "sem série" : `série ${m.numero_serie}`}
                {preco(m.servico_bling_id) !== undefined && <> · {reais(preco(m.servico_bling_id)!)}</>}</span>
              {m.rascunho && <span className="selo-rascunho" data-teste="selo-rascunho"> · tem rascunho</span>}
            </label>
          ))}
        </div>
      )}
      {maquinas.length === 0 && <input type="hidden" name="maquina_id" value="nova" />}
      {escolha === "nova" && (
        <FormMaquina modo="nova" clienteId={clienteId} clienteNome={clienteNome} catalogo={catalogo}
          avisoCatalogo={avisoCatalogo} soCampos estadoExterno={estado} aoLadoDoModelo={campoNf} />
      )}
      {escolha !== "nova" && <div className="linha-modelo so-nf">{campoNf}</div>}
      {children}
    </section>
  );
}
