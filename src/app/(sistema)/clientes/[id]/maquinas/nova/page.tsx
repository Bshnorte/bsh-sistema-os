import { redirect } from "next/navigation";

// O cadastro de máquina fica na própria ficha do cliente (tela única).
export default async function NovaMaquina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/clientes/${encodeURIComponent(id)}?nova=1#maquinas`);
}
