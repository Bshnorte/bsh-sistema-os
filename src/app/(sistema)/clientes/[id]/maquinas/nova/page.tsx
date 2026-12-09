import Link from "next/link";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { carregarCatalogo } from "@/lib/catalogo-servidor";
import FormMaquina from "@/app/(sistema)/maquinas/FormMaquina";

// Cadastro de máquina avulso (apoio). O caminho normal é o Atendimento; a ficha
// do cliente não tem mais o formulário (gestor, 09/12: ficha = dados do cliente).
export default async function NovaMaquina({ params }: { params: Promise<{ id: string }> }) {
  await usuarioAtual();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await clienteDaSessao();
  const [{ data: cliente }, { catalogo, aviso }] = await Promise.all([
    supabase.from("clientes").select("id, nome").eq("id", id).maybeSingle(),
    carregarCatalogo(),
  ]);
  if (!cliente) notFound();
  return (
    <>
      <p className="pequeno"><Link href={`/clientes/${id}`}>← {cliente.nome}</Link></p>
      <h1>Nova máquina</h1>
      <div className="cartao" id="maquinas">
        <FormMaquina modo="nova" clienteId={id} clienteNome={cliente.nome} catalogo={catalogo} avisoCatalogo={aviso} />
      </div>
    </>
  );
}
