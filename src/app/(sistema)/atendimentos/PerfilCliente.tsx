import { CATEGORIAS_NOTA, SITUACOES_OPORTUNIDADE } from "@/lib/formatos";
import { mudarOportunidade } from "./acoes-perfil";
import AnotarPerfil from "./AnotarPerfil";

export type NotaCliente = {
  id: string;
  tipo: string;
  texto: string;
  produto: string | null;
  status: string | null;
  criado_em: string;
  criado_por: string | null;
  status_em: string | null;
};

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });

/**
 * Coluna da direita (gestor, 08/12): perfil do cliente em cima (campo para
 * acrescentar e as anotações acumuladas, mais nova primeiro) e oportunidades
 * de venda logo abaixo. Tudo manual: sem IA e sem sugestão automática.
 */
export default function PerfilCliente({ clienteId, notas, nomes }: { clienteId: string; notas: NotaCliente[]; nomes: Map<string, string> }) {
  const oportunidades = notas.filter((n) => n.tipo === "oportunidade");
  const pendentes = oportunidades.filter((n) => n.status === "aberta" || n.status === "oferecida");
  const encerradas = oportunidades.filter((n) => n.status === "aceitou" || n.status === "nao_quis");
  const perfil = notas.filter((n) => n.tipo !== "oportunidade");
  const alerta = perfil.find((n) => n.tipo === "reclamacao" || n.tipo === "atencao");
  const quem = (id: string | null) => (id && nomes.get(id)) || "equipe";

  const item = (n: NotaCliente) => (
    <li key={n.id} className={`nota-perfil nota-${n.tipo}`} data-teste="nota-perfil">
      <span className="etiqueta">{CATEGORIAS_NOTA[n.tipo] ?? "Nota"}</span> {n.texto}
      <br /><span className="suave pequeno">{dataCurta(n.criado_em)} · {quem(n.criado_por)}</span>
    </li>
  );

  return (
    <>
      <section className="bloco-perfil" data-teste="perfil-cliente">
        <h2>Perfil do cliente <span className="suave pequeno">({perfil.length} {perfil.length === 1 ? "anotação" : "anotações"})</span></h2>
        <p className="suave pequeno" style={{ margin: "0 0 6px" }}>Características do cliente. Acrescente algo a cada visita: o que ele gosta, a profissão, o tipo de obra.</p>
        <AnotarPerfil clienteId={clienteId} />
        {alerta && (
          <p className={`alerta-perfil nota-${alerta.tipo}`} data-teste="alerta-perfil">
            ⚠ <strong>{alerta.tipo === "reclamacao" ? "Última reclamação" : "Atenção"} ({dataCurta(alerta.criado_em)}):</strong> {alerta.texto}
          </p>
        )}
        {perfil.length === 0 ? (
          <p className="suave pequeno">Nada anotado ainda.</p>
        ) : (
          <ul className="lista-perfil">{perfil.map(item)}</ul>
        )}
      </section>
      <section className="bloco-oportunidades" data-teste="oportunidades">
        <h2>Oportunidades de venda {pendentes.length > 0 && <span className="contador">{pendentes.length}</span>}</h2>
        {pendentes.length === 0 && <p className="suave pequeno">Nenhuma em aberto. Para anotar, marque &quot;Oportunidade&quot; no perfil acima.</p>}
        {pendentes.map((n) => (
          <div key={n.id} className={`oportunidade sit-${n.status}`} data-teste="oportunidade">
            <strong>🎯 {n.produto ?? n.texto}</strong> <span className="etiqueta">{SITUACOES_OPORTUNIDADE[n.status ?? "aberta"]}</span>
            {n.produto && n.texto !== n.produto && <p className="pequeno" style={{ margin: "2px 0" }}>{n.texto}</p>}
            <p className="suave pequeno" style={{ margin: "2px 0 6px" }}>Anotada em {dataCurta(n.criado_em)} por {quem(n.criado_por)}
              {n.status === "oferecida" && n.status_em ? ` · oferecida em ${dataCurta(n.status_em)}` : ""}</p>
            <form action={mudarOportunidade} className="botoes-oportunidade">
              <input type="hidden" name="nota_id" value={n.id} />
              {n.status === "aberta" && <button type="submit" name="situacao" value="oferecida" className="secundario">Ofereci</button>}
              <button type="submit" name="situacao" value="aceitou">Aceitou</button>
              <button type="submit" name="situacao" value="nao_quis" className="secundario">Não quis agora</button>
            </form>
          </div>
        ))}
        {encerradas.length > 0 && (
          <details className="pequeno">
            <summary>Encerradas ({encerradas.length})</summary>
            <ul className="lista-simples">
              {encerradas.map((n) => (
                <li key={n.id}>{n.produto ?? n.texto} · <strong>{SITUACOES_OPORTUNIDADE[n.status ?? ""]}</strong>
                  <span className="suave"> · {n.status_em ? dataCurta(n.status_em) : dataCurta(n.criado_em)}</span>
                  {n.status === "nao_quis" && (
                    <form action={mudarOportunidade} style={{ display: "inline" }}>
                      <input type="hidden" name="nota_id" value={n.id} />
                      {" "}<button type="submit" name="situacao" value="aberta" className="link">reabrir</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

    </>
  );
}
