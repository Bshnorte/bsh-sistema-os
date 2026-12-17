"use client";

import { useActionState } from "react";
import { entrar, type EstadoLogin } from "./acoes";

export default function FormLogin({ volta }: { volta?: string }) {
  const [estado, acao, enviando] = useActionState<EstadoLogin, FormData>(entrar, {});
  return (
    <form action={acao}>
      {volta && <input type="hidden" name="volta" value={volta} />}
      <label htmlFor="email">E-mail</label>
      <input id="email" name="email" type="email" autoComplete="username" required defaultValue={estado.email} />
      <label htmlFor="senha">Senha</label>
      <input id="senha" name="senha" type="password" autoComplete="current-password" required />
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}
      <button type="submit" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
