import { exigirGestor } from "@/lib/usuario";
import { carregarLinhas } from "./dados";
import Padronizar from "./Padronizar";

export default async function PaginaPadronizar() {
  await exigirGestor();
  const { linhas, aviso } = await carregarLinhas();
  return (
    <>
      <h1>Hunter · nome padrão das máquinas na loja</h1>
      <p className="suave">
        Máquinas antigas (OS do Bling) que ainda estão na loja. O sistema sugere o nome padrão
        <strong> Função + Modelo + Tensão + Marca</strong>; você confere, corrige o que precisar e aplica de uma vez.
        Fica só no sistema: nada muda no Bling. As OS novas já nascem no padrão pela tela de entrada.
      </p>
      {aviso && <p className="mensagem aviso pequeno">{aviso}</p>}
      <Padronizar linhas={linhas} />
    </>
  );
}
