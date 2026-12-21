import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { LIMITE_OS_TESTE, listarNomesEquipamento, listarOsParaGravar, listarParaConferir, MODO_TESTE, previaGravacao, type ItemConferir, type OsParaGravar, type Previa } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";
import { aceitar, confirmarGravacao, cancelarTeste, conferirAgora, eDestaOs, reconferir, removerNomeEquipamento, salvarNomeEquipamento } from "./acoes";
import BotaoEnviar from "./BotaoEnviar";
import Luzes, { Bolinha } from "./Luzes";
import { enviosDeHoje, lerEnvio, type EnvioOs } from "@/lib/entrada-envio";

const UUID = /^[0-9a-f-]{36}$/i;

// Gravar, conferir e procurar no Bling (com esperas de limite) cabe folgado em 2 minutos.
// A conferência automática só trata uma tentativa "enviando" como morta depois de 5 minutos.
export const maxDuration = 120;

const NOME_SITUACAO: Record<string, string> = {
  enviando: "sem resposta (envio não terminou)", incerta: "incerta (falhou no meio do envio)",
};
const NOME_CONFERENCIA: Record<string, string> = {
  confirmada: "confirmada", divergente: "DIVERGENTE", nao_conferida: "não relida", aceita: "conferida pelo gestor",
};
function textoConferencia(i: ItemConferir | undefined) {
  if (!i?.conferencia) return "—";
  return NOME_CONFERENCIA[i.conferencia] ?? i.conferencia;
}

function dataHora(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" });
}

// Pedaço 5 (fora do teste desde 16/12/2026, decisão de Marcus): tudo numa tela só.
// À esquerda as OS abertas no balcão aguardando o Bling; ao clicar, a PRÉVIA do que
// vai ao Bling (vendedor, cliente achado/novo) e o botão Confirmar. Gestor e vendedores
// gravam. Pedaço 1 (21/12/2026): gravação conferida -> etiqueta + boas-vindas pelo sistema, com 4 luzes (até a virada, só TESTE BSH; os outros seguem no botão do Make).
export default async function GravarBling({ searchParams }: { searchParams: Promise<{ os?: string; ok?: string; erro?: string; vendedor?: string; contato?: string; nomes?: string; envio?: string }> }) {
  const eu = await usuarioAtual();
  const gestor = eu.perfil === "gestor";
  const { os, ok, erro, vendedor, contato, nomes, envio } = await searchParams;
  const [lista, conferir, hoje] = await Promise.all([listarOsParaGravar(), listarParaConferir(), enviosDeHoje().catch(() => [] as EnvioOs[])]);
  const envioAberto = envio && UUID.test(envio) ? await lerEnvio(envio).catch(() => null) : null;
  const diaManaus = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Manaus" }) : "");
  const hojeTxt = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const comEnvio = new Set(hoje.map((e) => e.bling_id));
  const peloMake = lista.gravadas.filter((o) => diaManaus(o.blingGravadaEm) === hojeTxt && o.blingOsId && !comEnvio.has(o.blingOsId));
  const conferenciaPorOs = new Map(conferir.recentes.map((i) => [i.ordemId, i]));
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
      {envioAberto && <Luzes key={envioAberto.id} inicial={envioAberto} />}

      {(hoje.length > 0 || peloMake.length > 0) && (
        <div className="cartao" data-teste="quadro-hoje">
          <h2>Quadro de hoje</h2>
          <p className="pequeno suave">Luzes na ordem: Bling · Etiqueta · Mensagem · Entrega. Vermelho sobe para o topo. Até a virada, só as OS do TESTE BSH saem pelo sistema; as outras seguem pelo botão do Make.</p>
          <table className="pequeno">
            <tbody>
              {hoje.map((e) => (
                <tr key={e.id} data-teste="linha-hoje">
                  <td><strong>{e.numero}</strong></td><td>{e.cliente}</td>
                  <td><span style={{ display: "inline-flex", gap: 4 }}>{[e.luz_bling, e.luz_etiqueta, e.luz_mensagem, e.luz_entrega].map((l, i) => <Bolinha key={i} luz={l} tamanho={12} />)}</span></td>
                  <td>{e.avisado_a_mao_em ? <span className="suave">avisado à mão</span> : null}</td>
                  <td><Link className="botao secundario" href={`/bling-gravar?envio=${e.id}`} data-teste="ver-luzes">Ver luzes</Link></td>
                </tr>
              ))}
              {peloMake.map((o) => (
                <tr key={o.id}>
                  <td><strong>{o.blingNumero}</strong></td><td>{o.cliente}</td><td colSpan={2}><span className="etiqueta">pelo botão do Make</span></td><td></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}


      {conferir.atencao.length > 0 && (
        <div className="cartao" data-teste="quadro-conferir" style={{ borderLeft: "6px solid #c0392b" }}>
          <h2>Gravações para conferir ({conferir.atencao.length})</h2>
          <p className="pequeno">
            Sem resposta ou incerta = o Bling pode ter criado a OS. Para não duplicar, a OS fica travada até conferir: o sistema procura sozinho
            pelo número tentado e pelo código ATD nas observações internas. Divergente = a OS foi criada, mas algum campo ficou diferente do enviado.
            {!gestor && " Só o gestor resolve aqui."}
          </p>
          <table className="pequeno">
            <thead><tr><th>Quando</th><th>Código</th><th>Cliente</th><th>Nº</th><th>O que houve</th><th>{gestor ? "Resolver" : ""}</th></tr></thead>
            <tbody>
              {conferir.atencao.map((i) => {
                const pendente = i.situacao === "enviando" || i.situacao === "incerta";
                const cedo = i.cedo;
                const novo = i.podeReconferir;
                return (
                  <tr key={i.id} data-teste="item-conferir">
                    <td>{dataHora(i.criadoEm)}</td><td>{i.codigo}</td><td>{i.cliente}</td>
                    <td>{i.blingNumero ?? (i.numeroTentado ? `${i.numeroTentado} (tentado)` : "—")}</td>
                    <td>
                      <strong>{pendente ? NOME_SITUACAO[i.situacao] : `Conferência ${textoConferencia(i)}`}</strong>
                      {i.erro && <div className="suave">{i.erro}</div>}
                      {i.divergencias.length > 0 && (
                        <table className="pequeno">
                          <thead><tr><th>Campo</th><th>Enviado</th><th>No Bling</th></tr></thead>
                          <tbody>{i.divergencias.map((d, k) => <tr key={k}><td>{d.campo}</td><td style={{ whiteSpace: "pre-line" }}>{d.enviado}</td><td style={{ whiteSpace: "pre-line" }}>{d.noBling}</td></tr>)}</tbody>
                        </table>
                      )}
                      {cedo && <div className="suave">O Bling pode estar terminando: conferência a partir das {new Date(i.liberaEm!).toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" })}.</div>}
                    </td>
                    <td>
                      {gestor && pendente && (
                        <>
                          <form action={conferirAgora}><input type="hidden" name="gravacao" value={i.id} />
                            <BotaoEnviar texto="Conferir no Bling agora" enviando="Procurando no Bling…" teste="conferir-agora" /></form>
                          <form action={eDestaOs} className="acoes"><input type="hidden" name="gravacao" value={i.id} />
                            <input name="numero" inputMode="numeric" placeholder="nº no Bling" size={8} defaultValue={i.numeroTentado ?? ""} />
                            <BotaoEnviar texto="Conferi no Bling: é esta OS" enviando="Conferindo…" teste="e-desta-os" secundario /></form>
                          <form action={conferirAgora}><input type="hidden" name="gravacao" value={i.id} /><input type="hidden" name="liberar" value="1" />
                            <BotaoEnviar texto="Não foi criada, liberar" enviando="Procurando antes de liberar…" teste="liberar" secundario /></form>
                        </>
                      )}
                      {gestor && !pendente && (
                        <>
                          <form action={aceitar}><input type="hidden" name="gravacao" value={i.id} />
                            <BotaoEnviar texto="Conferi no Bling, está certo" enviando="Anotando…" teste="aceitar" /></form>
                          {novo && <form action={reconferir}><input type="hidden" name="gravacao" value={i.id} />
                            <BotaoEnviar texto="Conferir de novo" enviando="Relendo…" teste="reconferir" secundario /></form>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
                  <p className="pequeno suave">Um clique só: grava no Bling, confere a gravação e, só se estiver tudo certo, imprime a etiqueta e manda as boas-vindas (até a virada, só para o TESTE BSH; os outros clientes seguem pelo botão do Make).</p>
                  <input type="hidden" name="id" value={previa.os.id} />
                  <input type="hidden" name="corpo" value={JSON.stringify(previa.corpo)} />
                  <input type="hidden" name="vendedor" value={previa.vendedorId} />
                  {contatoEscolha && <input type="hidden" name="contato" value={contatoEscolha} />}
                  <p className="acoes">
                    <BotaoEnviar texto="Confirmar e gravar" enviando="Gravando no Bling e avisando…" teste="confirmar-gravar" />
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
            <thead><tr><th>Nº Bling</th><th>ID Bling</th><th>Código</th><th>Cliente</th><th>Máquina</th><th>Gravada</th><th>Situação no Bling</th><th>Conferência</th><th></th></tr></thead>
            <tbody>
              {lista.gravadas.map((o: OsParaGravar) => (
                <tr key={o.id}>
                  <td><strong>{o.blingNumero ?? "?"}</strong></td><td>{o.blingOsId}</td><td>{o.codigo}</td><td>{o.cliente}</td><td>{o.maquina}</td>
                  <td>{dataHora(o.blingGravadaEm)}</td>
                  <td>{o.blingSituacao ?? "—"}{o.blingTeste && <> <span className="etiqueta nao">teste</span></>}</td>
                  <td data-teste="conferencia">{textoConferencia(conferenciaPorOs.get(o.id))}</td>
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
