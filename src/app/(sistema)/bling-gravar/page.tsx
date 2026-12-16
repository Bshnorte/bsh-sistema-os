import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { LIMITE_OS_TESTE, listarOsParaGravar, MODO_TESTE, previaGravacao, type OsParaGravar, type Previa } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { confirmarGravacao, cancelarTeste } from "./acoes";
import BotaoEnviar from "./BotaoEnviar";

const UUID = /^[0-9a-f-]{36}$/i;

function dataHora(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" });
}

// Pedaço 5 em TESTE (gestor, 16/12/2026): tudo numa tela só. À esquerda as OS
// abertas no balcão aguardando o Bling; ao clicar, a PRÉVIA do que vai ao Bling
// e o botão Confirmar. Embaixo, as já gravadas, com "Encerrar no Bling (Sucata)" (teste).
export default async function GravarBling({ searchParams }: { searchParams: Promise<{ os?: string; ok?: string; erro?: string; vendedor?: string }> }) {
  await exigirGestor();
  const { os, ok, erro, vendedor } = await searchParams;
  const lista = await listarOsParaGravar();
  let previa: Previa | null = null;
  let erroPrevia = "";
  if (os && UUID.test(os)) {
    try { previa = await previaGravacao(os, vendedor); } catch (e) { erroPrevia = mensagemErroBling(e); }
  }
  const restam = Math.max(0, LIMITE_OS_TESTE - lista.testesUsados);

  return (
    <>
      <h1>Gravar OS no Bling {MODO_TESTE && <span className="etiqueta nao">fase de teste</span>}</h1>
      {MODO_TESTE && (
        <p className="mensagem aviso" data-teste="aviso-teste">
          Só o cliente <strong>TESTE BSH</strong> pode ser gravado. Máximo de {LIMITE_OS_TESTE} OS de teste na conta real
          (restam <strong data-teste="restam-teste">{restam}</strong>). Toda OS de teste deve ser <strong>cancelada</strong> logo depois (nunca apagada).
          Cuidado: se alguém apertar o botão de boas-vindas do Make antes do cancelamento, a OS de teste recebe boas-vindas e etiqueta.
        </p>
      )}
      {ok && <p className="mensagem ok" role="status" data-teste="ok">{ok}</p>}
      {(erro || erroPrevia) && <p className="mensagem erro" role="alert" data-teste="erro">{erro || erroPrevia}</p>}

      <div className="grade-duas">
        <div className="cartao">
          <h2>Abertas no balcão, aguardando o Bling</h2>
          {lista.pendentes.length === 0 ? (
            <p className="suave pequeno">Nenhuma OS aberta aguardando o Bling. Abra uma OS do cliente TESTE BSH no Atendimento.</p>
          ) : (
            <table className="pequeno">
              <thead><tr><th>Código</th><th>Cliente</th><th>Máquina</th><th>Aberta</th><th></th></tr></thead>
              <tbody>
                {lista.pendentes.map((o) => (
                  <tr key={o.id} className={o.id === os ? "selecionada" : undefined}>
                    <td>{o.codigo}</td><td>{o.cliente}</td><td>{o.maquina}</td><td>{dataHora(o.abertaEm)}</td>
                    <td><Link className="botao secundario" href={`/bling-gravar?os=${o.id}`} data-teste="ver-previa">Ver prévia</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="cartao" data-teste="previa">
          <h2>Prévia do que vai ao Bling</h2>
          {!previa ? (
            <p className="suave pequeno">Clique em &quot;Ver prévia&quot; numa OS. Nada é enviado ao Bling sem o seu Confirmar.</p>
          ) : (
            <>
              <p className="pequeno"><strong>{previa.os.codigo}</strong> · {previa.os.cliente} · {previa.os.maquina}</p>
              {/* Vendedor: por enquanto sempre Marcus (gestor, 16/12); a escolha será discutida depois. */}
              {previa.faltas.length > 0 && <p className="mensagem erro" data-teste="faltas">Não dá para gravar ainda. Falta: {previa.faltas.join("; ")}.</p>}
              {previa.campos.length > 0 && (
                <table className="pequeno" data-teste="campos-previa">
                  <tbody>
                    {previa.campos.map(([nome, valor]) => (
                      <tr key={nome}><th style={{ textAlign: "left", whiteSpace: "nowrap" }}>{nome}</th><td style={{ whiteSpace: "pre-line" }}>{valor}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {previa.bloqueio && <p className="mensagem aviso" data-teste="bloqueio">{previa.bloqueio}</p>}
              {previa.corpo && !previa.bloqueio && (
                <form action={confirmarGravacao}>
                  <input type="hidden" name="id" value={previa.os.id} />
                  <input type="hidden" name="corpo" value={JSON.stringify(previa.corpo)} />
                  <input type="hidden" name="vendedor" value={previa.vendedorId} />
                  <p className="acoes">
                    <BotaoEnviar texto="Confirmar e gravar no Bling" enviando="Gravando no Bling…" teste="confirmar-gravar" />
                    <Link className="botao secundario" href="/bling-gravar">Voltar</Link>
                  </p>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      <div className="cartao">
        <h2>Já gravadas no Bling</h2>
        {lista.gravadas.length === 0 ? <p className="suave pequeno">Nenhuma ainda.</p> : (
          <table className="pequeno" data-teste="gravadas">
            <thead><tr><th>Nº Bling</th><th>ID Bling</th><th>Código</th><th>Cliente</th><th>Máquina</th><th>Gravada</th><th>Situação no Bling</th><th></th></tr></thead>
            <tbody>
              {lista.gravadas.map((o: OsParaGravar) => (
                <tr key={o.id}>
                  <td><strong>{o.blingNumero ?? "?"}</strong></td><td>{o.blingOsId}</td><td>{o.codigo}</td><td>{o.cliente}</td><td>{o.maquina}</td>
                  <td>{dataHora(o.blingGravadaEm)}</td>
                  <td>{o.blingSituacao ?? "—"}{o.blingTeste && <> <span className="etiqueta nao">teste</span></>}</td>
                  <td>
                    {o.blingTeste && !o.blingCanceladaEm && (
                      <form action={cancelarTeste}>
                        <input type="hidden" name="id" value={o.id} />
                        <BotaoEnviar texto="Encerrar no Bling (Sucata)" enviando="Encerrando…" teste="cancelar-teste" secundario />
                      </form>
                    )}
                    {o.blingCanceladaEm && <span className="suave">encerrada {dataHora(o.blingCanceladaEm)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="pequeno"><Link href="/diagnostico#bling">← Diagnóstico</Link></p>
    </>
  );
}
