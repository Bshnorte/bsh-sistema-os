"use client";

import { useActionState } from "react";
import { trocarMeuNome, trocarMinhaSenha, type EstadoSenha } from "./acoes";

export default function FormSenha() {
  const [estado, acao, enviando] = useActionState<EstadoSenha, FormData>(trocarMinhaSenha, {});
  return (
    <form action={acao} key={estado.ok ?? "senha"}>
      <label htmlFor="atual">Senha atual</label>
      <input id="atual" name="atual" type="password" required autoComplete="current-password" />
      <label htmlFor="nova">Senha nova (mínimo 8)</label>
      <input id="nova" name="nova" type="password" required minLength={8} autoComplete="new-password" />
      <label htmlFor="repetir">Repita a senha nova</label>
      <input id="repetir" name="repetir" type="password" required minLength={8} autoComplete="new-password" />
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}
      {estado.ok && <p className="mensagem ok" role="status">{estado.ok}</p>}
      <div className="acoes">
        <button type="submit" disabled={enviando}>{enviando ? "Trocando…" : "Trocar senha"}</button>
      </div>
    </form>
  );
}

export function FormNome({ nomeAtual }: { nomeAtual: string }) {
  const [estado, acao, enviando] = useActionState<EstadoSenha, FormData>(trocarMeuNome, {});
  return (
    <form action={acao}>
      <label htmlFor="meu-nome">Nome que aparece no sistema</label>
      <input id="meu-nome" name="nome" required minLength={2} maxLength={120} defaultValue={nomeAtual} />
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}
      {estado.ok && <p className="mensagem ok" role="status">{estado.ok}</p>}
      <div className="acoes">
        <button type="submit" disabled={enviando}>{enviando ? "Salvando…" : "Salvar nome"}</button>
      </div>
    </form>
  );
}
