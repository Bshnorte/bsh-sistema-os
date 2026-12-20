import { exigirGestor } from "@/lib/usuario";
import { ErroBling } from "@/lib/bling";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { kommoConfigurado } from "@/lib/kommo-api";
import { lerOsDoEnsaio, type OsEnsaio } from "./dados";
import Ensaio from "./Ensaio";

export const maxDuration = 60;

// Pedaço 0 do envio pelo Kommo sem o Make (autorizado por Marcus em 20/12/2026): ENSAIO com a OS
// do cliente TESTE BSH, para o celular de Marcus. Mostra a prévia do texto e, ao rodar, cada passo
// com o que o Kommo respondeu. Clientes reais continuam no botão do Make.
export default async function EnsaioMensagens({ searchParams }: { searchParams: Promise<{ os?: string }> }) {
  await exigirGestor();
  const { os: numero = "" } = await searchParams;
  let os: OsEnsaio | null = null;
  let erro = "";
  if (numero) {
    try { os = await lerOsDoEnsaio(numero); } catch (e) { erro = e instanceof ErroBling ? mensagemErroBling(e) : e instanceof Error ? e.message : "erro inesperado"; }
  }

  return (
    <>
      <h1>Ensaio: boas-vindas pelo Kommo, sem o Make <span className="etiqueta nao">só teste</span></h1>
      <p className="mensagem aviso">
        Só roda com OS do cliente <strong>TESTE BSH</strong> e só manda para o seu WhatsApp (contato Marcus no Kommo).
        Faz o mesmo que o botão do Make: cria o lead &quot;OS nnnnn&quot; em Máquina recebida, grava o texto e roda o Salesbot #4.
        Depois do ensaio, encerre a OS no Bling em <strong>Sucata</strong> (tela Gravar no Bling). Não aperte o botão do Make para esta OS.
      </p>
      {!kommoConfigurado() && <p className="mensagem erro">KOMMO_TOKEN não configurado neste endereço do sistema.</p>}

      <form className="cartao" method="get">
        <label>Número da OS de teste no Bling <input name="os" defaultValue={numero} inputMode="numeric" data-teste="numero-os" /></label>{" "}
        <button type="submit" className="secundario">Ver prévia</button>
      </form>

      {erro && <p className="mensagem erro" role="alert" data-teste="erro">{erro}</p>}
      {os && (
        <>
          <div className="cartao" data-teste="previa">
            <h2>Prévia da OS {os.numero}</h2>
            <p className="pequeno">Situação {os.situacao || "?"} · cliente {os.cliente || "?"} · serviço R$ {os.valorServico.toFixed(2)}</p>
            {os.bloqueios.map((b, i) => <p key={i} className="mensagem erro" data-teste="bloqueio">{b}</p>)}
            <h3>1ª mensagem</h3>
            <pre style={{ whiteSpace: "pre-wrap" }} data-teste="texto-boas-vindas">{os.mensagem}</pre>
            <h3>2ª mensagem (Combinado, 5 s depois)</h3>
            <pre style={{ whiteSpace: "pre-wrap" }} data-teste="texto-combinado">{os.combinado}</pre>
          </div>
          <Ensaio numero={os.numero} pode={os.bloqueios.length === 0 && kommoConfigurado()} />
        </>
      )}
    </>
  );
}
