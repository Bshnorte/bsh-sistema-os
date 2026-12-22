import Link from "next/link";
import { previaGravacao, type Previa } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { envioDaOrdem, type EnvioOs } from "@/lib/entrada-envio";
import { envioPeloSistema, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { confirmarNoAtendimento } from "../bling-gravar/acoes";
import BotaoEnviar from "../bling-gravar/BotaoEnviar";
import Luzes from "../bling-gravar/Luzes";

// Cartão "Gravar no Bling e avisar o cliente" dentro do Atendimento.
// Protótipo aprovado por Marcus em 22/12/2026 ("OK, gostei, vamos em frente"):
// prévia, Confirmar e gravar e as 4 luzes na mesma tela, sem pular para /bling-gravar.

const CAMPOS_RESUMO = ["Situação", "Vendedor", "Cliente", "Equipamento"];

function AvisoMake({ numero }: { numero: string | null }) {
  return (
    <div className="aviso-make" role="alert" data-teste="aperte-make">
      <strong>Agora aperte o botão de boas-vindas do Make</strong>
      <span>A OS {numero ? `nº ${numero} ` : ""}já está no Bling. Até a virada, a etiqueta e as boas-vindas deste cliente saem pelo botão do Make, não pelo sistema.</span>
    </div>
  );
}

export default async function GravarEAvisar({ ordemId, vendedor, contato, envioInicial, voltar }: {
  ordemId: string; vendedor?: string; contato?: string; envioInicial?: EnvioOs | null;
  /** Parâmetro que reabre esta mesma tela (padrão: a OS recém-salva). */
  voltar?: string;
}) {
  // Já tem envio: mostra as luzes aqui mesmo.
  const envio = envioInicial ?? await envioDaOrdem(ordemId).catch(() => null);
  if (envio) {
    return (
      <section className="cartao gravar-avisar" data-teste="gravar-avisar">
        <h2><span className="n">3</span>Gravar no Bling e avisar o cliente</h2>
        <Luzes key={envio.id} inicial={envio} embutido />
      </section>
    );
  }

  let previa: Previa | null = null;
  let erro = "";
  const contatoEscolha = contato && /^(novo|\d{1,15})$/.test(contato) ? contato : undefined;
  try { previa = await previaGravacao(ordemId, vendedor, contatoEscolha); } catch (e) { erro = mensagemErroBling(e); }

  const link = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(voltar ?? `salva=${ordemId}`);
    for (const [k, v] of Object.entries(p)) if (v) q.set(k, v);
    return `/?${q.toString()}`;
  };

  return (
    <section className="cartao gravar-avisar" data-teste="gravar-avisar">
      <h2><span className="n">3</span>Gravar no Bling e avisar o cliente</h2>
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {previa && previa.os.blingOsId ? (
        // Gravada, sem envio pelo sistema: cliente real até a virada (ou gravada pela outra tela).
        <AvisoMake numero={previa.os.blingNumero} />
      ) : previa ? (
        <>
          <div className="pequeno" data-teste="vendedores">
            <strong>Vendedor:</strong>{" "}
            {VENDEDORES_BLING.map((v) => (
              <Link key={v.id} href={link({ vendedor: String(v.id), contato: contatoEscolha })}
                className={`botao ${v.id === previa!.vendedorId ? "" : "secundario"}`} data-teste={`vendedor-${v.curto}`}>{v.curto}</Link>
            ))}{" "}
            <span className="suave">
              {previa.vendedorOrigem === "rodizio" ? "(rodízio Marcus/Neto)" : previa.vendedorOrigem === "atendimento" ? "(escolhido no atendimento)" : "(escolhido aqui)"}
            </span>
          </div>
          {previa.contato?.tipo === "escolher" && (
            <div className="mensagem aviso" data-teste="escolher-contato">
              <p><strong>Já existe no Bling cliente parecido com {previa.os.cliente}.</strong> É algum destes? Se for, use o cadastro que já existe.</p>
              <ul className="lista-simples">
                {previa.contato.candidatos.map((c) => (
                  <li key={c.id} className="linha-maquina">
                    <span>{c.nome} <span className="suave">· {c.celular || "sem celular"}{c.documento ? ` · ${c.documento}` : ""}</span></span>
                    <Link className="botao secundario" href={link({ vendedor, contato: String(c.id) })} data-teste="usar-contato">Usar este</Link>
                  </li>
                ))}
              </ul>
              <p><Link className="botao secundario" href={link({ vendedor, contato: "novo" })} data-teste="contato-novo">Nenhum destes: criar cliente novo no Bling</Link></p>
            </div>
          )}
          {previa.faltas.length > 0 && <p className="mensagem erro" data-teste="faltas">Não dá para gravar ainda. Falta: {previa.faltas.join("; ")}.</p>}
          {previa.campos.length > 0 && (
            <table className="pequeno resumo-previa" data-teste="campos-previa">
              <tbody>
                {previa.campos.filter(([n]) => CAMPOS_RESUMO.includes(n)).map(([nome, valor]) => (
                  <tr key={nome}><th>{nome}</th><td style={{ whiteSpace: "pre-line" }}>{valor}</td></tr>
                ))}
                <tr>
                  <th>Etiqueta e boas-vindas</th>
                  <td>{envioPeloSistema(previa.os.cliente) ? <strong>pelo sistema, logo após gravar</strong> : <>pelo <strong>botão do Make</strong> (até a virada)</>}</td>
                </tr>
              </tbody>
            </table>
          )}
          {previa.campos.length > 0 && (
            <details className="pequeno">
              <summary>Ver tudo o que vai ao Bling</summary>
              <table className="pequeno">
                <tbody>
                  {previa.campos.map(([nome, valor]) => (
                    <tr key={nome}><th style={{ textAlign: "left", whiteSpace: "nowrap" }}>{nome}</th><td style={{ whiteSpace: "pre-line" }}>{valor}</td></tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {previa.bloqueio && previa.contato?.tipo !== "escolher" && <p className="mensagem aviso" data-teste="bloqueio">{previa.bloqueio}</p>}
          {previa.corpo && !previa.bloqueio && (
            <form action={confirmarNoAtendimento} className="confirmar-grande">
              <input type="hidden" name="id" value={ordemId} />
              <input type="hidden" name="corpo" value={JSON.stringify(previa.corpo)} />
              <input type="hidden" name="vendedor" value={previa.vendedorId} />
              {contatoEscolha && <input type="hidden" name="contato" value={contatoEscolha} />}
              <BotaoEnviar texto="Confirmar e gravar" enviando="Gravando no Bling e avisando…" teste="confirmar-gravar" />
              <p className="pequeno suave">
                Um clique só: grava no Bling, confere a gravação e, só se estiver tudo certo, imprime a etiqueta e manda as boas-vindas + Combinado.
                Nada sai se a gravação não for confirmada.
              </p>
            </form>
          )}
        </>
      ) : null}
    </section>
  );
}
