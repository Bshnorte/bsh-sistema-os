import Link from "next/link";
import { usuarioAtual, NOME_PERFIL } from "@/lib/usuario";

export default async function Inicio({
  searchParams,
}: {
  searchParams: Promise<{ aviso?: string }>;
}) {
  const usuario = await usuarioAtual();
  const { aviso } = await searchParams;
  const gestor = usuario.perfil === "gestor";

  return (
    <>
      <h1>Olá, {usuario.nome.split(" ")[0]}</h1>
      <p className="suave">Você entrou como <strong>{NOME_PERFIL[usuario.perfil]}</strong>.</p>
      {aviso === "so-gestor" && (
        <p className="mensagem aviso">Essa tela é só do gestor.</p>
      )}

      <div className="grade" style={{ marginTop: "1rem" }}>
        <div className="cartao">
          <h2>Clientes e máquinas</h2>
          <p className="suave pequeno">Buscar, cadastrar e ver o histórico de clientes e máquinas.</p>
          <Link href="/clientes">Abrir</Link>
        </div>
        <div className="cartao futuro">
          <h2>Recepção de OS</h2>
          <p className="suave pequeno">Em construção. Chega nos próximos pedaços, cada um com o seu OK.</p>
        </div>
        <div className="cartao futuro">
          <h2>Lista do dia</h2>
          <p className="suave pequeno">Em construção (pedaço 6).</p>
        </div>
        {gestor && (
          <div className="cartao">
            <h2>Usuários</h2>
            <p className="suave pequeno">Criar acessos, mudar perfil, desativar e dar senha nova.</p>
            <Link href="/usuarios">Abrir</Link>
          </div>
        )}
        {gestor && (
          <div className="cartao">
            <h2>Diagnóstico</h2>
            <p className="suave pequeno">Confere se o sistema está ligado ao banco e às chaves.</p>
            <Link href="/diagnostico">Abrir</Link>
          </div>
        )}
        <div className="cartao">
          <h2>Minha conta</h2>
          <p className="suave pequeno">Trocar a sua senha.</p>
          <Link href="/conta">Abrir</Link>
        </div>
      </div>
    </>
  );
}
