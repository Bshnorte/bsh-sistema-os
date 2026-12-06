import Link from "next/link";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import FormMaquina from "@/app/(sistema)/maquinas/FormMaquina";

export default async function NovaMaquina({ params }: { params: Promise<{ id: string }> }) {
  await usuarioAtual();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await clienteDaSessao();
  const { data: cliente } = await supabase.from("clientes").select("id, nome").eq("id", id).maybeSingle();
  if (!cliente) notFound();

  return (
    <>
      <p className="pequeno"><Link href={`/clientes/${id}`}>← {cliente.nome}</Link></p>
      <h1>Adicionar máquina</h1>
      <p className="suave">Marca + número de série identificam a máquina. Se ela já estiver registrada, o sistema mostra o histórico em vez de criar outra.</p>
      <div className="cartao">
        <FormMaquina modo="nova" clienteId={id} clienteNome={cliente.nome} />
      </div>
    </>
  );
}
