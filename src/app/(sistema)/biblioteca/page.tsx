import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import Importador from "./Importador";

// Biblioteca técnica (gestor, 15/12/2026): versões guardadas e o recebimento
// dos dados copiados do site da Bosch. Só o gestor vê esta tela; a biblioteca
// em si aparece para todos na máquina do atendimento.
export default async function PaginaBiblioteca() {
  await exigirGestor();
  const supabase = await clienteDaSessao();
  const [{ data: versoes, error }, { data: coletas }] = await Promise.all([
    supabase.from("biblioteca_versoes").select("id, modelo, codigo_formatado, tensao, pais, apelidos, coletado_em").order("modelo").order("tensao"),
    supabase.from("biblioteca_coletas").select("versao_id, coletado_em, mudancas").order("coletado_em", { ascending: false }).limit(50),
  ]);
  // Contagem por versão (uma consulta de contagem cada): ler todas as peças de
  // uma vez esbarrava no limite de 1.000 linhas do Supabase e zerava as últimas.
  const contagem = new Map<string, number>();
  await Promise.all((versoes ?? []).map(async (v) => {
    const { count } = await supabase.from("biblioteca_pecas").select("versao_id", { count: "exact", head: true }).eq("versao_id", v.id as string);
    contagem.set(v.id as string, count ?? 0);
  }));

  return (
    <div className="tela-biblioteca">
      <section className="cartao">
        <h2><span className="n">📘</span>Biblioteca técnica</h2>
        {error ? (
          <p className="mensagem aviso">A biblioteca ainda não existe no banco: aplique o SQL da biblioteca técnica (20261215010000) no Supabase.</p>
        ) : (versoes ?? []).length === 0 ? (
          <p className="suave">Nenhuma versão guardada ainda.</p>
        ) : (
          <table className="tabela-simples">
            <thead><tr><th>Modelo</th><th>Código</th><th>Tensão</th><th>País</th><th>Peças</th><th>Como aparece no cadastro</th><th>Copiado em</th></tr></thead>
            <tbody>
              {(versoes ?? []).map((v) => (
                <tr key={v.id as string}>
                  <td><strong>{v.modelo as string}</strong></td>
                  <td>{v.codigo_formatado as string}</td>
                  <td>{v.tensao as string}</td>
                  <td>{v.pais as string}</td>
                  <td>{contagem.get(v.id as string) ?? 0}</td>
                  <td className="pequeno">{(v.apelidos as string[]).join(", ")}</td>
                  <td className="pequeno">{new Date(v.coletado_em as string).toLocaleString("pt-BR", { timeZone: "America/Manaus" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="pequeno suave">
          Uso só de consulta interna (BSH é autorizada Bosch). Cada coleta guarda o desenho com origem e data e registra o que mudou na lista
          {coletas && coletas.length > 0 ? ` (${coletas.length} coleta(s) registrada(s)).` : "."}
        </p>
      </section>
      <Importador />
    </div>
  );
}
