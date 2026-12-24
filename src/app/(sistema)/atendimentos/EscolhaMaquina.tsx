"use client";
import { TENSOES } from "@/lib/formatos";
import CampoNotaFiscal from "./CampoNotaFiscal";

import { useEffect, useMemo, useRef, useState } from "react";
import FormMaquina, { EVENTO_MARCA, EVENTO_SERVICO, EVENTO_USAR_MAQUINA } from "../maquinas/FormMaquina";
import type { EstadoMaquina } from "../maquinas/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { EVENTO_VER_MAQUINA, unidadesTrazidas, type EntradaDaMaquina, type OsConcluida, type Unidade, type VerMaquina } from "@/lib/maquinas-ja-trouxe";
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
  criado_em?: string | null;
};

/** Tensão para a linha compacta; some quando já está escrita no modelo ("GSB 13 RE 127V"). */
function tensaoVisivel(m: MaquinaDoCliente): string {
  if (!m.tensao || m.tensao === "outra" || /\b(110|127|220) ?V\b/i.test(m.modelo)) return "";
  return TENSOES.find((t) => t.valor === m.tensao)?.rotulo ?? m.tensao;
}

const serieVisivel = (m: MaquinaDoCliente) => (!m.sem_serie && m.numero_serie ? `série ${m.numero_serie}` : "");

/** Dia sem o ano quando é o ano atual ou o próximo ("04/03"); senão "04/03/25". */
function diaCurto(iso: string): string {
  const [dia, mes, ano] = dataCurta(iso).split("/");
  return ano >= hojeManaus().slice(0, 4) ? `${dia}/${mes}` : `${dia}/${mes}/${ano.slice(2)}`;
}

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
  entradas = [],
  concluidas = [],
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
  /** OS do sistema das máquinas deste cliente (quando cada uma entrou). */
  entradas?: EntradaDaMaquina[];
  /** OS concluídas no Bling nos últimos 90 dias (garantia do serviço). */
  concluidas?: OsConcluida[];
  /** Acessórios entregues: fazem parte do conjunto da máquina (gestor, 08/12). */
  children?: React.ReactNode;
}) {
  // Abre sempre com a máquina NOVA em branco (gestor, 08/12): as máquinas que o
  // cliente já trouxe ficam no botão "Máquinas anteriores", nenhuma vem marcada.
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

  // A escolha não passa por um clique num campo: avisa quem lê a máquina da tela
  // (histórico, condição física, biblioteca, estimativa) depois que ela já mudou.
  const bloco = useRef<HTMLElement>(null);
  const escolhaAvisada = useRef(escolha);
  useEffect(() => {
    if (escolhaAvisada.current === escolha) return;
    escolhaAvisada.current = escolha;
    bloco.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [escolha]);

  const usada = maquinas.find((m) => m.id === escolha);
  // Só um botão, fechado por padrão, como se fosse máquina nova (gestor, 24/12).
  const [aberta, setAberta] = useState(false);
  const anteriores = useMemo(() => unidadesTrazidas(maquinas, entradas, concluidas, hojeManaus()), [maquinas, entradas, concluidas]);
  const relacao = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberta) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberta(false); };
    const fora = (e: PointerEvent) => { if (!relacao.current?.contains(e.target as Node)) setAberta(false); };
    document.addEventListener("keydown", tecla);
    document.addEventListener("pointerdown", fora);
    return () => { document.removeEventListener("keydown", tecla); document.removeEventListener("pointerdown", fora); };
  }, [aberta]);

  /** Mostra a máquina no histórico da esquerda; sem histórico na tela, já usa ela no atendimento. */
  function ver({ maquina: m, entradas: vezes, serie }: Unidade<MaquinaDoCliente>) {
    setAberta(false);
    const detail: VerMaquina = { id: m.id, nome: [`${m.marca} ${m.modelo}`, tensaoVisivel(m), serieVisivel(m)].filter(Boolean).join(" · "), osBling: vezes.map((e) => e.blingId).filter(Boolean), serie };
    const ninguemMostrou = window.dispatchEvent(new CustomEvent(EVENTO_VER_MAQUINA, { detail, cancelable: true }));
    if (ninguemMostrou) escolher(m.id, m.servico_bling_id);
  }

  return (
    <section className="cartao passo" data-teste="passo-maquina" ref={bloco}>
      <div className="topo-maquina">
        <h2 className="sec-maquina"><span className="n">2</span>Máquina</h2>
        {anteriores.length > 0 && (
          <div className="maquinas-anteriores" ref={relacao}>
            <button type="button" className="secundario" data-teste="maquinas-anteriores" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>Máquinas anteriores</button>
            {aberta && (
              <ul data-teste="lista-anteriores">
                {anteriores.map((u) => (
                  <li key={u.ids[0]}>
                    <button type="button" onClick={() => ver(u)}>
                      <span>
                        <strong>{u.maquina.modelo}</strong>
                        {tensaoVisivel(u.maquina) && ` · ${tensaoVisivel(u.maquina)}`}
                        {serieVisivel(u.maquina) && ` · ${serieVisivel(u.maquina)}`}
                      </span>
                      <span className="quando">
                        {u.garantia && <em>retorno até {diaCurto(u.garantia.ate)}</em>}
                        {u.entradas.map((e) => e.data).filter(Boolean).map(diaCurto).join(", ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {usada ? (
        <div className="maquina-usada">
          <input type="radio" name="maquina_id" value={usada.id} checked readOnly tabIndex={-1} aria-label={`${usada.marca} ${usada.modelo}`} data-modelo={usada.modelo} data-tipo={usada.tipo ?? ""} data-tensao={usada.tensao ?? ""} data-serie={usada.sem_serie ? "" : usada.numero_serie ?? ""} data-marca={usada.marca} data-codigo={usada.codigo_produto ?? ""} data-versao={usada.biblioteca_versao_id ?? ""} />
          <span data-teste="maquina-usada">
            <strong>{usada.marca} {usada.modelo}</strong>
            <span className="suave">
              {tensaoVisivel(usada) && ` · ${tensaoVisivel(usada)}`}
              {serieVisivel(usada) && ` · ${serieVisivel(usada)}`}
              {preco(usada.servico_bling_id) !== undefined && ` · ${reais(preco(usada.servico_bling_id)!)}`}
            </span>
          </span>
          <button type="button" className="link" data-teste="outra-maquina" onClick={() => escolher("nova", null)}>✕ É outra máquina</button>
        </div>
      ) : <input type="hidden" name="maquina_id" value="nova" />}
      {!usada && (
        <FormMaquina modo="nova" clienteId={clienteId} clienteNome={clienteNome} catalogo={catalogo}
          avisoCatalogo={avisoCatalogo} soCampos estadoExterno={estado} aoLadoDoModelo={campoNf} />
      )}
      {usada && <div className="linha-modelo so-nf">{campoNf}</div>}
      {/* Estimativa de gasto do modelo (gestor, 16/12): uma linha, detalhe ao tocar. */}
      <EstimativaModelo />
      {/* Biblioteca técnica da máquina escolhida (gestor, 15/12): liga sozinha por modelo + tensão ou plaqueta. */}
      <LigacaoBiblioteca />
      {children}
    </section>
  );
}
