"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { criarMaquina, editarMaquina, type DadosMaquina, type EstadoMaquina } from "./acoes";
import { MARCAS_PRINCIPAIS, TENSOES, TIPOS_EQUIPAMENTO } from "@/lib/formatos";
import { procurarNoCatalogo, type MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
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
};

export default function FormMaquina({ modo, clienteId, clienteNome, id, inicial, catalogo = [], avisoCatalogo, voltar }: Props) {
  const [estado, acao, enviando] = useActionState<EstadoMaquina, FormData>(
    modo === "nova" ? criarMaquina : editarMaquina,
    {},
  );
  const v = { ...inicial, ...estado.valores };
  const marcaInicial = v.marca ? (MARCAS_PRINCIPAIS.includes(v.marca) ? v.marca : "outra") : "";
  const [marca, setMarca] = useState(marcaInicial);
  const [semSerie, setSemSerie] = useState(Boolean(v.sem_serie));
  const [marcaOutra, setMarcaOutra] = useState(marcaInicial === "outra" ? (v.marca ?? "") : "");
  const [modelo, setModelo] = useState(v.modelo ?? "");
  const [tipo, setTipo] = useState(v.tipo ?? "");
  const [escolhido, setEscolhido] = useState<MaquinaDoCatalogo | null>(
    catalogo.find((c) => c.servicoId === v.servico_bling_id) ?? null,
  );
  const [busca, setBusca] = useState("");
  const achados = busca.trim().length >= 2 ? procurarNoCatalogo(catalogo, busca) : [];

  function escolher(c: MaquinaDoCatalogo) {
    setEscolhido(c);
    setBusca("");
    if (c.marca) {
      if (MARCAS_PRINCIPAIS.includes(c.marca)) setMarca(c.marca);
      else { setMarca("outra"); setMarcaOutra(c.marca); }
    }
    setModelo(c.modelo);
    if (c.tipo) setTipo(c.tipo);
  }

  // key: remonta o formulário a cada resposta, para os campos voltarem
  // com o que foi digitado (o React limpa o formulário depois da ação).
  return (
    <form action={acao} key={JSON.stringify(estado)}>
      <input type="hidden" name="cliente_id" value={clienteId} />
      {id && <input type="hidden" name="id" value={id} />}
      {voltar && <input type="hidden" name="voltar" value={voltar} />}
      <input type="hidden" name="servico_bling_id" value={escolhido?.servicoId ?? ""} />

      {catalogo.length > 0 && (
        <div className="catalogo" data-teste="catalogo-maquinas">
          <label htmlFor="busca_catalogo">Procurar a máquina na tabela de serviços do Bling</label>
          <input id="busca_catalogo" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off"
            placeholder="Ex.: GSB 13, martelete, HR2470, serra mármore" />
          {achados.length > 0 && (
            <ul className="lista-catalogo" data-teste="achados-catalogo">
              {achados.map((c) => (
                <li key={c.servicoId}>
                  <button type="button" className="secundario" onClick={() => escolher(c)}>
                    <strong>{c.marca ?? "Marca a escolher"} {c.modelo}</strong>{c.tipo ? ` · ${c.tipo}` : ""} · {reais(c.preco)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {busca.trim().length >= 2 && achados.length === 0 && (
            <p className="pequeno suave">Nada na tabela do Bling. Preencha marca e modelo abaixo.</p>
          )}
          {escolhido && (
            <p className="pequeno escolhido-catalogo" data-teste="servico-da-maquina">
              Serviço do Bling: <strong>{escolhido.nomeServico}</strong> · preço de orçamento <strong>{reais(escolhido.preco)}</strong>.{" "}
              <button type="button" className="link" onClick={() => setEscolhido(null)}>Não é esta</button>
            </p>
          )}
        </div>
      )}
      {avisoCatalogo && <p className="pequeno suave">{avisoCatalogo}</p>}

      <label>Marca *</label>
      <div className="opcoes">
        {MARCAS_PRINCIPAIS.map((m) => (
          <label key={m}>
            <input type="radio" name="marca" value={m} required checked={marca === m} onChange={() => setMarca(m)} /> {m}
          </label>
        ))}
        <label>
          <input type="radio" name="marca" value="outra" checked={marca === "outra"} onChange={() => setMarca("outra")} /> Outra
        </label>
      </div>
      {marca === "outra" && (
        <input name="marca_outra" aria-label="Nome da marca" placeholder="Nome da marca" required minLength={2} maxLength={60}
          value={marcaOutra} onChange={(e) => setMarcaOutra(e.target.value)} style={{ marginTop: "0.4rem" }} />
      )}

      <div className="campos-2">
        <div>
          <label htmlFor="modelo">Modelo *</label>
          <input id="modelo" name="modelo" required maxLength={120} value={modelo} onChange={(e) => setModelo(e.target.value)} placeholder="Ex.: GSB 13 RE" autoComplete="off" />
          <label className="inline"><input type="checkbox" name="modelo_a_conferir" defaultChecked={v.modelo_a_conferir} /> Modelo a conferir</label>
        </div>
        <div>
          <label htmlFor="tipo">Tipo de equipamento *</label>
          <input id="tipo" name="tipo" required minLength={2} maxLength={80} list="tipos-equipamento" value={tipo} onChange={(e) => setTipo(e.target.value)} autoComplete="off" />
          <datalist id="tipos-equipamento">
            {TIPOS_EQUIPAMENTO.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
        <div>
          <label htmlFor="numero_serie">Número de série *</label>
          <input id="numero_serie" name="numero_serie" maxLength={80} required={!semSerie} disabled={semSerie}
            defaultValue={v.numero_serie} autoComplete="off" />
          <label className="inline">
            <input type="checkbox" name="sem_serie" checked={semSerie} onChange={(e) => setSemSerie(e.target.checked)} /> Sem série legível
          </label>
        </div>
        <div>
          <label htmlFor="tensao">Tensão *</label>
          <select id="tensao" name="tensao" required defaultValue={v.tensao ?? ""}>
            <option value="" disabled>Escolha</option>
            {TENSOES.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
          </select>
        </div>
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
                {m.marca} {m.modelo} · {m.codigo} · <Link href={`/maquinas/${m.id}`}>Sim, é esta</Link>
              </li>
            ))}
          </ul>
          <input type="hidden" name="confirmou_outra" value="sim" />
          <p className="pequeno">Se for outra máquina, clique em &quot;É outra máquina: cadastrar&quot;.</p>
        </div>
      )}

      <div className="acoes">
        {modo === "nova" && (
          <button type="submit" name="depois" value="atendimento" disabled={enviando} data-teste="cadastrar-e-abrir">
            {enviando ? "Salvando…" : estado.outroDono ? "Confirmar troca e abrir atendimento" : "Cadastrar e abrir atendimento (nova OS)"}
          </button>
        )}
        <button type="submit" className={modo === "nova" ? "secundario" : undefined} disabled={enviando}>
          {enviando
            ? "Salvando…"
            : estado.outroDono
              ? "Confirmar troca de dono"
              : estado.possivelMesma
                ? "É outra máquina: cadastrar"
                : modo === "nova"
                  ? "Só cadastrar a máquina"
                  : "Salvar"}
        </button>
        {voltar !== "atendimento" && (
          <Link className="botao secundario" href={id ? `/maquinas/${id}` : `/clientes/${clienteId}`}>Cancelar</Link>
        )}
      </div>
    </form>
  );
}
