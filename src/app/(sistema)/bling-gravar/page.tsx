import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { LIMITE_OS_TESTE, listarNomesEquipamento, listarOsParaGravar, MODO_TESTE, previaGravacao, type OsParaGravar, type Previa } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";
import { confirmarGravacao, cancelarTeste, removerNomeEquipamento, salvarNomeEquipamento } from "./acoes";
import BotaoEnviar from "./BotaoEnviar";

const UUID = /^[0-9a-f-]{36}$/i;

function dataHora(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" });
}

// Pedaço 5 (fora do teste desde 16/12/2026, decisão de Marcus): tudo numa tela só.
// À esquerda as OS abertas no balcão aguardando o Bling; ao clicar, a PRÉVIA do que
// vai ao Bling (vendedor, cliente achado/novo) e o botão Confirmar. Gestor e vendedores
// gravam; boas-vindas e etiqueta continuam no botão do Make. Embaixo, as já gravadas.
export default async function GravarBling({ searchParams }: { searchParams: Promise<{ os?: string; ok?: string; erro?: string; vendedor?: string; contato?: string; nomes?: string }> }) {
  const eu = await usuarioAtual();
  const gestor = eu.perfil === "gestor";
  const { os, ok, erro, vendedor, contato, nomes } = await searchParams;
  const lista = await listarOsParaGravar();
  let previa: Previa | null = null;
  let erroPrevia = "";
  const contatoEscolha = contato && /^(novo|\d{1,15})$/.test(contato) ? contato : undefined;
  if (os && UUID.test(os)) {
    try { previa = await previaGravacao(os, vendedor, contatoEscolha); } catch (e) { erroPrevia = mensagemErroBling(e); }
  }
  const tabelaNomes = gestor ? await listarNomesEquipamento() : [];
  const link = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v) q.set(k, v);
    return `/bling-gravar?${q.toString()}`;
  };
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
            <p className="suave pequeno">Nenhuma OS aberta aguardando o Bling. Abra a OS no Atendimento e volte aqui.</p>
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
              <div className="pequeno" data-teste="vendedores">
                <strong>Vendedor:</strong>{" "}
                {VENDEDORES_BLING.map((v) => (
                  <Link key={v.id} href={link({ os: previa!.os.id, vendedor: String(v.id), contato: contatoEscolha })}
                    className={`botao ${v.id === previa!.vendedorId ? "" : "secundario"}`} data-teste={`vendedor-${v.curto}`}>{v.curto}</Link>
                ))}{" "}
                <span className="suave">
                  {previa.vendedorOrigem === "rodizio" ? "(ninguém escolheu: rodízio Marcus/Neto)" : previa.vendedorOrigem === "atendimento" ? "(escolhido no Atendimento)" : "(escolhido aqui)"}
                </span>
              </div>
              {previa.contato?.tipo === "escolher" && (
                <div className="mensagem aviso" data-teste="escolher-contato">
                  <p><strong>Já existe no Bling cliente parecido com {previa.os.cliente}.</strong> É algum destes? Se for, use o cadastro que já existe (não cria duplicado).</p>
                  <table className="pequeno">
                    <thead><tr><th>Nome no Bling</th><th>Celular</th><th>CPF/CNPJ</th><th>ID</th><th></th></tr></thead>
                    <tbody>
                      {previa.contato.candidatos.map((c) => (
                        <tr key={c.id}>
                          <td>{c.nome}</td><td>{c.celular || "—"}</td><td>{c.documento || "—"}</td><td>{c.id}</td>
                          <td><Link className="botao secundario" href={link({ os: previa!.os.id, vendedor: vendedor, contato: String(c.id) })} data-teste="usar-contato">Usar este</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p><Link className="botao secundario" href={link({ os: previa.os.id, vendedor: vendedor, contato: "novo" })} data-teste="contato-novo">Nenhum destes: criar cliente novo no Bling</Link></p>
                </div>
              )}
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
              {previa.bloqueio && previa.contato?.tipo !== "escolher" && <p className="mensagem aviso" data-teste="bloqueio">{previa.bloqueio}</p>}
              {previa.corpo && !previa.bloqueio && (
                <form action={confirmarGravacao}>
                  <input type="hidden" name="id" value={previa.os.id} />
                  <input type="hidden" name="corpo" value={JSON.stringify(previa.corpo)} />
                  <input type="hidden" name="vendedor" value={previa.vendedorId} />
                  {contatoEscolha && <input type="hidden" name="contato" value={contatoEscolha} />}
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
                    {gestor && o.blingTeste && !o.blingCanceladaEm && (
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
      {gestor && (
        <details className="cartao" data-teste="nomes-equipamento" open={nomes === "1"}>
          <summary><strong>Nome do equipamento no Bling</strong> <span className="suave pequeno">(tipo do catálogo → nome da loja; só o gestor ajusta)</span></summary>
          <p className="pequeno suave">O equipamento vai ao Bling como TIPO MODELO TENSÃO MARCA. Se o tipo do catálogo estiver aqui, sai o nome da loja (ex.: MARTELOS 2-4 KG → MARTELETE).</p>
          <table className="pequeno">
            <thead><tr><th>Tipo no catálogo</th><th>Nome da loja</th><th></th></tr></thead>
            <tbody>
              {tabelaNomes.map((n) => (
                <tr key={n.de}>
                  <td>{n.de}</td><td>{n.para}</td>
                  <td><form action={removerNomeEquipamento}><input type="hidden" name="de" value={n.de} /><BotaoEnviar texto="Remover" enviando="…" teste="remover-nome" secundario /></form></td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={salvarNomeEquipamento} className="acoes">
            <input name="de" placeholder="Tipo no catálogo" required maxLength={80} data-teste="nome-de" />
            <input name="para" placeholder="Nome da loja" required maxLength={80} data-teste="nome-para" />
            <BotaoEnviar texto="Salvar" enviando="Salvando…" teste="salvar-nome" />
          </form>
        </details>
      )}
      {gestor && <p className="pequeno"><Link href="/diagnostico#bling">← Diagnóstico</Link></p>}
    </>
  );
}
