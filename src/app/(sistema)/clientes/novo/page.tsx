import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { soDigitos } from "@/lib/formatos";
import FormCliente from "../FormCliente";

export default async function NovoCliente({ searchParams }: { searchParams: Promise<{ termo?: string }> }) {
  await usuarioAtual();
  const { termo = "" } = await searchParams;
  // Aproveita o que foi digitado na busca: números viram celular, texto vira nome.
  const digitos = soDigitos(termo);
  const inicial = digitos.length >= 10 ? { celular: digitos } : termo.trim() ? { nome: termo.trim() } : {};
  return (
    <>
      <p className="pequeno"><Link href="/clientes">← Clientes</Link></p>
      <h1>Cadastrar cliente</h1>
      <p className="suave">Só nome e celular são obrigatórios. O resto pode ficar em branco.</p>
      <div className="cartao">
        <FormCliente modo="novo" inicial={inicial} />
      </div>
    </>
  );
}
