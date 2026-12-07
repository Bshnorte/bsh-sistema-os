import Link from "next/link";
import { buscarContatosBling, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";
import { ligarAoBling } from "../acoes-bling";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { CATEGORIAS_NOTA, formatarCelular, formatarCep, formatarDocumento, TENSOES, dataHora, tipoVisivel } from "@/lib/formatos";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import FormCliente from "../FormCliente";
import FormMaquina from "@/app/(sistema)/maquinas/FormMaquina";
import { adicionarContato, adicionarNota, desativarContato } from "../acoes";
import { iniciarAtendimento } from "@/app/(sistema)/atendimentos/acoes";
import { reais, SITUACOES } from "@/lib/atendimento";
import { carregarCatalogo } from "@/lib/catalogo-servidor";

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
  searchParams: Promise<{ ok?: string; erro?: string; editar?: string; maquina?: string; nova?: string; bling?: string }>;
}) {
  await usuarioAtual();
  const { id } = await params;
  const { ok, erro, editar, maquina: maquinaAberta, nova, bling } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await clienteDaSessao();
  const [{ data: cliente }, { data: contatos }, { data: maquinas }, { data: ordens }, { catalogo, aviso: avisoCatalogo }] = await Promise.all([
    supabase.from("clientes").select("*").eq("id", id).maybeSingle(),
    supabase.from("contatos_cliente").select("*").eq("cliente_id", id).order("ativo", { ascending: false }).order("criado_em"),
    supabase.from("maquinas").select("*").eq("cliente_id", id).order("criado_em"),
    supabase.from("ordens_servico").select("id, codigo, maquina_id, situacao, criado_em, bling_numero").eq("cliente_id", id).order("criado_em", { ascending: false }),
    carregarCatalogo(),
  ]);
  const listaOrdens = (ordens ?? []) as { id: string; codigo: string; maquina_id: string; situacao: string; criado_em: string; bling_numero: string | null }[];
  if (!cliente) notFound();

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

  return (
    <>
      <p className="pequeno"><Link href="/clientes">← Clientes</Link></p>
      <div className="cabecalho-ficha">
        <div>
          <h1>{cliente.nome}</h1>
          <p className="suave pequeno">{cliente.codigo} · {cliente.tipo_pessoa === "juridica" ? "Empresa" : "Pessoa física"}</p>
        </div>
        <Link className="botao" href={`/?cliente=${id}`}>Atender este cliente</Link>
      </div>
      {ok && <p className="mensagem ok" role="status">{ok}</p>}
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}

      <div className="ficha-2col">
      <div className="coluna">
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
        <h2>Notas do cliente</h2>
        <p className="suave pequeno">Preferências, reclamações, elogios e pontos de atenção. Ficam no cliente e nunca são apagadas.</p>
        <form action={adicionarNota}>
          <input type="hidden" name="cliente_id" value={id} />
          <div className="opcoes">
            {Object.entries(CATEGORIAS_NOTA).map(([valor, rotulo], i) => (
              <label key={valor}><input type="radio" name="categoria" value={valor} defaultChecked={i === 0} /> {rotulo}</label>
            ))}
          </div>
          <label htmlFor="nota-texto">Nota</label>
          <textarea id="nota-texto" name="texto" required minLength={2} maxLength={1000} />
          <div className="acoes"><button type="submit">Registrar nota</button></div>
        </form>
      </div>

      </div>
      <div className="coluna">
      <div className="cartao" id="maquinas">
        <h2>Máquinas ({listaMaquinas.length})</h2>
        {listaMaquinas.length === 0 && <p className="suave">Nenhuma máquina registrada. Para abrir a OS, cadastre a máquina abaixo.</p>}
        {listaMaquinas.map((m) => {
          const ordensDela = listaOrdens.filter((o) => o.maquina_id === m.id);
          const rascunho = ordensDela.find((o) => o.situacao === "rascunho");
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
                {rascunho ? (
                  <Link className="botao" href={`/?os=${rascunho.id}`}>Abrir rascunho do atendimento</Link>
                ) : (
                  <form action={iniciarAtendimento}>
                    <input type="hidden" name="maquina_id" value={m.id} />
                    <input type="hidden" name="cliente_id" value={id} />
                    <button type="submit" data-teste="nova-os">Nova OS</button>
                  </form>
                )}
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
        <details className="maquina-item" open={Boolean(nova) || listaMaquinas.length === 0}>
          <summary><strong>+ Adicionar máquina</strong></summary>
          <p className="suave pequeno">Marca + número de série identificam a máquina. Se ela já estiver registrada, o sistema mostra a que existe em vez de criar outra.</p>
          <FormMaquina modo="nova" clienteId={id} clienteNome={cliente.nome} catalogo={catalogo} avisoCatalogo={avisoCatalogo} />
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
