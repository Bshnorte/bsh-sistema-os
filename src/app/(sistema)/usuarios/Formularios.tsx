"use client";

import { useActionState } from "react";
import { criarUsuario, definirSenhaNova, type EstadoForm } from "./acoes";

export function FormNovoUsuario() {
  const [estado, acao, enviando] = useActionState<EstadoForm, FormData>(criarUsuario, {});
  return (
    <form action={acao} key={estado.ok ?? "novo"}>
      <label htmlFor="nome">Nome</label>
      <input id="nome" name="nome" required minLength={2} maxLength={120} autoComplete="off" />
      <label htmlFor="email-novo">E-mail</label>
      <input id="email-novo" name="email" type="email" required autoComplete="off" />
      <span className="rotulo">Perfil</span>
      <div className="opcoes">
        <label><input type="radio" name="perfil" value="vendedor" defaultChecked /> Vendedor</label>
        <label><input type="radio" name="perfil" value="gestor" /> Gestor</label>
      </div>
      <label htmlFor="senha-nova">Senha provisória (mínimo 8)</label>
      <input id="senha-nova" name="senha" type="text" required minLength={8} autoComplete="new-password" />
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}
      {estado.ok && <p className="mensagem ok" role="status">{estado.ok}</p>}
      <div className="acoes">
        <button type="submit" disabled={enviando}>{enviando ? "Criando…" : "Criar acesso"}</button>
      </div>
    </form>
  );
}

export function FormSenhaNova({ id }: { id: string }) {
  const [estado, acao, enviando] = useActionState<EstadoForm, FormData>(definirSenhaNova, {});
  return (
    <details>
      <summary className="pequeno">Senha nova</summary>
      <form action={acao} style={{ display: "block", marginTop: "0.4rem" }}>
        <input type="hidden" name="id" value={id} />
        <input name="senha" type="text" required minLength={8} placeholder="mínimo 8" aria-label="Senha provisória" autoComplete="new-password" />
        <button type="submit" className="pequeno" disabled={enviando} style={{ marginTop: "0.4rem" }}>Definir</button>
        {estado.erro && <p className="mensagem erro pequeno">{estado.erro}</p>}
        {estado.ok && <p className="mensagem ok pequeno">{estado.ok}</p>}
      </form>
    </details>
  );
}
