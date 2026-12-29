import type { Metadata } from "next";
import "../pcp/oficina.css";
import "./inventario.css";
import type { Painel } from "@/lib/inventario";
import { lerFolhas, lerSessoes, podeInventario, rpc, SemSql } from "@/lib/inventario-servidor";
import { usuarioAtual } from "@/lib/usuario";
import { Inventario } from "./Inventario";

export const metadata: Metadata = { title: "Inventário" };

const Aviso = ({ titulo, texto }: { titulo: string; texto: string }) => (
  <div className="of inv"><div className="of-tit"><h1>Inventário</h1></div><section className="of-cx" data-teste="inv-aviso"><h2>{titulo}</h2><p>{texto}</p></section></div>
);

export default async function PaginaInventario({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const eu = await usuarioAtual();
  if (!(await podeInventario(eu))) return <Aviso titulo="Acesso não liberado" texto="Peça ao gestor para liberar você em Inventário, aba Preparar." />;
  let painel: Painel | null = null;
  try {
    const sessoes = await lerSessoes(), pedida = Number((await searchParams).s);
    const s = sessoes.find((x) => x.id === pedida) ?? sessoes.find((x) => x.status === "aberta" || x.status === "preparando") ?? sessoes.find((x) => x.status === "concluida");
    if (s) { const [p, folhas] = await Promise.all([rpc<Painel>("painel", { p_sessao: s.id }), lerFolhas(s.id)]); painel = { ...p, folhas }; }
  } catch (e) {
    if (!(e instanceof SemSql)) console.error("inventario tela", e instanceof Error ? e.message : e);
    return e instanceof SemSql ? <Aviso titulo="Falta um passo para ligar esta tela" texto="O SQL do inventário (20270104010000) ainda não foi rodado no Supabase. Depois de rodar, atualize esta página." />
      : <Aviso titulo="Não consegui abrir o inventário" texto="O banco não respondeu agora. Atualize a página." />;
  }
  return <Inventario inicial={painel} eu={{ nome: eu.nome, gestor: eu.perfil === "gestor" }} />;
}
