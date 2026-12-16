"use client";

import { useActionState } from "react";
import { criarUsuario, definirSenhaNova, type EstadoForm } from "./acoes";

export function FormNovoUsuario({ senhaSugerida }: { senhaSugerida: string }) {
  const [estado, acao, enviando] = useActionState<EstadoForm, FormData>(criarUsuario, {});
  const v = estado.valores;
  // key: depois de cada resposta o formulário volta com o que foi digitado
  // (num erro) ou limpo (depois de criar).
  return (
    <form action={acao} key={JSON.stringify(estado)}>
      {estado.criado && (
        <div className="mensagem ok" role="status" data-teste="acesso-criado">
          <strong>{estado.ok}</strong> Passe para {estado.criado.nome} (pessoalmente ou no WhatsApp):<br />
          Endereço: <strong>{typeof window === "undefined" ? "" : window.location.origin}</strong><br />
          E-mail: <strong>{estado.criado.email}</strong> · Senha provisória: <strong>{estado.criado.senha}</strong><br />
          <span className="pequeno">Depois de entrar, a pessoa troca a senha em &quot;Minha conta&quot;.</span>
        </div>
      )}
      <div className="campos-2">
        <div>
          <label htmlFor="nome">Nome</label>
          <input id="nome" name="nome" required minLength={2} maxLength={120} autoComplete="off" defaultValue={v?.nome} placeholder="Ex.: João Silva" />
        </div>
        <div>
          <label htmlFor="email-novo">E-mail (é o login)</label>
          <input id="email-novo" name="email" type="email" required autoComplete="off" defaultValue={v?.email} placeholder="Ex.: joao@bshnorte.com" />
        </div>
      </div>
      <span className="rotulo">Perfil</span>
      <div className="opcoes">
        <label><input type="radio" name="perfil" value="vendedor" defaultChecked={(v?.perfil ?? "vendedor") === "vendedor"} /> Vendedor</label>
        <label><input type="radio" name="perfil" value="pcp" defaultChecked={v?.perfil === "pcp"} /> PCP (só Chavinha, sem valores)</label>
        <label><input type="radio" name="perfil" value="gestor" defaultChecked={v?.perfil === "gestor"} /> Gestor</label>
      </div>
      <label htmlFor="senha-nova">Senha provisória (já sugerida; pode trocar)</label>
      <input id="senha-nova" name="senha" type="text" required minLength={8} autoComplete="new-password" defaultValue={v?.senha ?? senhaSugerida} />
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}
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
