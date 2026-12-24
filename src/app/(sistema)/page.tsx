import Link from "next/link";
import HistoricoBling from "./atendimentos/HistoricoBling";
import type { OsHistorico } from "@/lib/historico-cliente";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, formatarDocumento, soDigitos, tipoVisivel } from "@/lib/formatos";
import { buscarClientesEMaquinas, type ResultadoBusca } from "@/lib/busca-clientes";
import { carregarCatalogo } from "@/lib/catalogo-servidor";
import BuscaAutomatica from "@/componentes/BuscaAutomatica";
import { DIAS_GARANTIA_SERVICO, somarDias, type EntradaDaMaquina, type OsConcluida } from "@/lib/maquinas-ja-trouxe";
import EntradaNova from "./atendimentos/EntradaNova";
import type { ContatoDaOs } from "./atendimentos/FormAtendimento";
import { listarOsAnteriores, listarServicos } from "./atendimentos/dados-entrada";
import { ligarAoBling, trazerDoBling } from "./clientes/acoes-bling";
import { buscarContatosBling, lerOsDoContato, mensagemErroBling, servicosEmDia, type ContatoBling } from "@/lib/bling-leitura";
import { SITUACOES, classeSituacao, hojeManaus } from "@/lib/atendimento";
import { iniciarAtendimento } from "./atendimentos/acoes";
import PainelOS from "./atendimentos/PainelOS";
import BibliotecaTecnica from "@/componentes/BibliotecaTecnica";
import { versoesDaMaquina } from "@/lib/biblioteca-servidor";
import PerfilCliente, { type NotaCliente } from "./atendimentos/PerfilCliente";
import PerfilNovo from "./atendimentos/PerfilNovo";
import { TENSOES } from "@/lib/formatos";
import { linkKommoDoCliente } from "@/lib/kommo";
import { precisaVerificarKommo, vincularClienteKommo, type ClienteParaKommo } from "@/lib/kommo-api";
import { after } from "next/server";
import { EsquecerCliente, LembrarCliente, VoltarAoCliente } from "@/componentes/ClienteAtual";
import SairDoAtendimento from "./atendimentos/SairDoAtendimento";
import PrazoOrcamento from "./atendimentos/PrazoOrcamento";
import { lerAgenda } from "@/lib/agenda-servidor";
import { lerEstimativa } from "@/lib/estimativa-servidor";
import LinhaEstimativa from "@/componentes/LinhaEstimativa";
import GravarEAvisar from "./atendimentos/GravarEAvisar";
import QuadroHoje from "./bling-gravar/QuadroHoje";
import { enviosDeHoje, lerEnvio, type EnvioOs } from "@/lib/entrada-envio";
import { gravadasHojeSemAviso } from "@/lib/bling-gravacao";

// Tela principal: o ATENDIMENTO (decisão do gestor em 07/12/2026).
// Cliente, máquina e atendimento na mesma tela, de cima para baixo.

const UUID = /^[0-9a-f-]{36}$/i;


type Maquina = {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  tensao: string;
  numero_serie: string | null;
  sem_serie: boolean;
  servico_bling_id: number | null;
};
type OsDoBling = OsHistorico;
const COLUNAS_HISTORICO = "bling_id, numero, data, data_conclusao, situacao_nome, equipamento, numero_serie, problema, observacoes_servico, servicos, pecas, total";
type OsLocal = { id: string; codigo: string; situacao: string; criado_em: string; bling_numero: string | null };

export default async function TelaAtendimento({
  searchParams,
}: {
  searchParams: Promise<{ termo?: string; cliente?: string; os?: string; ok?: string; erro?: string; aviso?: string; novo?: string; salva?: string; maquina?: string; envio?: string; vendedor?: string; contato?: string }>;
}) {
  const eu = await usuarioAtual();
  const { termo = "", cliente: clienteParam, os: osParam, ok, erro, aviso, salva, maquina: maquinaParam, envio: envioParam, vendedor: vendedorParam, contato: contatoParam } = await searchParams;
  // Entrada numa tela só (protótipo aprovado por Marcus em 22/12/2026): luzes e quadro de hoje aqui mesmo.
  const envioAberto = envioParam && UUID.test(envioParam) ? await lerEnvio(envioParam).catch(() => null) : null;
  const [enviosHoje, gravadasHoje] = await Promise.all([enviosDeHoje().catch(() => [] as EnvioOs[]), gravadasHojeSemAviso().catch(() => [])]);
  const busca = termo.trim();
  const supabase = await clienteDaSessao();

  // OS acabou de ser salva (gestor, 07/12): confirmação com número, cliente e máquina; a tela já vem limpa.
  const { data: salvaAgora } = salva && UUID.test(salva)
    ? await supabase.from("ordens_servico").select("id, codigo, bling_numero, clientes(nome), maquinas(marca, modelo, numero_serie)").eq("id", salva).maybeSingle()
    : { data: null };
  const osSalva = salvaAgora as unknown as {
    id: string; codigo: string; bling_numero: string | null; clientes: { nome: string } | null;
    maquinas: { marca: string; modelo: string; numero_serie: string | null } | null;
  } | null;

  // Atendimento aberto nesta tela (tudo numa tela só: cliente, máquina e OS).
  const { data: osAtual } = osParam && UUID.test(osParam)
    ? await supabase.from("ordens_servico").select("id, cliente_id, maquina_id, situacao, bling_os_id").eq("id", osParam).maybeSingle()
    : { data: null };
  const { data: maquinaAtual } = osAtual
    ? await supabase.from("maquinas").select("*").eq("id", osAtual.maquina_id).maybeSingle()
    : { data: null };
  const bibliotecaDaOs = osAtual && maquinaAtual
    ? await versoesDaMaquina(supabase, { id: maquinaAtual.id as string, modelo: maquinaAtual.modelo, tensao: maquinaAtual.tensao, codigo_produto: maquinaAtual.codigo_produto ?? null, biblioteca_versao_id: maquinaAtual.biblioteca_versao_id ?? null })
    : null;
  const estimativaDaOs = osAtual && maquinaAtual?.modelo ? await lerEstimativa(String(maquinaAtual.modelo)).catch(() => null) : null;
  const clienteId = osAtual ? (osAtual.cliente_id as string) : clienteParam && UUID.test(clienteParam) ? clienteParam : null;
  // Sem rascunho de OS (gestor, 08/12): nada fica gravado até "Abrir OS".
  const { data: cliente } = clienteId
    ? await supabase.from("clientes").select("id, codigo, nome, celular, documento, bling_contato_id, kommo_contato_id, kommo_situacao, kommo_celular, kommo_verificado_em, kommo_opcoes").eq("id", clienteId).maybeSingle()
    : { data: null };
  // Cliente sem vínculo com o Kommo: só PROCURA pelo celular (não cria), depois da resposta.
  if (cliente && precisaVerificarKommo(cliente as ClienteParaKommo)) {
    after(() => vincularClienteKommo(supabase, cliente as ClienteParaKommo, { podeCriar: false }));
  }

  // Passo 1: busca (só enquanto não há cliente escolhido).
  let resultado: ResultadoBusca | null = null;
  if (!cliente && busca.length >= 2) resultado = await buscarClientesEMaquinas(busca);

  // Passo 2: máquinas do cliente e catálogo do Bling.
  let maquinas: Maquina[] = [];
  let catalogo: Awaited<ReturnType<typeof carregarCatalogo>> = { catalogo: [] };
  // Histórico do cliente: OS do Bling (só leitura) e atendimentos do sistema.
  let historicoBling: OsDoBling[] = [];
  let antigasBling: OsDoBling[] = [];
  let historicoLocal: OsLocal[] = [];
  let candidatosBling: ContatoBling[] = [];
  let avisoBling = "";
  let notasCliente: NotaCliente[] = [];
  const nomesEquipe = new Map<string, string>();
  if (cliente) {
    const contato = cliente.bling_contato_id ? Number(cliente.bling_contato_id) : null;
    if (contato) {
      try {
        await lerOsDoContato(contato);
      } catch (e) {
        avisoBling = `Histórico do Bling não foi lido agora: ${mensagemErroBling(e)}`;
      }
    } else {
      try {
        candidatosBling = (await buscarContatosBling(cliente.celular)).slice(0, 5);
      } catch (e) {
        avisoBling = mensagemErroBling(e);
      }
    }
    const [{ data: hb }, { data: hl }, { data: nt }, { data: nm }] = await Promise.all([
      contato
        ? supabase.from("os_bling").select(COLUNAS_HISTORICO)
            .eq("contato_bling_id", contato).order("data", { ascending: false }).limit(10)
        : Promise.resolve({ data: [] }),
      supabase.from("ordens_servico").select("id, codigo, situacao, criado_em, bling_numero").eq("cliente_id", cliente.id)
        .order("criado_em", { ascending: false }).limit(10),
      supabase.from("notas_cliente").select("id, tipo, texto, produto, status, criado_em, criado_por, status_em").eq("cliente_id", cliente.id)
        .order("criado_em", { ascending: false }).limit(200),
      supabase.rpc("nomes_usuarios"),
    ]);
    notasCliente = (nt ?? []) as NotaCliente[];
    for (const u of (nm ?? []) as { id: string; nome: string }[]) nomesEquipe.set(u.id, u.nome);
    historicoBling = (hb ?? []) as OsDoBling[];
    historicoLocal = (hl ?? []) as OsLocal[];
    const [{ data: lista }, cat] = await Promise.all([
      supabase.from("maquinas").select("*").eq("cliente_id", cliente.id).order("criado_em"),
      carregarCatalogo(),
    ]);
    maquinas = (lista ?? []) as Maquina[];
    catalogo = cat;
  }

  // Entrada nova (decisão do gestor 07/12): cliente, máquina e OS preenchidos
  // juntos e gravados de uma vez no botão final.
  const nadaAchado = Boolean(resultado && resultado.remessa.length === 0 && resultado.os.length === 0 && resultado.clientes.length === 0 && resultado.soNoBling.length === 0 && resultado.maquinas.length === 0);
  // A tela completa aparece desde o começo (gestor, 07/12): a busca só serve
  // para escolher um cliente que já existe; senão é cliente novo.
  const novoSemCliente = !cliente && !osAtual;
  const entradaNova = Boolean((cliente && !osAtual) || novoSemCliente);
  // Prazo do orçamento pela fila "Em aberto" do Bling (gestor, 16/12). Sem leitura, a linha não aparece.
  const agenda = entradaNova ? await lerAgenda().catch(() => null) : null;
  let servicos: Awaited<ReturnType<typeof listarServicos>> = [];
  let osAnteriores: Awaited<ReturnType<typeof listarOsAnteriores>> = [];
  let contatos: ContatoDaOs[] = [];
  // Botão "Máquinas anteriores": quando cada uma entrou e quais estão na garantia do serviço.
  let entradas: EntradaDaMaquina[] = [];
  let concluidas: OsConcluida[] = [];
  const avisosBling: string[] = [];
  if (entradaNova) {
    try {
      await servicosEmDia();
    } catch (e) {
      avisosBling.push(`Serviços: ${mensagemErroBling(e)}`);
    }
    if (novoSemCliente) catalogo = await carregarCatalogo();
    const contato = cliente?.bling_contato_id ? Number(cliente.bling_contato_id) : null;
    const [ls, la, { data: lc }, { data: le }, { data: lg }] = await Promise.all([
      listarServicos(supabase),
      listarOsAnteriores(supabase, contato, null),
      cliente
        ? supabase.from("contatos_cliente").select("id, nome, telefone, recebe_mensagens").eq("cliente_id", cliente.id).eq("ativo", true).order("nome")
        : Promise.resolve({ data: [] }),
      cliente && maquinas.length > 0
        ? supabase.from("ordens_servico").select("maquina_id, situacao, criado_em, bling_os_id").eq("cliente_id", cliente.id).order("criado_em", { ascending: false })
        : Promise.resolve({ data: [] }),
      contato && maquinas.length > 0
        ? supabase.from("os_bling").select("bling_id, numero, data_conclusao, situacao_nome, numero_serie")
            .eq("contato_bling_id", contato).gte("data_conclusao", somarDias(hojeManaus(), -DIAS_GARANTIA_SERVICO))
        : Promise.resolve({ data: [] }),
    ]);
    servicos = ls;
    osAnteriores = la;
    contatos = (lc ?? []) as ContatoDaOs[];
    entradas = (le ?? []) as EntradaDaMaquina[];
    concluidas = (lg ?? []) as OsConcluida[];
    // O histórico só traz as 10 OS mais recentes: as das máquinas deste cliente vêm à parte, para o clique na máquina.
    const naLista = new Set(historicoBling.map((o) => String(o.bling_id)));
    const faltam = entradas.map((e) => e.bling_os_id).filter((id) => id !== null && !naLista.has(String(id))).slice(0, 200);
    if (faltam.length > 0) {
      const { data } = await supabase.from("os_bling").select(COLUNAS_HISTORICO).in("bling_id", faltam).order("data", { ascending: false });
      antigasBling = (data ?? []) as OsDoBling[];
    }
  }

  const digitos = soDigitos(busca);
  const inicialCliente = digitos.length >= 10 ? { celular: digitos } : busca && !digitos ? { nome: busca } : {};

  return (
    <div key={salva ?? "tela"} className={`tela-atendimento com-perfil${cliente ? " com-historico" : ""}${osAtual ? " com-os" : ""}`}>
      {cliente && <LembrarCliente id={cliente.id as string} nome={cliente.nome as string} />}
      {/* Gestor, 10/12: tela vazia com cliente lembrado volta para ele (limpar no topo). */}
      {!cliente && !osAtual && !busca && !salva && !erro && <VoltarAoCliente para="atendimento" />}
      {osSalva && <EsquecerCliente />}
      {cliente && (
    <aside className="cartao historico-cliente" data-teste="historico-cliente">
      {cliente.bling_contato_id ? (
        <>
          <h2>Atendimentos anteriores no Bling ({historicoBling.length}{historicoBling.length === 10 ? ", os 10 mais recentes" : ""})</h2>
          {historicoBling.length === 0 ? (
            <p className="suave pequeno">{avisoBling || "Nenhuma OS deste contato no Bling."}</p>
          ) : (
            <HistoricoBling key={cliente.id as string} lista={historicoBling} antigas={antigasBling} maquinaFixa={osAtual && maquinaAtual ? { modelo: String(maquinaAtual.modelo ?? ""), tensao: String(maquinaAtual.tensao ?? ""), serie: maquinaAtual.sem_serie ? "" : String(maquinaAtual.numero_serie ?? "") } : null} />
          )}
          {avisoBling && historicoBling.length > 0 && <p className="suave pequeno">{avisoBling}</p>}
        </>
      ) : (
        <div className="bloco-destaque" data-teste="ligar-bling">
          <strong>Este cliente não está ligado ao Bling</strong>, por isso o histórico de OS não aparece.
          {avisoBling ? (
            <p className="suave pequeno">{avisoBling}</p>
          ) : candidatosBling.length === 0 ? (
            <p className="suave pequeno">Nenhum contato do Bling com este celular. <Link href={`/clientes/${cliente.id}?bling=1`}>Procurar pelo nome</Link></p>
          ) : (
            <ul className="lista-simples">
              {candidatosBling.map((c) => (
                <li key={c.bling_id}>
                  <form action={ligarAoBling} className="linha-acao">
                    <input type="hidden" name="cliente_id" value={cliente.id} />
                    <input type="hidden" name="bling_id" value={c.bling_id} />
                    <input type="hidden" name="voltar" value="atendimento" />
                    <span><strong>{c.nome}</strong>
                      <span className="suave pequeno">{(c.celular || c.telefone) && <> · {c.celular || c.telefone}</>} · Bling {c.bling_id}</span></span>
                    <button type="submit" className="secundario">É este: ligar</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {historicoLocal.length > 0 && (
        <p className="pequeno">
          <span className="suave">No sistema novo: </span>
          {historicoLocal.map((o, i) => (
            <span key={o.id}>{i > 0 && " · "}<Link href={`/?os=${o.id}`}>{o.bling_numero ? `OS ${o.bling_numero}` : o.codigo}</Link>{" "}
              <span className={`sit ${classeSituacao(o.situacao)}`}>{SITUACOES[o.situacao] ?? o.situacao}</span></span>
          ))}
        </p>
      )}
    </aside>
      )}
      <div className="coluna-principal">
        <div className="cabecalho-ficha">
          <h1>Atendimento</h1>
          {/* Gestor, 15/12: sempre começa zerado; se há algo preenchido sem OS, pergunta antes. */}
          <SairDoAtendimento className="botao secundario" teste="novo-atendimento">+ Novo atendimento</SairDoAtendimento>
        </div>
        {aviso === "so-gestor" && <p className="mensagem aviso">Essa tela é só do gestor.</p>}
        {osSalva && (
          <div className="os-salva" role="status" data-teste="os-salva">
            <span className="icone">✓</span>
            <div>
              <strong>OS salva: {osSalva.bling_numero ? `nº ${osSalva.bling_numero} · ` : ""}{osSalva.codigo}</strong>
              <span>{osSalva.clientes?.nome}{osSalva.maquinas && <> · {osSalva.maquinas.marca} {osSalva.maquinas.modelo}{osSalva.maquinas.numero_serie ? ` · série ${osSalva.maquinas.numero_serie}` : ""}</>}</span>
              <span className="pequeno">A tela abaixo já está pronta para o próximo atendimento. <Link href={`/?os=${osSalva.id}`}>Ver esta OS</Link></span>
            </div>
          </div>
        )}
        {/* Gravar no Bling e avisar: prévia, Confirmar e luzes aqui mesmo (gestor, 22/12/2026). */}
        {osSalva && !envioAberto && <GravarEAvisar ordemId={osSalva.id} vendedor={vendedorParam} contato={contatoParam} />}
        {envioAberto && (
          <GravarEAvisar ordemId={envioAberto.ordem_id ?? ""} envioInicial={envioAberto} />
        )}
        {/* OS aberta e ainda fora do Bling: o mesmo cartão (voltar a uma OS que ficou para trás). */}
        {!osSalva && !envioAberto && osAtual && osAtual.situacao === "aguardando_bling" && !osAtual.bling_os_id && (
          <GravarEAvisar ordemId={osAtual.id as string} vendedor={vendedorParam} contato={contatoParam} voltar={`os=${osAtual.id}`} />
        )}
        {ok && <p className="mensagem ok" role="status">{ok}</p>}
        {erro && <p className="mensagem erro" role="alert">{erro}</p>}

        {/* 1. Cliente */}
        <section className="cartao passo" data-teste="passo-cliente">
          <h2><span className="n">1</span>Cliente</h2>
          {cliente ? (
            <>
            <div className="linha-maquina">
              <span>
                <strong>{cliente.nome}</strong>
                <span className="suave pequeno"> · {formatarCelular(cliente.celular)}
                  {cliente.documento && <> · {formatarDocumento(cliente.documento)}</>} · {cliente.codigo}
                  {cliente.bling_contato_id ? " · ligado ao Bling" : ""}</span>
              </span>
              <span className="pequeno">
                {linkKommoDoCliente(cliente) && (
                  <><a href={linkKommoDoCliente(cliente)!} target="_blank" rel="noopener noreferrer" data-teste="abrir-kommo-atendimento"><strong>Abrir no Kommo</strong></a> · </>
                )}
                <Link href={`/clientes/${cliente.id}`}>Ficha completa</Link> · <SairDoAtendimento teste="trocar-cliente">Trocar cliente</SairDoAtendimento>
              </span>
            </div>
            </>
          ) : (
            <>
              <BuscaAutomatica inicial={busca} placeholder="Digite celular, nome, CPF/CNPJ, série, nº da OS ou nota fiscal" />
              {resultado && (
                <>
                  {resultado.os.length > 0 && (
                    <>
                      <h3>OS com esse número</h3>
                      <ul className="lista-simples" data-teste="os-achadas">
                        {resultado.os.map((o) => (
                          <li key={o.chave} className="linha-maquina">
                            <span>
                              <strong>{o.rotulo}</strong>
                               <span className={`sit ${classeSituacao(SITUACOES[o.situacao] ?? o.situacao)}`}>{SITUACOES[o.situacao] ?? o.situacao}</span><span className="suave pequeno">{o.clienteNome && <> · {o.clienteNome}</>}</span>
                            </span>
                            {o.ordemId ? (
                              <Link className="botao" href={`/?os=${o.ordemId}`}>Abrir OS</Link>
                            ) : o.clienteId ? (
                              <Link className="botao" href={`/?cliente=${o.clienteId}`}>Atender</Link>
                            ) : o.contatoBlingId ? (
                              <form action={trazerDoBling}>
                                <input type="hidden" name="bling_id" value={o.contatoBlingId} />
                                <input type="hidden" name="termo" value={busca} />
                                <input type="hidden" name="voltar" value="atendimento" />
                                <button type="submit" className="secundario">Trazer cliente do Bling e atender</button>
                              </form>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {resultado.remessa.length > 0 && (
                    <div className="bloco-remessa" data-teste="remessa-achada">
                      <h3>NF / remessa {resultado.remessa[0].notaFiscal}: {resultado.remessa.length} {resultado.remessa.length === 1 ? "máquina" : "máquinas"}</h3>
                      <ul className="lista-simples">
                        {resultado.remessa.map((o) => (
                          <li key={o.ordemId} className="linha-maquina">
                            <span>
                              <strong>{o.maquina}</strong>{" "}
                              <span className={`sit ${classeSituacao(SITUACOES[o.situacao] ?? o.situacao)}`}>{SITUACOES[o.situacao] ?? o.situacao}</span>
                              <span className="suave pequeno"> · {o.codigo}{o.clienteNome && <> · {o.clienteNome}</>}</span>
                            </span>
                            <Link className="botao" href={`/?os=${o.ordemId}`}>Abrir OS</Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {resultado.clientes.length > 0 && (
                    <ul className="lista-simples" data-teste="clientes-achados">
                      {resultado.clientes.map((c) => (
                        <li key={c.id} className="linha-maquina">
                          <span>
                            <strong>{c.nome}</strong>
                            <span className="suave pequeno"> · {formatarCelular(c.celular)}
                              {c.documento && <> · {formatarDocumento(c.documento)}</>} · {c.codigo}</span>
                          </span>
                          <Link className="botao" href={`/?cliente=${c.id}`}>Atender</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {resultado.maquinas.length > 0 && (
                    <>
                      <h3>Máquinas com essa série</h3>
                      <ul className="lista-simples">
                        {resultado.maquinas.map((m) => (
                          <li key={m.id}>
                            <form action={iniciarAtendimento} className="linha-acao">
                              <input type="hidden" name="maquina_id" value={m.id} />
                              <input type="hidden" name="cliente_id" value={m.clientes?.id ?? ""} />
                              <input type="hidden" name="voltar" value="atendimento" />
                              <span><strong>{m.marca} {m.modelo}</strong>
                                <span className="suave pequeno"> · série {m.numero_serie} · dono: {m.clientes?.nome ?? "?"}</span></span>
                              <button type="submit" className="secundario">Atender esta máquina</button>
                            </form>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {busca.length >= 3 && (
                    <div data-teste="resultado-bling">
                      {resultado.erroBling ? (
                        <p className="suave pequeno">Bling: {resultado.erroBling}</p>
                      ) : resultado.soNoBling.length > 0 ? (
                        <>
                          <h3>Só no Bling ({resultado.soNoBling.length})</h3>
                          <ul className="lista-simples">
                            {resultado.soNoBling.map((c) => (
                              <li key={c.bling_id}>
                                <form action={trazerDoBling} className="linha-acao">
                                  <input type="hidden" name="bling_id" value={c.bling_id} />
                                  <input type="hidden" name="termo" value={busca} />
                                  <input type="hidden" name="voltar" value="atendimento" />
                                  <span>
                                    <strong>{c.nome}</strong>
                                    <span className="suave pequeno">
                                      {c.fantasia && c.fantasia !== c.nome && <> · {c.fantasia}</>}
                                      {(c.celular || c.telefone) && <> · {c.celular || c.telefone}</>}
                                      {c.documento && <> · {formatarDocumento(c.documento)}</>} · Bling {c.bling_id}
                                    </span>
                                  </span>
                                  <button type="submit" className="secundario">Trazer do Bling e atender</button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : null}
                    </div>
                  )}
                  <p className="suave pequeno">
                    {nadaAchado ? "Nenhum cliente com essa busca: preencha o cliente novo abaixo." : "Se não for nenhum destes, preencha o cliente novo abaixo."}
                  </p>
                </>
              )}
              {!resultado && <p className="suave pequeno">Cliente que já veio antes: busque aqui (sistema e Bling). Cliente novo: preencha abaixo.</p>}
            </>
          )}
        </section>

        {/* 2. Máquina */}
        {cliente && osAtual && (
          <section className="cartao passo" data-teste="passo-maquina">
            <h2 className="sec-maquina"><span className="n">2</span>Máquina</h2>
            <div className="linha-maquina">
              <span>
                <strong>{tipoVisivel(maquinaAtual?.tipo)} {maquinaAtual?.marca} {maquinaAtual?.modelo}</strong>
                <span className="suave pequeno"> · {maquinaAtual?.sem_serie ? "sem série" : `série ${maquinaAtual?.numero_serie}`}
                  {" · "}{TENSOES.find((t) => t.valor === maquinaAtual?.tensao)?.rotulo ?? maquinaAtual?.tensao}</span>
              </span>
              <span className="pequeno"><Link href={`/?cliente=${cliente.id}`}>Outra máquina deste cliente</Link></span>
            </div>
            {/* Biblioteca técnica da máquina da OS (gestor, 15/12). */}
            {/* Estimativa de gasto do modelo também na OS aberta (gestor, 16/12). */}
            <LinhaEstimativa r={estimativaDaOs} />
            <BibliotecaTecnica achado={bibliotecaDaOs} mostrarVazio />
          </section>
        )}
        {entradaNova && (
          <EntradaNova
            cliente={cliente ? { id: cliente.id as string, nome: cliente.nome as string } : null}
            inicialCliente={inicialCliente}
            maquinas={maquinas}
            catalogo={catalogo.catalogo}
            avisoCatalogo={catalogo.aviso}
            servicos={servicos}
            osAnteriores={osAnteriores}
            clienteNoBling={Boolean(cliente?.bling_contato_id)}
            avisosBling={avisosBling}
            contatos={contatos}
            entradas={entradas}
            concluidas={concluidas}
            agenda={agenda ? <PrazoOrcamento agenda={agenda} gestor={eu.perfil === "gestor"} /> : null}
            maquinaInicial={maquinaParam && UUID.test(maquinaParam) ? maquinaParam : undefined}
          />
        )}

        {/* 3. Atendimento: abre aqui mesmo, sem sair da tela */}
        {osAtual ? (
          <section className="passo-os" data-teste="passo-os">
            <PainelOS id={osAtual.id as string} />
          </section>
        ) : null}
        <QuadroHoje hoje={enviosHoje} semAviso={gravadasHoje} tela="atendimento" linkLuzes={(id) => `/?envio=${id}`} destaque={envioAberto?.id} />
      </div>

      {/* Perfil do cliente sempre à direita (gestor, 08/12); cliente novo escreve e grava ao abrir a OS. */}
      <aside className="cartao perfil-lateral" data-teste="perfil-lateral">
        {cliente
          ? <PerfilCliente clienteId={cliente.id as string} notas={notasCliente} nomes={nomesEquipe} />
          : <PerfilNovo form="form-entrada" />}
      </aside>
    </div>
  );
}
