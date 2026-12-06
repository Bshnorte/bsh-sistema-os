import { usuarioAtual, NOME_PERFIL } from "@/lib/usuario";
import FormSenha, { FormNome } from "./FormSenha";

export default async function MinhaConta() {
  const eu = await usuarioAtual();
  return (
    <>
      <h1>Minha conta</h1>
      <div className="cartao">
        <p><strong>{eu.nome}</strong></p>
        <p className="suave">{eu.email} · {NOME_PERFIL[eu.perfil]}</p>
        <FormNome nomeAtual={eu.nome} />
      </div>
      <div className="cartao">
        <h2>Trocar senha</h2>
        <FormSenha />
      </div>
    </>
  );
}
