"use client";
import { TENSOES, tipoVisivel } from "@/lib/formatos";
import CampoNotaFiscal from "./CampoNotaFiscal";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import FormMaquina, { EVENTO_MARCA, EVENTO_SERVICO, EVENTO_USAR_MAQUINA } from "../maquinas/FormMaquina";
import type { EstadoMaquina } from "../maquinas/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { LINHAS_RECOLHIDA, agruparTrazidas, linhaTem, linhasVisiveis, type EntradaDaMaquina, type OsConcluida, type Unidade } from "@/lib/maquinas-ja-trouxe";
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
  /** OS do sistema das máquinas deste cliente (quantas vezes trouxe). */
  entradas?: EntradaDaMaquina[];
  /** OS concluídas no Bling nos últimos 90 dias (garantia do serviço). */
  concluidas?: OsConcluida[];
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

  // Coluna lateral (ao lado do histórico); sem ela (tela estreita, cliente novo), a lista fica aqui mesmo.
  const [lateral, setLateral] = useState<HTMLElement | null>(null);
  // O lugar da coluna só existe no navegador, depois de montar, e aparece quando o cliente é
  // escolhido na busca (a tela continua a mesma): procura de novo a cada cliente.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setLateral(document.getElementById("maquinas-ja-trouxe")); }, [clienteId, maquinas]);
  const usada = maquinas.find((m) => m.id === escolha);
  // Recolhida por padrão (gestor, 24/12): o foco é o cadastro. Vale por cliente: outro cliente começa recolhida.
  const [abertaPara, setAbertaPara] = useState<string | null>(null);
  const aberta = abertaPara === clienteId;
  const linhas = useMemo(() => agruparTrazidas(maquinas, entradas, concluidas, hojeManaus()), [maquinas, entradas, concluidas]);
  const visiveis = linhasVisiveis(linhas, aberta, escolha);
  // Entradas do mesmo modelo sem série: a linha abre para mostrar cada uma (gestor, 24/12).
  const [grupoAberto, setGrupoAberto] = useState<string | null>(null);

  function opcao(u: Unidade<MaquinaDoCliente>, dentroDoGrupo: boolean) {
    // A máquina marcada (ficha, "É a mesma?") representa a linha dela; senão, a trazida por último.
    const m = (u.ids.includes(escolha) && usada) || u.maquina;
    const ultima = u.entradas[0];
    return (
      <label key={u.ids[0]} className={`item-ja-trouxe${escolha === m.id ? " marcado" : ""}${u.garantia ? " na-garantia-servico" : ""}`}>
        <input type="radio" name="maquina_id" form="form-entrada" value={m.id} required checked={escolha === m.id} data-modelo={m.modelo} data-tipo={m.tipo ?? ""} data-tensao={m.tensao ?? ""} data-serie={m.sem_serie ? "" : m.numero_serie ?? ""} data-marca={m.marca} data-codigo={m.codigo_produto ?? ""} data-versao={m.biblioteca_versao_id ?? ""}
          onChange={() => escolher(m.id, m.servico_bling_id)} />
        <span>
          {dentroDoGrupo
            ? <strong>{ultima.os ? `OS ${ultima.os}` : "Sem OS"}</strong>
            : <strong>{m.marca} {m.modelo}</strong>}
          <span className="suave pequeno">
            {!dentroDoGrupo && tensaoVisivel(m) && ` · ${tensaoVisivel(m)}`}
            {!dentroDoGrupo && !m.sem_serie && m.numero_serie && ` · série ${m.numero_serie}`}
            {!dentroDoGrupo && !u.garantia && ultima.os && ` · OS ${ultima.os}`}
            {!u.garantia && ultima.data && ` · ${dentroDoGrupo ? (ultima.os ? "entrou " : "cadastrada ") : ""}${diaCurto(ultima.data)}`}
            {u.vezes > 1 && ` · trouxe ${u.vezes}x`}
          </span>
          {u.garantia && (
            <span className="garantia-servico" data-teste="garantia-servico">
              ↩ garantia do serviço até {diaCurto(u.garantia.ate)} · OS {u.garantia.numero}
            </span>
          )}
          {!u.garantia && u.parecida && !dentroDoGrupo && avisoParecida(u.parecida)}
        </span>
      </label>
    );
  }
  const avisoParecida = (p: { numero: string; conclusao: string }) => (
    <span className="os-parecida" data-teste="os-parecida">OS {p.numero} ({diaCurto(p.conclusao)}), mesmo modelo: confira</span>
  );
  const total = linhas.reduce((n, l) => n + l.unidades.length, 0);

  const listaJaTrouxe = (
    <section className="ja-trouxe" data-teste="ja-trouxe">
      <h2>Máquinas que já trouxe ({total})</h2>
      <p className="suave pequeno">Toque para usar neste atendimento.</p>
      <div role="radiogroup" aria-label="Máquinas que o cliente já trouxe">
        {visiveis.map((l) => {
          if (l.unidades.length === 1) return opcao(l.unidades[0], false);
          const m = l.unidades[0].maquina;
          const expandido = grupoAberto === l.chave || linhaTem(l, escolha);
          const datas = l.unidades.map((u) => u.entradas[0].data).filter(Boolean).map((d) => diaCurto(d));
          return (
            <div key={l.chave} className="grupo-ja-trouxe" data-teste="grupo-ja-trouxe">
              <button type="button" className="abrir-grupo" aria-expanded={expandido} onClick={() => setGrupoAberto(expandido ? null : l.chave)}>
                <span>
                  <strong>{m.marca} {m.modelo}</strong>
                  <span className="suave pequeno">{tensaoVisivel(m) && ` · ${tensaoVisivel(m)}`} · {l.unidades.length} entradas{datas.length > 0 && ` (${datas.slice(0, 3).join(", ")}${datas.length > 3 ? "…" : ""})`}</span>
                  <span className="aviso-grupo">pode ser mais de uma máquina</span>
                  {l.unidades[0].parecida && avisoParecida(l.unidades[0].parecida)}
                </span>
                <span aria-hidden>{expandido ? "▴" : "▾"}</span>
              </button>
              {expandido && l.unidades.map((u) => opcao(u, true))}
            </div>
          );
        })}
      </div>
      {linhas.length > LINHAS_RECOLHIDA && (
        <button type="button" className="secundario ver-todas-maquinas" data-teste="ver-todas-maquinas" aria-expanded={aberta}
          onClick={() => setAbertaPara(aberta ? null : clienteId)}>
          {aberta ? "Recolher" : `Ver todas (${total})`}
        </button>
      )}
    </section>
  );

  return (
    <section className="cartao passo" data-teste="passo-maquina">
      <h2 className="sec-maquina"><span className="n">2</span>Máquina</h2>
      {maquinas.length > 0 && (
        <div className="opcoes lista-maquinas" role="radiogroup" aria-label="Máquina">
          <label>
            <input type="radio" name="maquina_id" value="nova" required checked={escolha === "nova"} onChange={() => escolher("nova", null)} />{" "}
            Máquina nova
          </label>
          {usada ? (
            <span className="maquina-usada" data-teste="maquina-usada">
              <strong>{usada.marca} {usada.modelo}</strong>
              <span className="suave">{tipoVisivel(usada.tipo) && ` · ${tipoVisivel(usada.tipo)}`} · {usada.sem_serie ? "sem série" : `série ${usada.numero_serie}`}
                {preco(usada.servico_bling_id) !== undefined && <> · {reais(preco(usada.servico_bling_id)!)}</>}</span>
              <span className="suave pequeno"> (já trouxe antes)</span>
            </span>
          ) : (
            <span className="rotulo-atalho suave pequeno">{lateral ? "Se já trouxe antes, toque na máquina na coluna ao lado." : "Se já trouxe antes, toque na máquina na lista abaixo."}</span>
          )}
        </div>
      )}
      {/* Gestor, 21/12: as máquinas que o cliente já trouxe ficam na coluna lateral; tocar carrega no atendimento. */}
      {maquinas.length > 0 && (lateral ? createPortal(listaJaTrouxe, lateral) : listaJaTrouxe)}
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
