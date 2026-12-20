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
export default async function EnsaioMensagens({ searchParams }: { searchParams: Promise<{ os?: string; tipo?: string }> }) {
  await exigirGestor();
  const { os: numero = "", tipo } = await searchParams;
  const orcamento = tipo === "orcamento";
  let os: OsEnsaio | null = null;
  let erro = "";
  if (numero) {
    try { os = await lerOsDoEnsaio(numero); } catch (e) { erro = e instanceof ErroBling ? mensagemErroBling(e) : e instanceof Error ? e.message : "erro inesperado"; }
  }

  return (
    <>
      <h1>Ensaio: {orcamento ? "orçamento" : "boas-vindas"} pelo Kommo, sem o Make <span className="etiqueta nao">só teste</span></h1>
      <p>
        <a className={`botao ${orcamento ? "secundario" : ""}`} href={`/ensaio-mensagens?os=${encodeURIComponent(numero)}`} data-teste="aba-boas-vindas">Boas-vindas</a>{" "}
        <a className={`botao ${orcamento ? "" : "secundario"}`} href={`/ensaio-mensagens?tipo=orcamento&os=${encodeURIComponent(numero)}`} data-teste="aba-orcamento">Orçamento</a>
      </p>
      {orcamento ? (
        <p className="mensagem aviso">
          Só roda com OS do cliente <strong>TESTE BSH</strong> e só manda para o seu WhatsApp. Deixe a OS em <strong>Orçada</strong> (em Liberado para
          negociação o Make também mandaria). Faz o mesmo que o robô de orçamento do Make: grava o texto no lead &quot;OS nnnnn&quot; e leva o lead para
          Orçamento enviado, onde o Kommo manda a mensagem. A situação no Bling não muda. Depois, encerre a OS em <strong>Sucata</strong>.
        </p>
      ) : (
      <p className="mensagem aviso">
        Só roda com OS do cliente <strong>TESTE BSH</strong> e só manda para o seu WhatsApp (contato Marcus no Kommo).
        Faz o mesmo que o botão do Make: cria o lead &quot;OS nnnnn&quot; em Máquina recebida, grava o texto e roda o Salesbot #4.
        Depois do ensaio, encerre a OS no Bling em <strong>Sucata</strong> (tela Gravar no Bling). Não aperte o botão do Make para esta OS.
      </p>
      )}
      {!kommoConfigurado() && <p className="mensagem erro">KOMMO_TOKEN não configurado neste endereço do sistema.</p>}

      <form className="cartao" method="get">
        {orcamento && <input type="hidden" name="tipo" value="orcamento" />}
        <label>Número da OS de teste no Bling <input name="os" defaultValue={numero} inputMode="numeric" data-teste="numero-os" /></label>{" "}
        <button type="submit" className="secundario">Ver prévia</button>
      </form>

      {erro && <p className="mensagem erro" role="alert" data-teste="erro">{erro}</p>}
      {os && orcamento && (
        <>
          <div className="cartao" data-teste="previa-orcamento">
            <h2>Prévia do orçamento da OS {os.numero}</h2>
            <p className="pequeno">Situação {os.situacao || "?"} · cliente {os.cliente || "?"} · total R$ {os.orcamento.total.toFixed(2)}</p>
            {os.orcamento.bloqueios.map((b, i) => <p key={i} className="mensagem erro" data-teste="bloqueio">{b}</p>)}
            <pre style={{ whiteSpace: "pre-wrap" }} data-teste="texto-orcamento">{os.orcamento.mensagem}</pre>
          </div>
          <Ensaio numero={os.numero} pode={os.orcamento.bloqueios.length === 0 && kommoConfigurado()} orcamento />
        </>
      )}
      {os && !orcamento && (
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
