import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { dataHora, formatarCelular, formatarDocumento, soDigitos } from "@/lib/formatos";
import { reais } from "@/lib/atendimento";
import { buscarClientesEMaquinas, type ResultadoBusca } from "@/lib/busca-clientes";
import { carregarCatalogo } from "@/lib/catalogo-servidor";
import FormCliente from "./clientes/FormCliente";
import BuscaAutomatica from "@/componentes/BuscaAutomatica";
import FormMaquina from "./maquinas/FormMaquina";
import { ligarAoBling, trazerDoBling } from "./clientes/acoes-bling";
import { buscarContatosBling, lerOsDoContato, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";
import { SITUACOES } from "@/lib/atendimento";
import { iniciarAtendimento } from "./atendimentos/acoes";
import PainelOS from "./atendimentos/PainelOS";
import { TENSOES } from "@/lib/formatos";

// Tela principal: o ATENDIMENTO (decisão do gestor em 07/12/2026).
// Cliente, máquina e atendimento na mesma tela, de cima para baixo.

const UUID = /^[0-9a-f-]{36}$/i;

function dataCurta(d: string | null): string {
  if (!d) return "";
  const [a, m, dia] = d.slice(0, 10).split("-");
  return `${dia}/${m}/${a}`;
}

type Maquina = {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  numero_serie: string | null;
  sem_serie: boolean;
  servico_bling_id: number | null;
};
type OsDoBling = {
  bling_id: number;
  numero: string;
  data: string | null;
  data_conclusao: string | null;
  situacao_nome: string | null;
  equipamento: string | null;
  numero_serie: string | null;
  problema: string | null;
  total: number | null;
};
type OsLocal = { id: string; codigo: string; situacao: string; criado_em: string; bling_numero: string | null };
type EmAndamento = {
  id: string;
  codigo: string;
  criado_em: string;
  clientes: { nome: string } | null;
  maquinas: { marca: string; modelo: string } | null;
};

export default async function TelaAtendimento({
  searchParams,
}: {
  searchParams: Promise<{ termo?: string; cliente?: string; os?: string; ok?: string; erro?: string; aviso?: string }>;
}) {
  await usuarioAtual();
  const { termo = "", cliente: clienteParam, os: osParam, ok, erro, aviso } = await searchParams;
  const busca = termo.trim();
  const supabase = await clienteDaSessao();

  // Atendimento aberto nesta tela (tudo numa tela só: cliente, máquina e OS).
  const { data: osAtual } = osParam && UUID.test(osParam)
    ? await supabase.from("ordens_servico").select("id, cliente_id, maquina_id").eq("id", osParam).maybeSingle()
    : { data: null };
  const { data: maquinaAtual } = osAtual
    ? await supabase.from("maquinas").select("tipo, marca, modelo, numero_serie, sem_serie, tensao").eq("id", osAtual.maquina_id).maybeSingle()
    : { data: null };
  const clienteId = osAtual ? (osAtual.cliente_id as string) : clienteParam && UUID.test(clienteParam) ? clienteParam : null;
  const [{ data: cliente }, { data: andamento }] = await Promise.all([
    clienteId
      ? supabase.from("clientes").select("id, codigo, nome, celular, documento, bling_contato_id").eq("id", clienteId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("ordens_servico")
      .select("id, codigo, criado_em, clientes(nome), maquinas(marca, modelo)")
      .eq("situacao", "rascunho")
      .order("criado_em", { ascending: false })
      .limit(15),
  ]);
  const emAndamento = (andamento ?? []) as unknown as EmAndamento[];

  // Passo 1: busca (só enquanto não há cliente escolhido).
  let resultado: ResultadoBusca | null = null;
  if (!cliente && busca.length >= 2) resultado = await buscarClientesEMaquinas(busca);

  // Passo 2: máquinas do cliente e catálogo do Bling.
  let maquinas: Maquina[] = [];
  let rascunhoDaMaquina = new Map<string, string>();
  let catalogo: Awaited<ReturnType<typeof carregarCatalogo>> = { catalogo: [] };
  // Histórico do cliente: OS do Bling (só leitura) e atendimentos do sistema.
  let historicoBling: OsDoBling[] = [];
  let historicoLocal: OsLocal[] = [];
  let candidatosBling: ContatoBling[] = [];
  let avisoBling = "";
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
    const [{ data: hb }, { data: hl }] = await Promise.all([
      contato
        ? supabase.from("os_bling").select("bling_id, numero, data, data_conclusao, situacao_nome, equipamento, numero_serie, problema, total")
            .eq("contato_bling_id", contato).order("data", { ascending: false }).limit(10)
        : Promise.resolve({ data: [] }),
      supabase.from("ordens_servico").select("id, codigo, situacao, criado_em, bling_numero").eq("cliente_id", cliente.id)
        .order("criado_em", { ascending: false }).limit(10),
    ]);
    historicoBling = (hb ?? []) as OsDoBling[];
    historicoLocal = (hl ?? []) as OsLocal[];
    const [{ data: lista }, { data: rascunhos }, cat] = await Promise.all([
      supabase.from("maquinas").select("id, marca, modelo, tipo, numero_serie, sem_serie, servico_bling_id").eq("cliente_id", cliente.id).order("criado_em"),
      supabase.from("ordens_servico").select("id, maquina_id").eq("cliente_id", cliente.id).eq("situacao", "rascunho"),
      carregarCatalogo(),
    ]);
    maquinas = (lista ?? []) as Maquina[];
    rascunhoDaMaquina = new Map((rascunhos ?? []).map((r) => [r.maquina_id as string, r.id as string]));
    catalogo = cat;
  }

  const digitos = soDigitos(busca);
  const inicialCliente = digitos.length >= 10 ? { celular: digitos } : busca && !digitos ? { nome: busca } : {};

  return (
    <div className={`tela-atendimento${cliente ? " com-historico" : ""}${osAtual ? " com-os" : ""}`}>
      {cliente && (
    <aside className="cartao historico-cliente" data-teste="historico-cliente">
      {cliente.bling_contato_id ? (
        <>
          <h2>Atendimentos anteriores no Bling ({historicoBling.length}{historicoBling.length === 10 ? ", os 10 mais recentes" : ""})</h2>
          {historicoBling.length === 0 ? (
            <p className="suave pequeno">{avisoBling || "Nenhuma OS deste contato no Bling."}</p>
          ) : (
            <ul className="lista-historico">
              {historicoBling.map((o) => (
                <li key={o.bling_id}>
                  <strong>OS {o.numero}</strong> <span className="suave">· {o.situacao_nome ?? ""}{o.total === null ? "" : ` · ${reais(Number(o.total))}`}</span><br />
                  <span className="suave">Entrada {dataCurta(o.data) || "?"}{o.data_conclusao ? ` · concluída ${dataCurta(o.data_conclusao)}` : ""}</span><br />
                  {o.equipamento ?? ""}
                  {o.numero_serie && o.numero_serie !== o.equipamento ? <span className="suave"> · série {o.numero_serie}</span> : null}
                  {o.problema && <><br /><span className="suave">Defeito:</span> {o.problema}</>}
                </li>
              ))}
            </ul>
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
              <span className="suave">({SITUACOES[o.situacao] ?? o.situacao})</span></span>
          ))}
        </p>
      )}
    </aside>
      )}
      <div className="coluna-principal">
        <div className="cabecalho-ficha">
          <h1>Atendimento</h1>
          {(cliente || osAtual) && <Link className="botao secundario" href="/">+ Novo atendimento</Link>}
        </div>
        {aviso === "so-gestor" && <p className="mensagem aviso">Essa tela é só do gestor.</p>}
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
                <Link href={`/clientes/${cliente.id}`}>Ficha completa</Link> · <Link href="/">Trocar cliente</Link>
              </span>
            </div>
            </>
          ) : (
            <>
              <BuscaAutomatica inicial={busca} placeholder="Digite celular, nome, CPF/CNPJ ou série da máquina" />
              {resultado && (
                <>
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
                  {resultado.clientes.length === 0 && resultado.soNoBling.length === 0 && (
                    <p className="suave">Nenhum cliente com essa busca. Cadastre abaixo.</p>
                  )}
                  <details className="maquina-item" open={resultado.clientes.length === 0 && resultado.soNoBling.length === 0} data-teste="cliente-novo">
                    <summary><strong>+ Cliente novo</strong> <span className="suave pequeno">(só nome e celular são obrigatórios)</span></summary>
                    <FormCliente modo="novo" inicial={inicialCliente} voltar="atendimento" />
                  </details>
                </>
              )}
              {!resultado && <p className="suave pequeno">Busque antes de cadastrar, para não duplicar. A busca olha o sistema e o Bling.</p>}
            </>
          )}
        </section>

        {/* 2. Máquina */}
        {cliente && osAtual && (
          <section className="cartao passo" data-teste="passo-maquina">
            <h2><span className="n">2</span>Máquina</h2>
            <div className="linha-maquina">
              <span>
                <strong>{maquinaAtual?.tipo} {maquinaAtual?.marca} {maquinaAtual?.modelo}</strong>
                <span className="suave pequeno"> · {maquinaAtual?.sem_serie ? "sem série" : `série ${maquinaAtual?.numero_serie}`}
                  {" · "}{TENSOES.find((t) => t.valor === maquinaAtual?.tensao)?.rotulo ?? maquinaAtual?.tensao}</span>
              </span>
              <span className="pequeno"><Link href={`/?cliente=${cliente.id}`}>Outra máquina deste cliente</Link></span>
            </div>
          </section>
        )}
        {cliente && !osAtual && (
          <section className="cartao passo" data-teste="passo-maquina">
            <h2><span className="n">2</span>Máquina</h2>
            {maquinas.length > 0 ? (
              <ul className="lista-simples">
                {maquinas.map((m) => {
                  const rascunho = rascunhoDaMaquina.get(m.id);
                  const doCatalogo = catalogo.catalogo.find((c) => c.servicoId === m.servico_bling_id);
                  return (
                    <li key={m.id} className="linha-maquina">
                      <span>
                        <strong>{m.marca} {m.modelo}</strong>
                        <span className="suave pequeno"> · {m.tipo} · {m.sem_serie ? "sem série" : `série ${m.numero_serie}`}</span>
                        {doCatalogo && <span className="pequeno"> · orçamento {reais(doCatalogo.preco)}</span>}
                      </span>
                      {rascunho ? (
                        <Link className="botao" href={`/?os=${rascunho}`}>Continuar atendimento</Link>
                      ) : (
                        <form action={iniciarAtendimento}>
                          <input type="hidden" name="maquina_id" value={m.id} />
                          <input type="hidden" name="cliente_id" value={cliente.id} />
                          <input type="hidden" name="voltar" value="atendimento" />
                          <button type="submit" data-teste="nova-os">Atender esta máquina</button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="suave">Este cliente ainda não tem máquina. Cadastre abaixo.</p>
            )}
            <details className="maquina-item" open={maquinas.length === 0} data-teste="maquina-nova">
              <summary><strong>+ Máquina nova</strong> <span className="suave pequeno">(procure na tabela de serviços do Bling)</span></summary>
              <FormMaquina modo="nova" clienteId={cliente.id} clienteNome={cliente.nome} catalogo={catalogo.catalogo}
                avisoCatalogo={catalogo.aviso} voltar="atendimento" />
            </details>
          </section>
        )}

        {/* 3. Atendimento: abre aqui mesmo, sem sair da tela */}
        {osAtual ? (
          <section className="passo-os" data-teste="passo-os">
            <PainelOS id={osAtual.id as string} />
          </section>
        ) : (
          <section className="cartao passo futuro" data-teste="passo-os-vazio">
            <h2><span className="n">3</span>Atendimento</h2>
            <p className="suave pequeno">
              {cliente ? "Escolha ou cadastre a máquina: o atendimento abre aqui mesmo." : "Primeiro escolha o cliente."}
            </p>
            <div className="esqueleto-os" aria-hidden="true">
              <span>Tipo de atendimento</span><span>Defeito relatado</span><span>Condição e acessórios</span>
              <span>Fotos</span><span>Serviço e taxa</span><span>Abrir OS</span>
            </div>
          </section>
        )}
      </div>

      {!osAtual && (
      <aside className="cartao em-andamento" data-teste="em-andamento">
        <h2>Em andamento ({emAndamento.length})</h2>
        {emAndamento.length === 0 ? (
          <p className="suave pequeno">Nenhum atendimento aberto.</p>
        ) : (
          <ul className="lista-simples pequeno">
            {emAndamento.map((r) => (
              <li key={r.id}>
                <Link href={`/?os=${r.id}`}><strong>{r.clientes?.nome ?? r.codigo}</strong></Link><br />
                <span className="suave">{r.maquinas ? `${r.maquinas.marca} ${r.maquinas.modelo}` : ""} · {r.codigo} · {dataHora(r.criado_em)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="pequeno" style={{ marginTop: "1rem" }}><Link href="/clientes">Consultar clientes e máquinas</Link></p>
      </aside>
      )}
    </div>
  );
}
