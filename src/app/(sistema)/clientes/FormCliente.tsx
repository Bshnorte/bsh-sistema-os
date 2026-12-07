"use client";

import Link from "next/link";
import { useActionState } from "react";
import { criarCliente, editarCliente, type DadosCliente, type EstadoCliente } from "./acoes";
import { formatarCelular, formatarDocumento } from "@/lib/formatos";

type Props = {
  modo: "novo" | "editar";
  id?: string;
  inicial?: Partial<DadosCliente>;
  /** "atendimento": depois de cadastrar, volta à tela de atendimento. */
  voltar?: string;
  /** Só os campos, dentro do formulário único da tela de atendimento (sem botão próprio). */
  soCampos?: boolean;
  estadoExterno?: EstadoCliente;
};

export default function FormCliente({ modo, id, inicial, voltar, soCampos, estadoExterno }: Props) {
  const [estadoProprio, acao, enviando] = useActionState<EstadoCliente, FormData>(
    modo === "novo" ? criarCliente : editarCliente,
    {},
  );
  const estado = soCampos ? (estadoExterno ?? {}) : estadoProprio;
  const v = { ...inicial, ...estado.valores };
  const temSemelhantes = Boolean(estado.semelhantes && estado.semelhantes.length > 0);
  const linkCliente = (cid: string) => (voltar === "atendimento" ? `/?cliente=${cid}` : `/clientes/${cid}`);

  // key: remonta o formulário a cada resposta, para os campos voltarem
  // com o que foi digitado (o React limpa o formulário depois da ação).
  const Caixa = soCampos ? "div" : "form";
  return (
    <Caixa {...(soCampos ? { "data-teste": "campos-cliente" } : { action: acao })} key={JSON.stringify(estado)}>
      {id && <input type="hidden" name="id" value={id} />}
      {voltar && <input type="hidden" name="voltar" value={voltar} />}

      <div className="campos-2">
        <div>
          <label htmlFor="nome">Nome ou razão social *</label>
          <input id="nome" name="nome" required minLength={2} maxLength={150} defaultValue={v.nome} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="celular">Celular com DDD (WhatsApp) *</label>
          <input id="celular" name="celular" required inputMode="tel" placeholder="(92) 99999-9999"
            defaultValue={v.celular ? formatarCelular(v.celular) : ""} autoComplete="off" />
        </div>
      </div>

      <details open={modo === "editar" || Boolean(v.documento || v.email || v.cep || v.endereco)}>
        <summary>Mais dados (opcionais)</summary>
        <div className="campos-2">
          <div>
            <span className="rotulo">Tipo</span>
            <div className="opcoes">
              <label><input type="radio" name="tipo_pessoa" value="fisica" defaultChecked={(v.tipo_pessoa ?? "fisica") === "fisica"} /> Pessoa física</label>
              <label><input type="radio" name="tipo_pessoa" value="juridica" defaultChecked={v.tipo_pessoa === "juridica"} /> Empresa</label>
            </div>
          </div>
          <div>
            <label htmlFor="documento">CPF ou CNPJ</label>
            <input id="documento" name="documento" inputMode="numeric"
              defaultValue={v.documento ? formatarDocumento(v.documento) : ""} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" defaultValue={v.email} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="cep">CEP</label>
            <input id="cep" name="cep" inputMode="numeric" defaultValue={v.cep} autoComplete="off" />
          </div>
        </div>
        <label htmlFor="endereco">Endereço</label>
        <input id="endereco" name="endereco" maxLength={300} defaultValue={v.endereco} autoComplete="off" />
      </details>

      {estado.erro && (
        <p className="mensagem erro" role="alert">
          {estado.erro}{" "}
          {estado.existente && <Link href={linkCliente(estado.existente.id)}>{voltar === "atendimento" ? "Atender" : "Abrir"} {estado.existente.nome}</Link>}
        </p>
      )}

      {temSemelhantes && (
        <div className="alerta-escolha" role="alert">
          <strong>Encontramos cadastro parecido.</strong> Confira se não é o mesmo cliente antes de salvar.
          <ul className="lista-simples" style={{ marginTop: "0.5rem" }}>
            {estado.semelhantes!.map((s) => (
              <li key={s.id}>
                <strong>{s.nome}</strong> · {formatarCelular(s.celular)}
                {s.documento && <> · {formatarDocumento(s.documento)}</>}{" "}
                <span className="etiqueta">{s.motivo}</span>{" "}
                <Link href={linkCliente(s.id)}>Usar este cliente</Link>
              </li>
            ))}
          </ul>
          <input type="hidden" name="confirmou_outro" value="sim" />
          <label htmlFor="motivo_outro_cliente">É outro cliente? Escreva o motivo</label>
          <textarea id="motivo_outro_cliente" name="motivo_outro_cliente" maxLength={300}
            placeholder="Ex.: mesmo celular, mas é o filho do cliente" />
        </div>
      )}

      {!soCampos && <div className="acoes">
        <button type="submit" disabled={enviando}>
          {enviando ? "Salvando…" : temSemelhantes ? "É outro cliente: cadastrar" : modo === "novo" ? "Cadastrar cliente" : "Salvar"}
        </button>
        {modo === "editar" && id && <Link href={`/clientes/${id}`} className="botao secundario">Cancelar</Link>}
      </div>}
    </Caixa>
  );
}
