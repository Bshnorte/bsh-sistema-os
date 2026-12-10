import Link from "next/link";
import { buscarContatosBling, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";
import { ligarAoBling } from "../acoes-bling";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, formatarCep, formatarDocumento, TENSOES, dataHora, tipoVisivel } from "@/lib/formatos";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import { linkContatoKommo, linkKommoDoCliente } from "@/lib/kommo";
import { precisaVerificarKommo, vincularClienteKommo, type ClienteParaKommo } from "@/lib/kommo-api";
import { after } from "next/server";
import { LembrarCliente, LinkLimparCliente } from "@/componentes/ClienteAtual";
import FormCliente from "../FormCliente";
import { adicionarContato, desativarContato, escolherContatoKommo } from "../acoes";
import { classeSituacao, dataCurta, hojeManaus, reais, SITUACOES } from "@/lib/atendimento";
import { carregarCatalogo } from "@/lib/catalogo-servidor";
import { etapaDaOs, financeiroPelasOs, maoDeObra, maquinasDoHistorico, primeiraLinha, resumoFicha, valorDe, type OsFicha } from "@/lib/ficha-cliente";
import PerfilCliente, { type NotaCliente } from "@/app/(sistema)/atendimentos/PerfilCliente";

type Contato = {
  id: string;
  nome: string;
  telefone: string | null;
  entrega_maquina: boolean;
  decide_orcamento: boolean;
  recebe_mensagens: boolean;
  ativo: boolean;
};
type Maquina = {
  id: string;
  codigo: string;
  marca: string;
  modelo: string;
  modelo_a_conferir: boolean;
  tipo: string;
  numero_serie: string | null;
  sem_serie: boolean;
  tensao: string;
  servico_bling_id: number | null;
};

export default async function FichaCliente({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string; editar?: string; maquina?: string; bling?: string }>;
}) {
  await usuarioAtual();
  const { id } = await params;
  const { ok, erro, editar, maquina: maquinaAberta, bling } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await clienteDaSessao();
  const [{ data: cliente }, { data: contatos }, { data: maquinas }, { data: ordens }, { catalogo }, { data: nt }, { data: nm }] = await Promise.all([
    supabase.from("clientes").select("*").eq("id", id).maybeSingle(),
    supabase.from("contatos_cliente").select("*").eq("cliente_id", id).order("ativo", { ascending: false }).order("criado_em"),
    supabase.from("maquinas").select("*").eq("cliente_id", id).order("criado_em"),
    supabase.from("ordens_servico").select("id, codigo, maquina_id, situacao, criado_em, bling_numero").eq("cliente_id", id).order("criado_em", { ascending: false }),
    carregarCatalogo(),
    supabase.from("notas_cliente").select("id, tipo, texto, produto, status, criado_em, criado_por, status_em").eq("cliente_id", id)
      .order("criado_em", { ascending: false }).limit(200),
    supabase.rpc("nomes_usuarios"),
  ]);
  const listaOrdens = (ordens ?? []) as { id: string; codigo: string; maquina_id: string; situacao: string; criado_em: string; bling_numero: string | null }[];
  if (!cliente) notFound();

  // Todas as OS do Bling deste cliente (ligadas pelo cliente ou pelo contato do Bling).
  const contatoBling = cliente.bling_contato_id ? Number(cliente.bling_contato_id) : null;
  const { data: ob } = await supabase.from("os_bling")
    .select("bling_id, numero, data, data_conclusao, situacao_nome, equipamento, numero_serie, problema, servicos, pecas, total")
    .or(contatoBling ? `cliente_id.eq.${id},contato_bling_id.eq.${contatoBling}` : `cliente_id.eq.${id}`)
    .order("data", { ascending: false }).limit(2000);
  const osBling = (ob ?? []) as OsFicha[];
  const ordensSistema = listaOrdens.filter((o) => o.situacao !== "descartado" && o.situacao !== "rascunho");
  const hoje = hojeManaus();
  const diaManaus = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const resumo = resumoFicha(osBling, ordensSistema.filter((o) => !o.bling_numero).map((o) => diaManaus(o.criado_em)));
  const fin = financeiroPelasOs(osBling, hoje);
  const maquinasHist = maquinasDoHistorico(osBling);
  const notas = (nt ?? []) as NotaCliente[];
  const nomes = new Map<string, string>();
  for (const u of (nm ?? []) as { id: string; nome: string }[]) nomes.set(u.id, u.nome);
  const reclamacao = notas.find((n) => n.tipo === "reclamacao" || n.tipo === "atencao");
  const diasDesde = resumo.ultima ? Math.max(0, Math.round((Date.parse(hoje + "T12:00:00Z") - Date.parse(resumo.ultima + "T12:00:00Z")) / 86_400_000)) : null;

  // Procurar este cliente no Bling para ligar (só quando pedido).
  let candidatosBling: ContatoBling[] = [];
  let erroBling = "";
  if (bling && !cliente.bling_contato_id) {
    try {
      const porCelular = await buscarContatosBling(cliente.celular);
      const porNome = await buscarContatosBling(cliente.nome);
      const vistos = new Set<number>();
      candidatosBling = [...porCelular, ...porNome].filter((c) => !vistos.has(c.bling_id) && vistos.add(c.bling_id)).slice(0, 10);
    } catch (e) {
      erroBling = mensagemErroBling(e);
    }
  }

  const listaContatos = (contatos ?? []) as Contato[];
  const listaMaquinas = (maquinas ?? []) as Maquina[];
  const papeis = (c: Contato) =>
    [c.entrega_maquina && "entrega a máquina", c.decide_orcamento && "decide o orçamento", c.recebe_mensagens && "recebe as mensagens"]
      .filter(Boolean)
      .join(", ");

  const kommo = linkKommoDoCliente(cliente);
  // Cliente antigo sem vínculo: só PROCURA no Kommo (não cria), depois da resposta.
  if (precisaVerificarKommo(cliente as ClienteParaKommo)) {
    after(() => vincularClienteKommo(supabase, cliente as ClienteParaKommo, { podeCriar: false }));
  }
  const opcoesKommo = cliente.kommo_situacao === "varios" ? ((cliente.kommo_opcoes ?? []) as { id: number; nome: string; criado_em?: string | null; ultima_conversa?: string | null }[]) : [];

  return (
    <>
      <LembrarCliente id={cliente.id as string} nome={cliente.nome as string} />
      {/* Gestor, 10/12: este cliente fica lembrado; voltar à busca limpa o cliente atual. */}
      <p className="pequeno"><LinkLimparCliente href="/clientes" teste="buscar-outro-cliente">← Buscar outro cliente</LinkLimparCliente></p>
      <div className="cabecalho-ficha">
        <div>
          <h1>{cliente.nome}</h1>
          <p className="suave pequeno" style={{ margin: 0 }}>
            {cliente.codigo} · {cliente.tipo_pessoa === "juridica" ? "Empresa" : "Pessoa física"} · {formatarCelular(cliente.celular)}
            {cliente.documento && <> · {formatarDocumento(cliente.documento)}</>}
          </p>
          <p className="selos-cliente" data-teste="selos-cliente">
            {resumo.primeira && <span className="selo">Cliente desde {resumo.primeira.slice(0, 4)}</span>}
            {resumo.total >= 5 && <span className="selo selo-azul">Frequente · {resumo.total} OS</span>}
            {fin.prontas.length > 0 && <span className="selo selo-verde">Máquina pronta para retirar</span>}
            {fin.recusadasNaLoja.length > 0 && <span className="selo selo-laranja">Máquina recusada na loja</span>}
            {fin.andamento.length > 0 && <span className="selo">Em andamento: {fin.andamento.length}</span>}
            {reclamacao && <span className="selo selo-vermelho">{reclamacao.tipo === "reclamacao" ? "Tem reclamação" : "Atenção"}</span>}
            {!cliente.bling_contato_id && <span className="selo">Sem ligação com o Bling</span>}
          </p>
        </div>
        <div className="acoes-ficha">
          {kommo && (
            <a className="botao secundario" href={kommo} target="_blank" rel="noopener noreferrer" data-teste="abrir-kommo" title="Abre o Kommo numa aba nova: a conversa mais recente do cliente, ou a busca pelo celular">
              Abrir no Kommo
            </a>
          )}
          <Link className="botao secundario" href={`/?cliente=${id}`} data-teste="atender-cliente">Atender este cliente</Link>
        </div>
      </div>
      {ok && <p className="mensagem ok" role="status">{ok}</p>}
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {opcoesKommo.length > 0 && (
        <div className="bloco-destaque" data-teste="opcoes-kommo">
          <strong>Há {opcoesKommo.length} contatos no Kommo com este celular. Qual é este cliente?</strong>
          <ul className="lista-simples">
            {opcoesKommo.map((o) => (
              <li key={o.id}>
                <form action={escolherContatoKommo} style={{ display: "inline" }}>
                  <input type="hidden" name="cliente_id" value={id} />
                  <input type="hidden" name="kommo_id" value={o.id} />
                  <button type="submit" className="botao secundario pequeno">É este: {o.nome}</button>
                </form>{" "}
                <span className="suave pequeno">
                  {o.criado_em && <>criado em {dataCurta(o.criado_em)} · </>}
                  {o.criado_em !== undefined && (o.ultima_conversa ? <>última conversa {dataCurta(o.ultima_conversa)} · </> : <>sem conversa · </>)}
                </span>
                <a href={linkContatoKommo(o.id)} target="_blank" rel="noopener noreferrer" className="pequeno">ver no Kommo</a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="numeros-cliente" data-teste="numeros-cliente">
        <div><span>OS no total</span><b data-teste="n-os">{resumo.total}</b></div>
        <div><span>Total gasto</span><b data-teste="n-gasto">{reais(resumo.gasto)}</b></div>
        <div><span>Ticket médio</span><b>{resumo.ticket === null ? "—" : reais(resumo.ticket)}</b></div>
        <div><span>Última visita</span><b>{resumo.ultima ? dataCurta(resumo.ultima) : "—"}</b>{diasDesde !== null && <small>{diasDesde === 0 ? "hoje" : `há ${diasDesde} dia${diasDesde === 1 ? "" : "s"}`}</small>}</div>
        <div><span>Consertadas</span><b data-teste="n-aprovadas">{resumo.aprovadas}</b></div>
        <div><span>Recusadas</span><b data-teste="n-recusadas">{resumo.recusadas}</b></div>
        <div><span>Em andamento</span><b>{resumo.andamento}</b></div>
      </div>

      <div className="ficha-2col ficha-360">
      <div className="coluna">
      <div className="cartao" id="financeiro" data-teste="financeiro-cliente">
        <h2>Situação financeira <span className="suave pequeno">(pelas OS)</span></h2>
        {fin.andamento.length + fin.prontas.length + fin.recusadasNaLoja.length === 0 ? (
          <p className="suave pequeno" data-teste="financeiro-ok">Nada pendente nas OS: nenhuma máquina na loja.</p>
        ) : (
          <table className="pequeno tabela-financeiro">
            <tbody>
              {fin.prontas.length > 0 && (
                <tr data-teste="fin-prontas">
                  <td><strong>Prontas para retirar</strong><br /><span className="suave">{fin.prontas.map((l) => `OS ${l.os.numero}${l.dias !== null ? ` (parada há ${l.dias} dias)` : ""}`).join(" · ")}</span></td>
                  <td className="valor">{reais(fin.totalProntas)} a receber{fin.totalEstadia > 0 && <><br /><span className="texto-laranja">+ estadia ~{reais(fin.totalEstadia)}</span></>}</td>
                </tr>
              )}
              {fin.recusadasNaLoja.length > 0 && (
                <tr data-teste="fin-recusadas">
                  <td><strong>Recusadas, máquina na loja</strong><br /><span className="suave">{fin.recusadasNaLoja.map((l) => `OS ${l.os.numero} (${l.os.situacao_nome})`).join(" · ")}</span></td>
                  <td className="valor">taxa de análise {reais(fin.totalTaxas)}</td>
                </tr>
              )}
              {fin.andamento.length > 0 && (
                <tr data-teste="fin-andamento">
                  <td><strong>Em andamento</strong><br /><span className="suave">{fin.andamento.map((l) => `OS ${l.os.numero} (${l.os.situacao_nome})`).join(" · ")}</span></td>
                  <td className="valor">{fin.totalAndamento > 0 ? `${reais(fin.totalAndamento)} orçado` : "sem orçamento"}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        <p className="suave pequeno">Pelas situações e valores das OS no Bling. Estadia estimada em R$ 2,00 por dia desde a conclusão; taxa de análise = 70% da mão de obra. Pagamentos ainda não aparecem aqui (o financeiro do Bling entra depois).</p>
      </div>

      <div className="cartao" id="historico" data-teste="historico-os-cliente">
        <h2>Histórico de OS ({osBling.length + ordensSistema.filter((o) => !o.bling_numero).length})</h2>
        {osBling.length + ordensSistema.length === 0 && <p className="suave">Nenhuma OS deste cliente.</p>}
        <div className="lista-os-cliente">
          {ordensSistema.filter((o) => !o.bling_numero).map((o) => (
            <div key={o.id} className="os-linha">
              <div className="os-resumo">
                <Link href={`/?os=${o.id}`}><strong>{o.codigo}</strong></Link>
                <span className="suave">{dataCurta(diaManaus(o.criado_em))}</span>
                <span>{listaMaquinas.find((m) => m.id === o.maquina_id)?.modelo ?? ""}</span>
                <span className={`sit ${classeSituacao(SITUACOES[o.situacao] ?? o.situacao)}`}>{SITUACOES[o.situacao] ?? o.situacao}</span>
                <span className="valor">—</span>
              </div>
            </div>
          ))}
          {osBling.map((o) => {
            const etapa = etapaDaOs(o.situacao_nome);
            const recusada = etapa === "recusada" || etapa === "recusada_loja";
            return (
              <details key={o.bling_id} className="os-linha" data-teste="os-cliente">
                <summary className="os-resumo">
                  <strong>OS {o.numero}</strong>
                  <span className="suave">{dataCurta(o.data)}</span>
                  <span className="os-maquina">{primeiraLinha(o.equipamento) || "—"}</span>
                  <span className={`sit ${classeSituacao(o.situacao_nome)}`}>{o.situacao_nome ?? "—"}</span>
                  <span className="valor">{recusada ? <span className="suave">recusada</span> : reais(valorDe(o.total))}</span>
                </summary>
                <div className="os-detalhe pequeno">
                  {o.problema && <p><span className="suave">Defeito:</span> {o.problema}</p>}
                  {o.data_conclusao && <p><span className="suave">Concluída em</span> {dataCurta(o.data_conclusao)}</p>}
                  {(o.servicos ?? []).length > 0 && <p><span className="suave">Mão de obra:</span> {reais(maoDeObra(o))}</p>}
                  {(o.pecas ?? []).length > 0 && (
                    <p><span className="suave">Peças:</span> {(o.pecas ?? []).filter((p) => valorDe(p.valor) < 50000).map((p) => `${p.nome}${Number(p.quantidade) > 1 ? ` x${p.quantidade}` : ""}`).join(" · ")}</p>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      </div>

      <div className="cartao" id="maquinas">
        <h2>Máquinas ({Math.max(listaMaquinas.length, maquinasHist.length)})</h2>
        {listaMaquinas.length === 0 && maquinasHist.length === 0 && <p className="suave">Nenhuma máquina registrada.</p>}
        {listaMaquinas.map((m) => {
          const ordensDela = listaOrdens.filter((o) => o.maquina_id === m.id);
          return (
            <div key={m.id} className="maquina-item">
              <div className="linha-maquina">
                <span>
                  <strong>{m.marca} {m.modelo}</strong>
                  {m.modelo_a_conferir && <> <span className="etiqueta">modelo a conferir</span></>}
                  <span className="suave pequeno">{tipoVisivel(m.tipo) && ` · ${tipoVisivel(m.tipo)}`} · {m.sem_serie ? "sem série" : `série ${m.numero_serie}`}</span>
                  {(() => {
                    const doCatalogo = catalogo.find((c) => c.servicoId === m.servico_bling_id);
                    return doCatalogo ? <span className="pequeno" data-teste="preco-maquina"> · orçamento {reais(doCatalogo.preco)}</span> : null;
                  })()}
                </span>
              </div>
              <details open={m.id === maquinaAberta}>
                <summary className="pequeno">Detalhes e OS desta máquina ({ordensDela.length})</summary>
                <div className="campos-2">
                  <p><span className="suave pequeno">Tensão</span><br />{TENSOES.find((t) => t.valor === m.tensao)?.rotulo ?? m.tensao}</p>
                  <p><span className="suave pequeno">Código</span><br />{m.codigo}</p>
                </div>
                {ordensDela.length > 0 && (
                  <ul className="lista-simples">
                    {ordensDela.map((o) => (
                      <li key={o.id}>
                        <Link href={`/?os=${o.id}`}>{o.bling_numero ? `OS ${o.bling_numero}` : o.codigo}</Link>
                        <span className="suave pequeno"> · {dataHora(o.criado_em)} · {SITUACOES[o.situacao] ?? o.situacao}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="pequeno"><Link href={`/maquinas/${m.id}`}>Editar máquina</Link></p>
              </details>
            </div>
          );
        })}
        {listaMaquinas.length > 0 && maquinasHist.length > 0 && <h3 className="subtitulo">Pelo histórico de OS do Bling</h3>}
        {maquinasHist.length > 0 && (
          <ul className="lista-simples maquinas-historico" data-teste="maquinas-historico">
            {maquinasHist.map((m) => (
              <li key={m.nome + m.numeros[0]}>
                <strong>{m.nome}</strong>
                <span className="suave pequeno"> · {m.os} OS{m.retornos > 0 && <> · <span className="texto-laranja">{m.retornos} retorno{m.retornos === 1 ? "" : "s"}</span></>}{m.ultima && <> · última {dataCurta(m.ultima)}</>} · nº {m.numeros.slice(0, 4).join(", ")}{m.numeros.length > 4 ? "…" : ""}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="suave pequeno">Máquina nova e OS nova se cadastram no Atendimento.</p>
      </div>

      </div>
      <div className="coluna">
      <div className="cartao" id="perfil">
        <PerfilCliente clienteId={id} notas={notas} nomes={nomes} />
      </div>

      <div className="cartao">
        <div className="cabecalho-ficha">
          <h2>Dados</h2>
          {!editar && <Link href={`/clientes/${id}?editar=1`} className="pequeno">Editar</Link>}
        </div>
        {editar ? (
          <FormCliente
            modo="editar"
            id={id}
            inicial={{
              nome: cliente.nome,
              celular: cliente.celular,
              tipo_pessoa: cliente.tipo_pessoa,
              documento: cliente.documento ?? "",
              email: cliente.email ?? "",
              cep: cliente.cep ?? "",
              endereco: cliente.endereco ?? "",
              endereco_numero: cliente.endereco_numero ?? "",
              complemento: cliente.complemento ?? "",
              bairro: cliente.bairro ?? "",
              cidade: cliente.cidade ?? "",
              uf: cliente.uf ?? "",
            }}
          />
        ) : (
          <div className="campos-2">
            <p><span className="suave pequeno">Celular</span><br />{formatarCelular(cliente.celular)}</p>
            <p><span className="suave pequeno">CPF/CNPJ</span><br />{cliente.documento ? formatarDocumento(cliente.documento) : "—"}</p>
            <p><span className="suave pequeno">E-mail</span><br />{cliente.email ?? "—"}</p>
            <p>
              <span className="suave pequeno">Endereço</span><br />
              {[
                [cliente.endereco, cliente.endereco_numero].filter(Boolean).join(", "),
                cliente.complemento,
                cliente.bairro,
                [cliente.cidade, cliente.uf].filter(Boolean).join("/"),
                cliente.cep && `CEP ${formatarCep(cliente.cep)}`,
              ].filter(Boolean).join(" · ") || "—"}
            </p>
            <p data-teste="bling-cliente">
              <span className="suave pequeno">Contato no Bling</span><br />
              {cliente.bling_contato_id ? <>Ligado (ID {cliente.bling_contato_id})</> : <>Não ligado · <Link href={`/clientes/${id}?bling=1`}>Procurar no Bling</Link></>}
            </p>
            <p data-teste="kommo-cliente">
              <span className="suave pequeno">Contato no Kommo</span><br />
              {cliente.kommo_contato_id ? <>Ligado (ID {cliente.kommo_contato_id})</>
                : cliente.kommo_situacao === "varios" ? <>Escolha o contato no aviso do topo</>
                : cliente.kommo_situacao === "nao_achado" ? <>Não achado pelo celular</>
                : cliente.kommo_situacao === "erro" ? <>Não foi possível consultar agora</>
                : <>Ainda não verificado</>}
            </p>
          </div>
        )}
        {bling && !cliente.bling_contato_id && (
          <div className="bloco-destaque" data-teste="candidatos-bling">
            <strong>Contatos parecidos no Bling</strong>
            {erroBling ? (
              <p className="suave pequeno">{erroBling}</p>
            ) : candidatosBling.length === 0 ? (
              <p className="suave pequeno">Nenhum contato no Bling com este celular ou nome.</p>
            ) : (
              <ul className="lista-simples">
                {candidatosBling.map((c) => (
                  <li key={c.bling_id}>
                    <form action={ligarAoBling} className="linha-acao">
                      <input type="hidden" name="cliente_id" value={id} />
                      <input type="hidden" name="bling_id" value={c.bling_id} />
                      <span>
                        <strong>{c.nome}</strong>
                        <span className="suave pequeno">
                          {(c.celular || c.telefone) && <> · {c.celular || c.telefone}</>}
                          {c.documento && <> · {formatarDocumento(c.documento)}</>} · Bling {c.bling_id}
                        </span>
                      </span>
                      <button type="submit" className="secundario">É este: ligar</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="cartao">
        <h2>Pessoas de contato</h2>
        <p className="suave pequeno">Só quando não é o próprio cliente: quem entrega a máquina, quem decide o orçamento, qual WhatsApp recebe as mensagens.</p>
        {listaContatos.length > 0 && (
          <ul className="lista-simples">
            {listaContatos.map((c) => (
              <li key={c.id}>
                <strong>{c.nome}</strong>
                {c.telefone && <> · {formatarCelular(c.telefone)}</>}
                <span className="suave pequeno"> · {papeis(c)}</span>
                {!c.ativo ? (
                  <> <span className="etiqueta inativo">desativado</span></>
                ) : (
                  <form action={desativarContato} style={{ display: "inline", marginLeft: "0.5rem" }}>
                    <input type="hidden" name="cliente_id" value={id} />
                    <input type="hidden" name="id" value={c.id} />
                    <button type="submit" className="secundario pequeno">Desativar</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary>Adicionar pessoa de contato</summary>
          <form action={adicionarContato}>
            <input type="hidden" name="cliente_id" value={id} />
            <div className="campos-2">
              <div>
                <label htmlFor="contato-nome">Nome</label>
                <input id="contato-nome" name="nome" required minLength={2} maxLength={150} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="contato-tel">Telefone com DDD</label>
                <input id="contato-tel" name="telefone" inputMode="tel" autoComplete="off" />
              </div>
            </div>
            <div className="opcoes">
              <label><input type="checkbox" name="entrega_maquina" /> Entrega a máquina</label>
              <label><input type="checkbox" name="decide_orcamento" /> Decide o orçamento</label>
              <label><input type="checkbox" name="recebe_mensagens" /> Recebe as mensagens (WhatsApp)</label>
            </div>
            <div className="acoes"><button type="submit">Adicionar contato</button></div>
          </form>
        </details>
      </div>

      <div className="cartao">
        <h2>Linha do tempo</h2>
        <LinhaDoTempo clienteId={id} />
      </div>
      </div>
      </div>
    </>
  );
}
