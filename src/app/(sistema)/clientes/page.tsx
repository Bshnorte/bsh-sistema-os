import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, formatarDocumento } from "@/lib/formatos";
import { buscarContatosBling, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";
import { trazerDoBling } from "./acoes-bling";

type Cliente = { id: string; codigo: string; nome: string; celular: string; documento: string | null };
type Maquina = {
  id: string;
  codigo: string;
  marca: string;
  modelo: string;
  numero_serie: string | null;
  clientes: { id: string; nome: string } | null;
};

export default async function Clientes({ searchParams }: { searchParams: Promise<{ termo?: string; erro?: string }> }) {
  await usuarioAtual();
  const { termo = "", erro } = await searchParams;
  const busca = termo.trim();

  let clientes: Cliente[] = [];
  let maquinas: Maquina[] = [];
  let doBling: ContatoBling[] = [];
  let ligadosAoBling = new Map<number, string>();
  let erroBling = "";
  if (busca.length >= 2) {
    const supabase = await clienteDaSessao();
    const serie = busca.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const [rc, rm] = await Promise.all([
      supabase.rpc("buscar_clientes", { p_termo: busca }),
      serie.length >= 3
        ? supabase
            .from("maquinas")
            .select("id, codigo, marca, modelo, numero_serie, clientes(id, nome)")
            .or(`serie_normalizada.eq.${serie},codigo.eq.${busca.toUpperCase().replace(/[^A-Z0-9-]/g, "")}`)
            .limit(20)
        : Promise.resolve({ data: [] }),
    ]);
    clientes = (rc.data ?? []) as Cliente[];
    maquinas = (rm.data ?? []) as unknown as Maquina[];

    // CA-04: procura também no Bling (só leitura).
    if (busca.length >= 3) {
      try {
        doBling = await buscarContatosBling(busca);
        if (doBling.length) {
          const { data: ligados } = await supabase
            .from("clientes")
            .select("id, bling_contato_id")
            .in("bling_contato_id", doBling.map((c) => c.bling_id));
          ligadosAoBling = new Map((ligados ?? []).map((l) => [Number(l.bling_contato_id), l.id as string]));
        }
      } catch (e) {
        erroBling = mensagemErroBling(e);
      }
    }
  }
  const soNoBling = doBling.filter((c) => !ligadosAoBling.has(c.bling_id));

  return (
    <>
      <h1>Clientes e máquinas</h1>
      <p className="suave">Busque pelo celular, nome, CPF/CNPJ ou número de série antes de cadastrar, para não duplicar.</p>

      <form className="busca cartao" action="/clientes" role="search">
        <input name="termo" defaultValue={busca} placeholder="Celular, nome, CPF/CNPJ ou série" aria-label="Buscar" autoFocus />
        <button type="submit">Buscar</button>
      </form>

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
