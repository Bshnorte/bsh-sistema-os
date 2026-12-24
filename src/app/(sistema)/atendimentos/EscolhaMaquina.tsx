"use client";
import { TENSOES } from "@/lib/formatos";
import CampoNotaFiscal from "./CampoNotaFiscal";

import { useEffect, useMemo, useRef, useState } from "react";
import FormMaquina, { EVENTO_MARCA, EVENTO_SERVICO, EVENTO_USAR_MAQUINA } from "../maquinas/FormMaquina";
import type { DadosMaquina, EstadoMaquina } from "../maquinas/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { EVENTO_VER_MAQUINA, maquinasDasOs, unidadesTrazidas, type EntradaDaMaquina, type MaquinaDaOs, type OsDoCliente, type Unidade, type VerMaquina } from "@/lib/maquinas-ja-trouxe";
import LigacaoBiblioteca from "@/componentes/LigacaoBiblioteca";
import { filtrarMaquinas } from "@/lib/busca-maquina";
import { modeloSemTensao } from "@/lib/estimativa-modelo";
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
function tensaoVisivel(m: Pick<MaquinaDoCliente, "tensao" | "modelo">): string {
  if (!m.tensao || m.tensao === "outra" || /\b(110|127|220) ?V\b/i.test(m.modelo)) return "";
  return TENSOES.find((t) => t.valor === m.tensao)?.rotulo ?? m.tensao;
}

const serieVisivel = (m: Pick<MaquinaDoCliente, "sem_serie" | "numero_serie">) => (!m.sem_serie && m.numero_serie ? `${/^\d{1,6}$/.test(m.numero_serie) ? "nº" : "série"} ${m.numero_serie}` : "");

/** "Bosch GWS 850"; sem modelo reconhecido na OS do Bling, o nome que está nela. */
const nomeDe = (m: MaquinaDoCliente | MaquinaDaOs) => ("descricao" in m && !m.modelo ? m.descricao : `${m.marca} ${m.modelo}`.trim());

const dadosDaOs = (m: MaquinaDaOs): Partial<DadosMaquina> => ({
  marca: m.marca, modelo: m.modelo, tipo: m.tipo, tensao: m.tensao, numero_serie: m.numero_serie ?? "", servico_bling_id: m.servico_bling_id,
});

/** Relação maior que isto ganha a busca (gestor, 24/12: empresa com centenas de OS). */
const LINHAS_SEM_BUSCA = 8;
const textoDaBusca = ({ maquina: m }: Unidade<MaquinaDoCliente | MaquinaDaOs>) =>
  [m.marca, m.modelo, m.tipo, m.numero_serie, "descricao" in m ? `${m.descricao} ${m.os}` : ""].filter(Boolean).join(" ");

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
  osDoBling = [],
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
  /** OS do cliente no Bling: máquinas de antes do sistema novo e garantia do serviço. */
  osDoBling?: OsDoCliente[];
  /** Acessórios entregues: fazem parte do conjunto da máquina (gestor, 08/12). */
  children?: React.ReactNode;
}) {
  // Abre sempre com a máquina NOVA em branco (gestor, 08/12): as máquinas que o
  // cliente já trouxe ficam no botão "Máquinas anteriores", nenhuma vem marcada.
  const [escolha, setEscolha] = useState(inicial && maquinas.some((m) => m.id === inicial) ? inicial : "nova");
  const [nf, setNf] = useState("");
  const campoNf = <CampoNotaFiscal valor={nf} aoMudar={setNf} />;
  const preco = (id: number | null) => catalogo.find((c) => c.servicoId === id)?.preco;

  // Máquina que só existe na OS do Bling: preenche a máquina nova, que é cadastrada ao abrir a OS.
  // Guarda a resposta do servidor daquela hora: o que voltou de um erro anterior não pode cobrir estes dados.
  const [daOs, setDaOs] = useState<{ maquina: MaquinaDaOs; estado?: EstadoMaquina } | null>(null);
  const anteriores = useMemo(() => {
    const doBling = maquinasDasOs(osDoBling, entradas, catalogo);
    return unidadesTrazidas<MaquinaDoCliente | MaquinaDaOs>([...maquinas, ...doBling], entradas, osDoBling, hojeManaus());
  }, [maquinas, entradas, osDoBling, catalogo]);

  /** Usa a máquina clicada: a cadastrada é marcada; a que só está no Bling preenche os campos. */
  function usar(id: string) {
    const cadastrada = maquinas.find((x) => x.id === id);
    if (cadastrada) return escolher(id, cadastrada.servico_bling_id);
    const m = anteriores.find((u) => u.maquina.id === id)?.maquina;
    if (!m || !("os" in m)) return;
    escolher("nova", m.servico_bling_id);
    setDaOs({ maquina: m, estado });
  }

  function escolher(valor: string, servico: number | null) {
    setEscolha(valor);
    setDaOs(null);
    const m = maquinas.find((x) => x.id === valor);
    if (m) window.dispatchEvent(new CustomEvent(EVENTO_MARCA, { detail: m.marca }));
    window.dispatchEvent(new CustomEvent(EVENTO_SERVICO, { detail: servico }));
  }

  // "É a mesma?" → "Sim, é esta: usar": marca a máquina já cadastrada aqui mesmo.
  // Também vale para a máquina que veio marcada pela ficha (serviço e marca na tela).
  useEffect(() => {
    const aoPedir = (ev: Event) => usar((ev as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_USAR_MAQUINA, aoPedir);
    // Depois que o resto da tela já escuta (efeitos do pai rodam depois dos do filho).
    const t = escolha !== "nova" ? window.setTimeout(() => window.dispatchEvent(new CustomEvent(EVENTO_USAR_MAQUINA, { detail: escolha })), 0) : 0;
    return () => { window.removeEventListener(EVENTO_USAR_MAQUINA, aoPedir); window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anteriores]);

  // A escolha não passa por um clique num campo: avisa quem lê a máquina da tela
  // (histórico, condição física, biblioteca, estimativa) depois que ela já mudou.
  const bloco = useRef<HTMLElement>(null);
  const atual = daOs?.maquina.id ?? escolha;
  const escolhaAvisada = useRef(atual);
  useEffect(() => {
    if (escolhaAvisada.current === atual) return;
    escolhaAvisada.current = atual;
    bloco.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [atual]);

  const usada = maquinas.find((m) => m.id === escolha);
  // Só um botão, fechado por padrão, como se fosse máquina nova (gestor, 24/12).
  const [aberta, setAberta] = useState(false);
  const [filtro, setFiltro] = useState("");
  // Modelo que está no cadastro agora: o botão avisa quantas dele o cliente já trouxe (gestor, 24/12:
  // escolhia o modelo e nada na tela dizia que já houve outras).
  const [modeloNaTela, setModeloNaTela] = useState("");
  useEffect(() => {
    // No quadro seguinte: o modelo escolhido na tabela do Bling já está no campo.
    const ler = () => requestAnimationFrame(() => setModeloNaTela(modeloSemTensao(bloco.current?.querySelector<HTMLInputElement>('input[name="modelo"]')?.value ?? "")));
    // "✕ Trocar máquina" no cartão da máquina: os dados não são mais os da OS do Bling.
    const aoServico = (e: Event) => { if ((e as CustomEvent<number | null>).detail === null) setDaOs(null); ler(); };
    const el = bloco.current;
    el?.addEventListener("input", ler);
    el?.addEventListener("change", ler);
    window.addEventListener(EVENTO_SERVICO, aoServico);
    return () => { el?.removeEventListener("input", ler); el?.removeEventListener("change", ler); window.removeEventListener(EVENTO_SERVICO, aoServico); };
  }, []);
  const doModelo = modeloNaTela.length > 2 ? filtrarMaquinas(anteriores, textoDaBusca, modeloNaTela).length : 0;
  const avisar = doModelo > 0 && !usada && !daOs;
  const mostradas = filtro.trim() ? filtrarMaquinas(anteriores, textoDaBusca, filtro) : anteriores;
  /** Com um modelo já digitado no cadastro, a relação abre só com as máquinas dele. */
  function abrir() {
    setFiltro(doModelo > 0 ? modeloNaTela : "");
    setAberta(true);
  }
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
  function ver({ maquina: m, entradas: vezes }: Unidade<MaquinaDoCliente | MaquinaDaOs>) {
    setAberta(false);
    const detail: VerMaquina = { id: m.id, nome: [nomeDe(m), tensaoVisivel(m), serieVisivel(m)].filter(Boolean).join(" · "), osBling: vezes.map((e) => e.blingId).filter(Boolean) };
    const ninguemMostrou = window.dispatchEvent(new CustomEvent(EVENTO_VER_MAQUINA, { detail, cancelable: true }));
    if (ninguemMostrou) usar(m.id);
  }

  return (
    <section className="cartao passo" data-teste="passo-maquina" ref={bloco}>
      <div className="topo-maquina">
        <h2 className="sec-maquina"><span className="n">2</span>Máquina</h2>
        {anteriores.length > 0 && (
          <div className="maquinas-anteriores" ref={relacao}>
            <button type="button" className={avisar ? "secundario tem-do-modelo" : "secundario"} data-teste="maquinas-anteriores" aria-expanded={aberta} onClick={() => (aberta ? setAberta(false) : abrir())}>
              Máquinas anteriores{avisar && `: ${doModelo} deste modelo`}
            </button>
            {aberta && (
              <div className="relacao">
              {(anteriores.length > LINHAS_SEM_BUSCA || filtro) && (
                <input type="search" data-teste="buscar-anterior" aria-label="Buscar nas máquinas anteriores" placeholder="Buscar: modelo, nº da máquina ou da OS" autoComplete="off" autoFocus
                  value={filtro} onChange={(e) => setFiltro(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
              )}
              <ul data-teste="lista-anteriores">
                {mostradas.length === 0 && <li className="suave pequeno">Nenhuma máquina com essa busca.</li>}
                {mostradas.map((u) => (
                  <li key={u.ids[0]}>
                    <button type="button" onClick={() => ver(u)}>
                      <span>
                        <strong>{u.maquina.modelo || nomeDe(u.maquina)}</strong>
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
              </div>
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
      {daOs && (
        <p className="maquina-usada pequeno" data-teste="dados-da-os">
          <span>Dados da OS {daOs.maquina.os} do Bling, confira.</span>
          {/* Com serviço do Bling reconhecido, o cartão da máquina já traz o "Trocar máquina". */}
          {!daOs.maquina.servico_bling_id && <button type="button" className="link" onClick={() => escolher("nova", null)}>✕ É outra máquina</button>}
        </p>
      )}
      {!usada && (
        <FormMaquina key={daOs?.maquina.id ?? "nova"} modo="nova" inicial={daOs ? dadosDaOs(daOs.maquina) : undefined} clienteId={clienteId} clienteNome={clienteNome} catalogo={catalogo}
          avisoCatalogo={avisoCatalogo} soCampos estadoExterno={daOs && daOs.estado === estado ? undefined : estado} aoLadoDoModelo={campoNf} />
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
