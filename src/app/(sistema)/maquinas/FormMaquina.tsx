"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { criarMaquina, editarMaquina, type DadosMaquina, type EstadoMaquina } from "./acoes";
import { atualizarCatalogo } from "./acoes-catalogo";
import { MARCAS_COM_TABELA, MARCAS_PRINCIPAIS, marcaPadrao, TENSOES, TIPOS_EQUIPAMENTO, tipoVisivel } from "@/lib/formatos";
import { procurarNoCatalogo, servicosParaOutraMarca, type MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import { reais } from "@/lib/atendimento";

type Props = {
  modo: "nova" | "editar";
  clienteId: string;
  clienteNome: string;
  id?: string;
  inicial?: Partial<DadosMaquina>;
  /** Máquinas da tabela de serviços do Bling (cada uma com o preço de orçamento). */
  catalogo?: MaquinaDoCatalogo[];
  avisoCatalogo?: string;
  /** "atendimento": o formulário está na tela de atendimento. */
  voltar?: string;
  /** Só os campos, dentro do formulário único da tela de atendimento (sem botão próprio). */
  soCampos?: boolean;
  estadoExterno?: EstadoMaquina;
  /** Campo mostrado ao lado do Modelo (na entrada: Nº da NF / remessa). */
  aoLadoDoModelo?: React.ReactNode;
};

/** Avisa o formulário do atendimento qual serviço do Bling a máquina escolhida usa. */
export const EVENTO_SERVICO = "bsh:servico-da-maquina";
/** Marca da máquina da entrada (para o atendimento mostrar só a garantia daquela marca). */
export const EVENTO_MARCA = "bsh:marca-da-maquina";
/** "É a mesma?" na entrada: usa a máquina já cadastrada sem sair do Atendimento (Marcus, 16/12). */
export const EVENTO_USAR_MAQUINA = "bsh:usar-maquina";

export default function FormMaquina({ modo, clienteId, clienteNome, id, inicial, catalogo = [], avisoCatalogo, voltar, soCampos, estadoExterno, aoLadoDoModelo }: Props) {
  const [estadoProprio, acao, enviando] = useActionState<EstadoMaquina, FormData>(
    modo === "nova" ? criarMaquina : editarMaquina,
    {},
  );
  const estado = soCampos ? (estadoExterno ?? {}) : estadoProprio;
  const lidos = { ...inicial, ...estado.valores };
  const v = { ...lidos, marca: lidos.marca ? marcaPadrao(lidos.marca) : lidos.marca };
  const marcaInicial = v.marca ? (MARCAS_PRINCIPAIS.includes(v.marca) ? v.marca : "outra") : "";
  const [marca, setMarca] = useState(marcaInicial);
  const [marcaOutra, setMarcaOutra] = useState(marcaInicial === "outra" ? (v.marca ?? "") : "");
  const [modelo, setModelo] = useState(v.modelo ?? "");
  const [tipo, setTipo] = useState(v.tipo ?? "");
  const [escolhido, setEscolhido] = useState<MaquinaDoCatalogo | null>(
    catalogo.find((c) => c.servicoId === v.servico_bling_id) ?? null,
  );
  // O atendente digita o modelo e a lista mostra o que já está na tabela de serviços do Bling.
  const [lista, setLista] = useState(catalogo);
  const [avisoLista, setAvisoLista] = useState(avisoCatalogo ?? "");
  const [atualizando, iniciarAtualizacao] = useTransition();
  const [atualizadoAgora, setAtualizadoAgora] = useState(false);
  const ultimaAtualizacao = useRef(0);
  const termo = modelo.trim();
  // Skil, DeWalt e OUTRA quase não têm serviço por modelo no Bling: se não achar, escolhe pelo tipo.
  const semTabela = marca !== "" && !MARCAS_COM_TABELA.includes(marca);
  // Nelas, a busca do modelo só olha os serviços sem marca e os da própria marca (OUTRA: das que não têm botão).
  const listaBusca = semTabela ? lista.filter((c) => !c.marca || (marca === "outra" ? !MARCAS_PRINCIPAIS.includes(c.marca) : c.marca === marca)) : lista;
  const achados = !escolhido && termo.length >= 2 ? procurarNoCatalogo(listaBusca, termo) : [];
  const semAchados = !escolhido && !semTabela && lista.length > 0 && termo.length >= 3 && achados.length === 0;
  // Máquina de outra marca (gestor, 21/12): fluxo único e de cima para baixo:
  // toca OUTRA → digita a marca → toca o serviço base (define o valor) → digita o modelo.
  const [tipoBase, setTipoBase] = useState("");
  const bases = !escolhido && semTabela ? servicosParaOutraMarca(lista, tipoBase) : [];

  function atualizarLista() {
    ultimaAtualizacao.current = Date.now();
    iniciarAtualizacao(async () => {
      const r = await atualizarCatalogo();
      if (r.catalogo.length) setLista(r.catalogo);
      setAvisoLista(r.aviso ?? "");
      setAtualizadoAgora(true);
    });
  }

  // Modelo que não está na lista: busca de novo no Bling sozinho (pode ter
  // acabado de ser cadastrado lá), no máximo uma vez a cada 30 segundos.
  useEffect(() => {
    if (!semAchados || Date.now() - ultimaAtualizacao.current < 30000) return;
    const t = setTimeout(atualizarLista, 1200);
    return () => clearTimeout(t);
  }, [semAchados, termo]);

  function avisarServico(servicoId: number | null) {
    if (soCampos) window.dispatchEvent(new CustomEvent(EVENTO_SERVICO, { detail: servicoId }));
  }

  function escolher(c: MaquinaDoCatalogo, comoBase = false) {
    setEscolhido(c);
    avisarServico(c.servicoId);
    if (c.marca) {
      if (MARCAS_PRINCIPAIS.includes(c.marca)) setMarca(c.marca);
      else { setMarca("outra"); setMarcaOutra(c.marca); }
    }
    // Serviço base de outra marca: o modelo é o da máquina do cliente, não o do serviço.
    // Fica o que já foi digitado (o modelo que não estava na tabela).
    const baseOutraMarca = !c.marca && (c.generico || comoBase || semTabela);
    setModelo(baseOutraMarca ? modelo.trim() : c.modelo);
    // "OUTRAS MAQUINAS" não diz a função: fica para digitar (opcional).
    if (c.tipo && !/^outras?\b/i.test(c.tipo)) setTipo(c.tipo);
    requestAnimationFrame(() => {
      if (c.marca) return;
      const nomeMarca = document.querySelector('input[name="marca_outra"]') as HTMLInputElement | null;
      if (nomeMarca && !nomeMarca.value.trim()) nomeMarca.focus();
      else (document.getElementById("modelo") as HTMLInputElement | null)?.focus();
    });
  }

  function escolherMarca(m: string) {
    setMarca(m);
    // Serviço sem marca com modelo de referência (ex.: "MARTELOS 2-4 KG 1859"): Bosch/Makita
    // usa o modelo do serviço; outra marca digita o modelo da máquina.
    if (escolhido && !escolhido.marca && !escolhido.generico) {
      const comTabela = MARCAS_COM_TABELA.includes(m);
      if (!comTabela && modelo === escolhido.modelo) setModelo("");
      if (comTabela && !modelo.trim()) setModelo(escolhido.modelo);
    }
  }

  function trocarMaquina() {
    setEscolhido(null);
    avisarServico(null);
    setModelo("");
    setTipo("");
    setMarca("");
    setMarcaOutra("");
    setTipoBase("");
    // Tensão e série são da máquina errada: limpa também (a NF / remessa fica).
    document.querySelectorAll<HTMLInputElement>('input[name="tensao"]').forEach((i) => { i.checked = false; });
    const serie = document.getElementById("numero_serie") as HTMLInputElement | null;
    if (serie) serie.value = "";
    requestAnimationFrame(() => (document.getElementById("modelo") as HTMLInputElement | null)?.focus());
  }

  const marcaFinal = marca === "outra" ? marcaOutra : marca;
  useEffect(() => {
    if (soCampos) window.dispatchEvent(new CustomEvent(EVENTO_MARCA, { detail: marcaFinal }));
  }, [soCampos, marcaFinal]);
  const doCatalogo = Boolean(escolhido);
  // Decide pelo serviço escolhido, não pelo que já foi digitado: antes, a 1ª letra da
  // marca escondia o campo e a marca ficava com uma letra só ("Informe a marca.").
  const pedirMarca = !escolhido || !escolhido.marca;
  const pedirModelo = !escolhido || !escolhido.modelo || !escolhido.marca;

  // Função da máquina (gestor, 07/12): vem sozinha do serviço do Bling; só se digita,
  // opcional, quando a máquina não está na tabela. Com máquina da tabela, fica na
  // mesma linha do Nº da NF (função à esquerda, nota à direita — gestor, 08/12).
  const campoFuncao = (
        <div>
          <span className="rotulo">Função da máquina</span>
          {doCatalogo && tipo.trim().length >= 2 ? (
            <>
              <input type="hidden" name="tipo" value={tipo} />
              <p className="funcao-auto" data-teste="funcao-maquina">{tipo} <span className="suave pequeno">(do cadastro no Bling)</span></p>
            </>
          ) : (
            <>
              <input id="tipo" name="tipo" aria-label="Função da máquina" maxLength={80} list="funcoes-maquina" value={tipoVisivel(tipo)}
                onChange={(e) => setTipo(e.target.value)} placeholder="Ex.: martelete (opcional)" autoComplete="off" />
              <datalist id="funcoes-maquina">
                {TIPOS_EQUIPAMENTO.map((t) => <option key={t} value={t} />)}
              </datalist>
            </>
          )}
        </div>
  );

  // Série na mesma linha do Nº da NF (gestor, 08/12).
  const campoSerie = (
    <div>
      <label htmlFor="numero_serie">Nº de série / identificação</label>
      <input id="numero_serie" name="numero_serie" maxLength={80} defaultValue={v.numero_serie}
        placeholder="Se não der para ler, em branco" autoComplete="off" />
    </div>
  );

  // Código da plaqueta (gestor, 15/12): opcional; liga a máquina à versão certa da biblioteca técnica.
  const campoCodigo = (
    <div>
      <label htmlFor="codigo_produto">Código da máquina (plaqueta)</label>
      <input id="codigo_produto" name="codigo_produto" maxLength={40} defaultValue={v.codigo_produto ?? ""}
        placeholder="Ex.: 3 601 C77 5D0 (opcional)" autoComplete="off" data-teste="codigo-produto" />
    </div>
  );

  // key: remonta o formulário a cada resposta, para os campos voltarem
  // com o que foi digitado (o React limpa o formulário depois da ação).
  const Caixa = soCampos ? "div" : "form";
  return (
    <Caixa {...(soCampos ? { "data-teste": "campos-maquina" } : { action: acao })} key={JSON.stringify(estado)}>
      {!soCampos && <input type="hidden" name="cliente_id" value={clienteId} />}
      {id && <input type="hidden" name="id" value={id} />}
      {voltar && <input type="hidden" name="voltar" value={voltar} />}
      <input type="hidden" name={soCampos ? "maquina_servico_bling_id" : "servico_bling_id"} value={escolhido?.servicoId ?? ""} />

      {escolhido ? (
        <div className="maquina-escolhida" data-teste="servico-da-maquina">
          {escolhido.marca
            ? <><strong>{marcaFinal} {modelo}</strong>{tipo ? ` · ${tipo}` : ""}</>
            : <><strong>Serviço base: {escolhido.tipo || "Máquina"}{escolhido.modelo ? ` (ref. ${escolhido.modelo})` : ""}</strong>{marcaFinal || modelo ? ` · ${[marca === "outra" ? marcaOutra : marca, modelo].filter(Boolean).join(" ")}` : ""}</>}
          {" "}· orçamento <strong>{reais(escolhido.preco)}</strong>
          <span className="pequeno suave"> ({escolhido.nomeServico})</span>
          {/* Errou a máquina? Um clique limpa tudo e volta ao Modelo vazio (gestor, 08/12). */}
          <button type="button" className="secundario trocar-maquina" onClick={trocarMaquina} data-teste="trocar-maquina">✕ Trocar máquina</button>
        </div>
      ) : null}
      {/* Máquina escolhida na tabela do Bling: marca, modelo e tipo já vêm dela. Só pede o que faltar. */}
      {pedirMarca ? (
        <>
      <label>Marca *</label>
        <div className="botoes-marca">
          {MARCAS_PRINCIPAIS.map((m) => (
            <label key={m} className={`marca-${m.toLowerCase()}`}>
              <input type="radio" name="marca" value={m} required checked={marca === m} onChange={() => escolherMarca(m)} /> {m.toUpperCase()}
            </label>
          ))}
          <label className="marca-outra">
            <input type="radio" name="marca" value="outra" checked={marca === "outra"} onChange={() => escolherMarca("outra")} /> OUTRA
          </label>
        </div>
        {marca === "outra" && (
          <input name="marca_outra" aria-label="Nome da marca" placeholder="Nome da marca (ex.: Vonder, Stanley)" required minLength={2} maxLength={60}
            value={marcaOutra} onChange={(e) => setMarcaOutra(e.target.value)} style={{ marginTop: "0.4rem" }} />
        )}
        {semTabela && !escolhido && (
          <div className="modelo-com-lista bases-outra-marca" data-teste="bases-outra-marca" style={{ marginTop: "0.4rem" }}>
            <label htmlFor="tipo_base">Tipo da máquina * <span className="pequeno suave">(define o valor do serviço)</span></label>
            <input id="tipo_base" value={tipoBase} onChange={(e) => setTipoBase(e.target.value)} autoComplete="off"
              placeholder="Digite: martelete, serra mármore, tico tico…" role="combobox" aria-expanded={bases.length > 0} aria-controls="achados-base" />
            {bases.length > 0 && (
              <ul className="lista-catalogo" id="achados-base" data-teste="achados-base">
                {bases.map((c) => (
                  <li key={c.servicoId}>
                    <button type="button" className="secundario" onClick={() => escolher(c, true)} title={c.nomeServico}>
                      <strong>{c.tipo || c.modelo || "Máquina"}</strong> · {reais(c.preco)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {tipoBase.trim().length >= 3 && bases.length === 0 && (
              <p className="pequeno suave">Nenhum serviço desse tipo. Tente outra palavra ou digite &quot;outras&quot; (Outras máquinas).</p>
            )}
          </div>
        )}
        </>
      ) : (
        <>
          <input type="hidden" name="marca" value={marca} />
          {marca === "outra" && <input type="hidden" name="marca_outra" value={marcaOutra} />}
        </>
      )}

      {escolhido && <div className={`linha-modelo linha-funcao${aoLadoDoModelo ? " tres" : ""}`}>{campoFuncao}{aoLadoDoModelo}{aoLadoDoModelo && campoSerie}</div>}
      {escolhido ? null : (
        <div className={`linha-modelo${aoLadoDoModelo ? " tres" : ""}`}>
        <div className="modelo-com-lista" data-teste="catalogo-maquinas">
          <label htmlFor="modelo">Modelo *</label>
          <input id="modelo" name="modelo" required maxLength={120} value={modelo} onChange={(e) => setModelo(e.target.value)}
            placeholder={semTabela ? "Modelo da máquina do cliente" : "Digite o modelo. Ex.: HR2470, GSB 13"} autoComplete="off" role="combobox"
            aria-expanded={achados.length > 0} aria-controls="achados-catalogo" />
          {achados.length > 0 && (
            <ul className="lista-catalogo" id="achados-catalogo" data-teste="achados-catalogo">
              {achados.map((c) => (
                <li key={c.servicoId}>
                  <button type="button" className="secundario" onClick={() => escolher(c)}>
                    {c.marca
                      ? <><strong>{c.marca} {c.modelo}</strong>{c.tipo ? ` · ${c.tipo}` : ""}</>
                      : <><strong>Base outra marca: {c.tipo || "Máquina"}</strong>{c.modelo ? ` (ref. ${c.modelo})` : ""}</>}
                    {" "}· {reais(c.preco)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {semAchados && (
            <p className="pequeno suave" data-teste="modelo-fora-da-lista">
              {atualizando
                ? "Procurando no Bling…"
                : <>Não está na tabela de serviços do Bling{atualizadoAgora ? " (lista atualizada agora)" : ""}. Se acabou de cadastrar lá,{" "}
                    <button type="button" className="link" onClick={atualizarLista} data-teste="atualizar-catalogo">buscar de novo no Bling</button>.
                    {" "}Se for de outra marca, toque em OUTRA acima.</>}
            </p>
          )}
        </div>
          {aoLadoDoModelo}
          {aoLadoDoModelo && campoSerie}
        </div>
      )}
      {avisoLista && <p className="pequeno suave">{avisoLista}</p>}

      <div className="campos-2">
        {!escolhido ? null : pedirModelo ? (
          <div>
            <label htmlFor="modelo">Modelo *</label>
            <input id="modelo" name="modelo" required maxLength={120} value={modelo} onChange={(e) => setModelo(e.target.value)}
              placeholder={escolhido.marca ? "Ex.: GSB 13 RE" : "Modelo da máquina do cliente"} autoComplete="off" />
          </div>
        ) : (
          <input type="hidden" name="modelo" value={modelo} />
        )}
        <div>
          <span className="rotulo">Tensão *</span>
          <div className="opcoes" role="radiogroup" aria-label="Tensão">
            {TENSOES.map((t) => (
              <label key={t.valor}>
                <input type="radio" name="tensao" value={t.valor} required defaultChecked={v.tensao === t.valor} /> {t.rotulo}
              </label>
            ))}
          </div>
        </div>
        {!aoLadoDoModelo && campoSerie}
        {!escolhido && campoFuncao}
        {campoCodigo}
      </div>

      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}

      {estado.outroDono && (
        <div className="alerta-escolha" role="alert">
          <strong>Máquina registrada para outro cliente.</strong>{" "}
          {estado.outroDono.marca} {estado.outroDono.modelo}, série {estado.outroDono.numero_serie}, está com{" "}
          <Link href={`/clientes/${estado.outroDono.cliente_id}`}>{estado.outroDono.cliente_nome ?? "outro cliente"}</Link>.
          Se a máquina mudou de dono e agora é de <strong>{clienteNome}</strong>, escreva o motivo e confirme. Se a série foi digitada errada, corrija acima.
          <input type="hidden" name="confirmou_troca" value="sim" />
          <label htmlFor="motivo_troca">Motivo da troca de dono</label>
          <textarea id="motivo_troca" name="motivo_troca" maxLength={300} placeholder="Ex.: cliente comprou a máquina de segunda mão" />
        </div>
      )}

      {estado.possivelMesma && (
        <div className="alerta-escolha" role="alert">
          <strong>Este cliente já tem máquina igual sem série.</strong> É a mesma?
          <ul className="lista-simples">
            {estado.possivelMesma.map((m) => (
              <li key={m.id}>
                {m.marca} {m.modelo} · {m.codigo} ·{" "}
                {soCampos ? (
                  <button type="button" className="secundario pequeno" data-teste="usar-maquina-existente"
                    onClick={() => window.dispatchEvent(new CustomEvent(EVENTO_USAR_MAQUINA, { detail: m.id }))}>Sim, é esta: usar</button>
                ) : (
                  <Link href={`/maquinas/${m.id}`}>Sim, é esta</Link>
                )}
              </li>
            ))}
          </ul>
          <input type="hidden" name="confirmou_outra" value="sim" />
          <p className="pequeno">{soCampos ? "Se for outra máquina, é só salvar de novo." : <>Se for outra máquina, clique em &quot;É outra máquina: cadastrar&quot;.</>}</p>
        </div>
      )}

      {!soCampos && <div className="acoes">
        {modo === "nova" ? (
          <>
            {/* A máquina é sempre de um cliente e entra para ser atendida: um botão só. */}
            <input type="hidden" name="depois" value="atendimento" />
            <button type="submit" disabled={enviando} data-teste="cadastrar-e-abrir">
              {enviando
                ? "Salvando…"
                : estado.outroDono
                  ? "Confirmar troca de dono e abrir atendimento"
                  : estado.possivelMesma
                    ? "É outra máquina: cadastrar e abrir atendimento"
                    : "Cadastrar máquina e abrir atendimento"}
            </button>
          </>
        ) : (
          <>
            <button type="submit" disabled={enviando}>{enviando ? "Salvando…" : "Salvar"}</button>
            <Link className="botao secundario" href={`/maquinas/${id}`}>Cancelar</Link>
          </>
        )}
      </div>}
    </Caixa>
  );
}
