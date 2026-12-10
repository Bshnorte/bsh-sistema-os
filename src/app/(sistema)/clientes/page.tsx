import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { formatarCelular, formatarDocumento } from "@/lib/formatos";
import { buscarClientesEMaquinas } from "@/lib/busca-clientes";
import BuscaAutomatica from "@/componentes/BuscaAutomatica";
import { trazerDoBling } from "./acoes-bling";
import { VoltarAoCliente } from "@/componentes/ClienteAtual";

export default async function Clientes({ searchParams }: { searchParams: Promise<{ termo?: string; erro?: string }> }) {
  await usuarioAtual();
  const { termo = "", erro } = await searchParams;
  const busca = termo.trim();

  const { clientes, maquinas, doBling, soNoBling, erroBling } = await buscarClientesEMaquinas(busca);

  return (
    <>
      {/* Gestor, 10/12: com um cliente em atendimento, Clientes abre direto a ficha dele. */}
      {!busca && !erro && <VoltarAoCliente para="clientes" />}
      <h1>Clientes e máquinas</h1>
      <p className="suave">Busque pelo celular, nome, CPF/CNPJ ou número de série antes de cadastrar, para não duplicar.</p>

      <div className="cartao">
        <BuscaAutomatica inicial={busca} placeholder="Digite celular, nome, CPF/CNPJ ou série" />
      </div>

      {erro && <p className="mensagem erro" role="alert">{erro}</p>}

      {busca.length >= 2 && (
        <div className="cartao">
          <h2>Clientes encontrados ({clientes.length})</h2>
          {clientes.length === 0 ? (
            <p className="suave">Nenhum cliente encontrado.</p>
          ) : (
            <ul className="lista-simples">
              {clientes.map((c) => (
                <li key={c.id}>
                  <Link href={`/clientes/${c.id}`}><strong>{c.nome}</strong></Link>
                  <span className="suave pequeno"> · {formatarCelular(c.celular)}
                    {c.documento && <> · {formatarDocumento(c.documento)}</>} · {c.codigo}</span>
                </li>
              ))}
            </ul>
          )}
          {maquinas.length > 0 && (
            <>
              <h2 style={{ marginTop: "1rem" }}>Máquinas com essa série</h2>
              <ul className="lista-simples">
                {maquinas.map((m) => (
                  <li key={m.id}>
                    <Link href={`/maquinas/${m.id}`}><strong>{m.marca} {m.modelo}</strong></Link>
                    <span className="suave pequeno"> · série {m.numero_serie} · dono: {m.clientes?.nome ?? "?"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {busca.length >= 3 && (
            <div data-teste="resultado-bling">
              <h2 style={{ marginTop: "1rem" }}>Só no Bling ({erroBling ? "—" : soNoBling.length})</h2>
              {erroBling ? (
                <p className="suave pequeno">{erroBling}</p>
              ) : soNoBling.length === 0 ? (
                <p className="suave pequeno">
                  {doBling.length ? "Os contatos achados no Bling já estão na base nova (na lista acima)." : "Nenhum contato no Bling com essa busca."}
                </p>
              ) : (
                <>
                  <p className="suave pequeno">Clientes que existem no Bling e ainda não estão aqui. Trazer não cria nada no Bling: usa o mesmo contato.</p>
                  <ul className="lista-simples">
                    {soNoBling.map((c) => (
                      <li key={c.bling_id}>
                        <form action={trazerDoBling} className="linha-acao">
                          <input type="hidden" name="bling_id" value={c.bling_id} />
                          <input type="hidden" name="termo" value={busca} />
                          <span>
                            <strong>{c.nome}</strong>
                            <span className="suave pequeno">
                              {c.fantasia && c.fantasia !== c.nome && <> · {c.fantasia}</>}
                              {(c.celular || c.telefone) && <> · {c.celular || c.telefone}</>}
                              {c.documento && <> · {formatarDocumento(c.documento)}</>} · Bling {c.bling_id}
                            </span>
                          </span>
                          <button type="submit" className="secundario">Trazer do Bling</button>
                        </form>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          <div className="acoes">
            <Link className="botao" href={`/clientes/novo?termo=${encodeURIComponent(busca)}`}>Cadastrar cliente novo</Link>
          </div>
        </div>
      )}

      {busca.length < 2 && (
        <div className="acoes">
          <Link className="botao secundario" href="/clientes/novo">Cadastrar cliente novo</Link>
        </div>
      )}
    </>
  );
}
