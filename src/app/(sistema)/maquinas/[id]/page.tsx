import Link from "next/link";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, TENSOES, tipoVisivel } from "@/lib/formatos";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import FormMaquina from "../FormMaquina";
import { carregarCatalogo } from "@/lib/catalogo-servidor";

export default async function FichaMaquina({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; editar?: string }>;
}) {
  await usuarioAtual();
  const { id } = await params;
  const { ok, editar } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await clienteDaSessao();
  const { data: m } = await supabase
    .from("maquinas")
    .select("*, clientes(id, nome, celular)")
    .eq("id", id)
    .maybeSingle();
  if (!m) notFound();
  const dono = m.clientes as { id: string; nome: string; celular: string };
  const { catalogo, aviso: avisoCatalogo } = editar ? await carregarCatalogo() : { catalogo: [], aviso: undefined };

  return (
    <>
      <p className="pequeno"><Link href={`/clientes/${dono.id}`}>← {dono.nome}</Link></p>
      <h1>{m.marca} {m.modelo}</h1>
      <p className="suave pequeno">{m.codigo}{tipoVisivel(m.tipo) && ` · ${tipoVisivel(m.tipo)}`}</p>
      {ok && <p className="mensagem ok" role="status">{ok}</p>}
      {/* Marcus, 16/12: da ficha volta direto ao Atendimento com esta máquina marcada. */}
      <p className="acoes"><Link className="botao" href={`/?cliente=${dono.id}&maquina=${id}`} data-teste="atendimento-desta-maquina">Abrir atendimento desta máquina</Link></p>

      <div className="cartao">
        <div className="cabecalho-ficha">
          <h2>Dados da máquina</h2>
          {!editar && <Link href={`/maquinas/${id}?editar=1`} className="pequeno">Editar</Link>}
        </div>
        {editar ? (
          <FormMaquina
            modo="editar"
            id={id}
            clienteId={dono.id}
            clienteNome={dono.nome}
            inicial={{
              marca: m.marca,
              modelo: m.modelo,
              modelo_a_conferir: m.modelo_a_conferir,
              tipo: m.tipo,
              sem_serie: m.sem_serie,
              numero_serie: m.numero_serie ?? "",
              tensao: m.tensao,
              servico_bling_id: m.servico_bling_id,
              codigo_produto: m.codigo_produto ?? "",
            }}
            catalogo={catalogo}
            avisoCatalogo={avisoCatalogo}
          />
        ) : (
          <div className="campos-2">
            <p><span className="suave pequeno">Série</span><br />{m.sem_serie ? "Sem série legível" : m.numero_serie}</p>
            <p><span className="suave pequeno">Código da máquina (plaqueta)</span><br />{m.codigo_produto || "—"}</p>
            <p><span className="suave pequeno">Tensão</span><br />{TENSOES.find((t) => t.valor === m.tensao)?.rotulo ?? m.tensao}</p>
            <p>
              <span className="suave pequeno">Modelo</span><br />{m.modelo}
              {m.modelo_a_conferir && <> <span className="etiqueta">a conferir</span></>}
            </p>
            <p><span className="suave pequeno">Dono atual</span><br />
              <Link href={`/clientes/${dono.id}`}>{dono.nome}</Link> · {formatarCelular(dono.celular)}</p>
          </div>
        )}
      </div>

      <div className="cartao">
        <h2>Ordens de serviço</h2>
        <p className="suave pequeno">As OS desta máquina aparecem aqui a partir da recepção (próximos pedaços).</p>
      </div>

      <div className="cartao">
        <h2>Histórico da máquina</h2>
        <LinhaDoTempo maquinaId={id} />
      </div>
    </>
  );
}
