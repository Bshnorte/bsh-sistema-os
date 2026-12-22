import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import Gravar from "./Gravar";

export const metadata = { title: "Localizações das máquinas" };

/** Entrada da cópia das localizações do Bling (a API do Bling não envia esse campo). */
export default async function Localizacoes() {
  await exigirGestor();
  return (
    <div>
      <section className="cartao">
        <h1>Localizações das máquinas</h1>
        <p className="suave">Cópia do campo Localização das OS do Bling, para o Hunter mostrar. Nada muda no Bling.</p>
        <Gravar />
        <p><Link href="/hunter">Voltar ao Hunter</Link></p>
      </section>
    </div>
  );
}
