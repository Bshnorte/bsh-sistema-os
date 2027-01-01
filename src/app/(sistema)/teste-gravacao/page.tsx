import { exigirGestor } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { PASSOS } from "@/lib/teste-gravacao";
import { Teste } from "./Teste";

export const dynamic = "force-dynamic";

export default async function Pagina() {
  await exigirGestor();
  return <Teste nomes={PASSOS.map((p) => p.nome)} pronto={blingConfigurado()} />;
}
