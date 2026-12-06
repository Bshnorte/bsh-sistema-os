import Link from "next/link";
import { usuarioAtual, NOME_PERFIL } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { dataHora } from "@/lib/formatos";

export default async function Inicio({
  searchParams,
}: {
  searchParams: Promise<{ aviso?: string }>;
}) {
  const usuario = await usuarioAtual();
  const { aviso } = await searchParams;
  const gestor = usuario.perfil === "gestor";
  const supabase = await clienteDaSessao();
  const { data: abertos } = await supabase
    .from("ordens_servico")
    .select("id, codigo, criado_em")
    .eq("situacao", "rascunho")
    .order("criado_em", { ascending: false })
    .limit(10);
  const rascunhos = (abertos ?? []) as { id: string; codigo: string; criado_em: string }[];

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
        <div className="cartao">
          <h2>Recepção de OS</h2>
          <p className="suave pequeno">Busque o cliente, abra a ficha e clique em &quot;Nova OS para esta máquina&quot;.</p>
          {rascunhos.length > 0 && (
            <ul className="lista-simples pequeno">
              {rascunhos.map((r) => (
                <li key={r.id}><Link href={`/atendimentos/${r.id}`}>{r.codigo}</Link> <span className="suave">· rascunho · {dataHora(r.criado_em)}</span></li>
              ))}
            </ul>
          )}
          <Link href="/clientes">Começar pela busca</Link>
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
