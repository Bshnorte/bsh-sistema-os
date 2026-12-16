"use client";
import { tipoVisivel } from "@/lib/formatos";
import CampoNotaFiscal from "./CampoNotaFiscal";

import { useEffect, useState } from "react";
import FormMaquina, { EVENTO_MARCA, EVENTO_SERVICO, EVENTO_USAR_MAQUINA } from "../maquinas/FormMaquina";
import type { EstadoMaquina } from "../maquinas/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { reais } from "@/lib/atendimento";
import LigacaoBiblioteca from "@/componentes/LigacaoBiblioteca";
import EstimativaModelo from "@/componentes/EstimativaModelo";

export type MaquinaDoCliente = {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  tensao?: string;
  numero_serie: string | null;
  sem_serie: boolean;
  servico_bling_id: number | null;
  /** Código da plaqueta (opcional; liga à biblioteca técnica). */
  codigo_produto?: string | null;
  biblioteca_versao_id?: string | null;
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
  inicial,
  children,
}: {
  maquinas: MaquinaDoCliente[];
  clienteId: string;
  clienteNome: string;
  catalogo: MaquinaDoCatalogo[];
  avisoCatalogo?: string;
  estado?: EstadoMaquina;
  /** Máquina já escolhida ao chegar (ficha da máquina → "Abrir atendimento"). */
  inicial?: string;
  /** Acessórios entregues: fazem parte do conjunto da máquina (gestor, 08/12). */
  children?: React.ReactNode;
}) {
  // Abre sempre com a máquina NOVA em branco (gestor, 08/12): as máquinas que o
  // cliente já trouxe ficam só como atalho, nenhuma vem marcada.
  const [escolha, setEscolha] = useState(inicial && maquinas.some((m) => m.id === inicial) ? inicial : "nova");
  const [nf, setNf] = useState("");
  const campoNf = <CampoNotaFiscal valor={nf} aoMudar={setNf} />;
  const preco = (id: number | null) => catalogo.find((c) => c.servicoId === id)?.preco;

  function escolher(valor: string, servico: number | null) {
    setEscolha(valor);
    const m = maquinas.find((x) => x.id === valor);
    if (m) window.dispatchEvent(new CustomEvent(EVENTO_MARCA, { detail: m.marca }));
    window.dispatchEvent(new CustomEvent(EVENTO_SERVICO, { detail: servico }));
  }

  // "É a mesma?" → "Sim, é esta: usar": marca a máquina já cadastrada aqui mesmo.
  // Também vale para a máquina que veio marcada pela ficha (serviço e marca na tela).
  useEffect(() => {
    const usar = (ev: Event) => {
      const m = maquinas.find((x) => x.id === (ev as CustomEvent<string>).detail);
      if (m) escolher(m.id, m.servico_bling_id);
    };
    window.addEventListener(EVENTO_USAR_MAQUINA, usar);
    // Depois que o resto da tela já escuta (efeitos do pai rodam depois dos do filho).
    const t = escolha !== "nova" ? window.setTimeout(() => window.dispatchEvent(new CustomEvent(EVENTO_USAR_MAQUINA, { detail: escolha })), 0) : 0;
    return () => { window.removeEventListener(EVENTO_USAR_MAQUINA, usar); window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maquinas]);

  return (
    <section className="cartao passo" data-teste="passo-maquina">
      <h2 className="sec-maquina"><span className="n">2</span>Máquina</h2>
      {maquinas.length > 0 && (
        <div className="opcoes lista-maquinas" role="radiogroup" aria-label="Máquina">
          <label>
            <input type="radio" name="maquina_id" value="nova" required checked={escolha === "nova"} onChange={() => escolher("nova", null)} />{" "}
            Máquina nova
          </label>
          <span className="rotulo-atalho suave pequeno">Já trouxe antes (toque para usar):</span>
          {maquinas.map((m) => (
            <label key={m.id}>
              <input type="radio" name="maquina_id" value={m.id} required checked={escolha === m.id} data-modelo={m.modelo} data-tipo={m.tipo ?? ""} data-tensao={m.tensao ?? ""} data-serie={m.sem_serie ? "" : m.numero_serie ?? ""} data-marca={m.marca} data-codigo={m.codigo_produto ?? ""} data-versao={m.biblioteca_versao_id ?? ""}
                onChange={() => escolher(m.id, m.servico_bling_id)} />{" "}
              {m.marca} {m.modelo}
              <span className="suave">{tipoVisivel(m.tipo) && ` · ${tipoVisivel(m.tipo)}`} · {m.sem_serie ? "sem série" : `série ${m.numero_serie}`}
                {preco(m.servico_bling_id) !== undefined && <> · {reais(preco(m.servico_bling_id)!)}</>}</span>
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
      {/* Estimativa de gasto do modelo (gestor, 16/12): uma linha, detalhe ao tocar. */}
      <EstimativaModelo />
      {/* Biblioteca técnica da máquina escolhida (gestor, 15/12): liga sozinha por modelo + tensão ou plaqueta. */}
      <LigacaoBiblioteca />
      {children}
    </section>
  );
}
