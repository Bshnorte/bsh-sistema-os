import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { CONSULTAS, consulta, reais, type Resultado } from "@/lib/consultas-gerencia";
import { executarConsulta } from "@/lib/consultas-gerencia-servidor";
import { Conversa } from "./Conversa";

// Assistente da Gerência. Pedaço 2 (gestor, 18/12/2026): conversa livre no topo (a IA escolhe
// as consultas e escreve). Pedaço 1 (17/12/2026): as consultas prontas, sem IA, logo abaixo.
// Só leitura: nenhuma ação, nada vai ao Bling, nenhuma mensagem sai.

type Params = { c?: string; dias?: string; texto?: string; os?: string };

// Duas chamadas à IA + consultas: pode passar de um minuto.
export const maxDuration = 120;

export default async function PaginaAssistente({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirGestor();
  const p = await searchParams;
  const atual = consulta(p.c ?? "") ?? CONSULTAS[0];
  const dias = Number.isFinite(Number(p.dias)) && p.dias ? Number(p.dias) : 5;
  const faltaParametro =
    (atual.parametros.includes("os") && !(p.os ?? "").trim()) || (atual.parametros.includes("texto") && !(p.texto ?? "").trim());

  let resultado: Resultado | null = null;
  let erro: string | null = null;
  if (!faltaParametro) {
    try {
      resultado = await executarConsulta({ chave: atual.chave, dias, texto: p.texto, os: p.os });
    } catch (e) {
      erro = e instanceof Error ? e.message : "Não consegui fazer a consulta.";
    }
  }

  return (
    <div className="tela-assistente" data-teste="assistente">
      <h1>Assistente da Gerência</h1>
      <Conversa />

      <h2 style={{ marginTop: 24 }}>Consultas prontas (sem IA)</h2>
      <p className="suave">São as mesmas que a IA usa. Servem para conferir os números.</p>

      <section className="cartao">
        <nav className="chips-link" aria-label="Consultas" data-teste="consultas">
          {CONSULTAS.map((c) => (
            <Link key={c.chave} href={`/assistente?c=${c.chave}`} className={c.chave === atual.chave ? "ativo" : undefined}>
              {c.nome}
            </Link>
          ))}
        </nav>
        <p className="suave">Exemplo de pergunta: “{atual.exemplo}”</p>
        {atual.parametros.length > 0 && (
          <form method="get" action="/assistente" className="linha-form" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "end" }}>
            <input type="hidden" name="c" value={atual.chave} />
            {atual.parametros.includes("dias") && (
              <label>
                Mais de quantos dias
                <input name="dias" type="number" min={0} max={365} defaultValue={dias} style={{ width: 90 }} />
              </label>
            )}
            {atual.parametros.includes("os") && (
              <label>
                Número da OS
                <input name="os" inputMode="numeric" defaultValue={p.os ?? ""} placeholder="95018" style={{ width: 120 }} autoFocus />
              </label>
            )}
            {atual.parametros.includes("texto") && (
              <label>
                {atual.chave === "pessoa" ? "Pessoa (ou PCP, Oficina, Consultor)" : "Nome do cliente"}
                <input name="texto" defaultValue={p.texto ?? ""} placeholder={atual.chave === "pessoa" ? "Patricia" : "Bertolini"} autoFocus />
              </label>
            )}
            <button type="submit">Consultar</button>
          </form>
        )}
      </section>

      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {resultado && <MostrarResultado r={resultado} />}
    </div>
  );
}

function celula(v: string | number | null, tipo: string | undefined) {
  if (v == null || v === "") return "—";
  if (tipo === "reais" && typeof v === "number") return reais(v);
  if (tipo === "os") return <Link href={`/assistente?c=os&os=${encodeURIComponent(String(v))}`}>{v}</Link>;
  return String(v);
}

function MostrarResultado({ r }: { r: Resultado }) {
  return (
    <section className="cartao" data-teste="resultado">
      <h2>{r.titulo}</h2>
      <p style={{ fontSize: 17 }} data-teste="resumo"><strong>{r.resumo}</strong></p>
      {r.linhas.length > 0 ? (
        <div className="tabela-rolagem">
          <table className="tabela-padrao" data-teste="tabela">
            <thead>
              <tr>{r.colunas.map((c) => <th key={c.chave}>{c.rotulo}</th>)}</tr>
            </thead>
            <tbody>
              {r.linhas.map((l, i) => (
                <tr key={i}>{r.colunas.map((c) => <td key={c.chave}>{celula(l[c.chave] ?? null, c.tipo)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : r.vazio ? <p className="suave">{r.vazio}</p> : null}
      <p className="suave" style={{ fontSize: 13 }} data-teste="fonte">De onde veio: {r.fonte}</p>
    </section>
  );
}
