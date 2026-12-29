import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { filtrarMaquinas } from "@/lib/busca-maquina";
import BuscaAutomatica from "@/componentes/BuscaAutomatica";
import Importador from "./Importador";
import { EtiquetaVersao, FotoReferencia } from "./EditorVersao";
import DePara from "./DePara";
import { resumoDePara } from "@/lib/de-para-servidor";

// Biblioteca técnica (gestor, 15/12/2026): versões guardadas e o recebimento
// dos dados copiados do site da Bosch. Só o gestor vê esta tela; a biblioteca
// em si aparece para todos na máquina do atendimento.
export default async function PaginaBiblioteca({ searchParams }: { searchParams: Promise<{ termo?: string }> }) {
  await exigirGestor();
  const termo = String((await searchParams).termo ?? "").trim().slice(0, 80);
  const supabase = await clienteDaSessao();
  const base = "id, fabricante, modelo, codigo_formatado, tensao, pais, apelidos, coletado_em";
  const lerVersoes = (colunas: string) => supabase.from("biblioteca_versoes").select(colunas).order("modelo").order("tensao");
  const [primeira, { data: coletas }] = await Promise.all([
    lerVersoes(`${base}, etiqueta, foto_caminho, foto_origem`),
    supabase.from("biblioteca_coletas").select("versao_id, coletado_em, mudancas").order("coletado_em", { ascending: false }).limit(50),
  ]);
  // SQL da etiqueta/foto (20261215020000) ainda não aplicado: mostra sem essas colunas.
  const semEtiqueta = Boolean(primeira.error);
  const { data: lidas, error } = semEtiqueta ? await lerVersoes(base) : primeira;
  const todas = (lidas ?? []) as unknown as Record<string, unknown>[];
  const versoes = termo
    ? filtrarMaquinas(todas, (v) => `${v.fabricante} ${v.modelo} ${v.tensao} ${((v.apelidos as string[] | null) ?? []).join(" ")} ${v.codigo_formatado}`, termo)
    : todas;
  const caminhos = versoes.map((v) => v.foto_caminho as string | null).filter((c): c is string => Boolean(c));
  const fotos = new Map<string, string>();
  if (caminhos.length) {
    const { data: assinadas } = await supabase.storage.from("biblioteca-tecnica").createSignedUrls(caminhos, 3600);
    for (const a of assinadas ?? []) if (a.path && a.signedUrl) fotos.set(a.path, a.signedUrl);
  }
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
        {!error && <BuscaAutomatica inicial={termo} placeholder="Procurar máquina: GBH 2-24D, HW101, Skil, código da plaqueta…" />}
        {semEtiqueta && !error && (
          <p className="mensagem aviso pequeno">Para usar a etiqueta (mais recente / mais antiga) e a foto de referência, aplique o SQL 20261215020000 no Supabase.</p>
        )}
        {error ? (
          <p className="mensagem aviso">A biblioteca ainda não existe no banco: aplique o SQL da biblioteca técnica (20261215010000) no Supabase.</p>
        ) : versoes.length === 0 ? (
          <p className="suave">{termo ? `Nenhuma máquina na biblioteca com “${termo}”.` : "Nenhuma versão guardada ainda."}</p>
        ) : (
          <table className="tabela-simples biblio-tabela-versoes">
            <thead><tr><th>Marca</th><th>Modelo</th><th>Código</th><th>Tensão</th><th>País</th><th>Peças</th>{!semEtiqueta && <><th>Etiqueta</th><th>Foto de referência</th></>}<th>Como aparece no cadastro</th><th>Copiado em</th></tr></thead>
            <tbody>
              {(versoes ?? []).map((v) => (
                <tr key={v.id as string}>
                  <td>{v.fabricante as string}</td>
                  <td><strong>{v.modelo as string}</strong></td>
                  <td>{v.codigo_formatado as string}</td>
                  <td>{v.tensao as string}</td>
                  <td>{v.pais as string}</td>
                  <td>{contagem.get(v.id as string) ?? 0}</td>
                  {!semEtiqueta && (
                    <>
                      <td><EtiquetaVersao versaoId={v.id as string} valor={(v.etiqueta as string | null) ?? null} /></td>
                      <td><FotoReferencia versaoId={v.id as string} url={fotos.get(v.foto_caminho as string) ?? null} origem={(v.foto_origem as string | null) ?? null} /></td>
                    </>
                  )}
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
      <DePara resumo={await resumoDePara().catch(() => null)} />
      <Importador />
    </div>
  );
}
