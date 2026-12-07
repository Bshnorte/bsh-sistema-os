import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { chaveSecretaPresente } from "@/lib/supabase/admin";
import { supabaseChavePublica, supabaseUrl, VERSAO_SISTEMA } from "@/lib/config";
import { blingConfigurado, situacaoConexao, type SituacaoConexao } from "@/lib/bling";
import { testeLeituraBling, type Verificacao } from "@/lib/bling-teste";
import { mensagemErroBling, sincronizarServicos } from "@/lib/bling-leitura";

const AVISOS_BLING: Record<string, string> = {
  conectado: "Bling conectado. O sistema já pode LER do Bling.",
  "sem-app": "Faltam o Client ID e o Client Secret do Bling na Vercel.",
  "estado-invalido": "A volta do Bling não conferiu (link vencido ou aberto em outra aba). Clique de novo em Conectar.",
  recusado: "A autorização foi recusada na tela do Bling.",
  "sem-codigo": "O Bling voltou sem o código de autorização. Tente de novo.",
  "erro-reconectar": "O Bling recusou o código. Clique de novo em Conectar.",
};

function dataHora(iso?: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" });
}

// Mostra só SIM/NÃO para cada chave. Nunca mostra o valor.
function Item({ nome, ok, detalhe }: { nome: string; ok: boolean; detalhe?: string }) {
  return (
    <tr>
      <td>{nome}</td>
      <td><span className={`etiqueta ${ok ? "sim" : "nao"}`}>{ok ? "OK" : "Falta"}</span></td>
      <td className="suave pequeno">{detalhe}</td>
    </tr>
  );
}

export default async function Diagnostico({
  searchParams,
}: {
  searchParams: Promise<{ bling?: string; teste?: string; servicos?: string }>;
}) {
  await exigirGestor();
  const { bling: avisoBling, teste, servicos } = await searchParams;
  let conexao: SituacaoConexao = { conectado: false };
  let erroConexao = "";
  if (chaveSecretaPresente()) {
    try {
      conexao = await situacaoConexao();
    } catch {
      erroConexao = "Não consegui ler a conexão (rode a migração 0004 no Supabase).";
    }
  }
  let verificacoes: Verificacao[] | null = null;
  if (teste === "bling" && conexao.conectado) verificacoes = await testeLeituraBling();
  let resultadoServicos = "";
  if (servicos === "atualizar" && conexao.conectado) {
    try {
      resultadoServicos = `${await sincronizarServicos()} serviço(s) copiados do Bling.`;
    } catch (e) {
      resultadoServicos = mensagemErroBling(e);
    }
  }

  const supabase = await clienteDaSessao();
  const { count, error } = await supabase.from("usuarios").select("id", { count: "exact", head: true });
  const bancoOk = !error;

  const url = supabaseUrl() ?? "";
  let projeto = "";
  try {
    projeto = url ? new URL(url).hostname.split(".")[0] : "";
  } catch {
    projeto = "endereço inválido";
  }

  const ambiente = process.env.VERCEL_ENV ?? "local";
  const commit = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7);

  return (
    <>
      <h1>Diagnóstico</h1>
      <p className="suave">Confere se o sistema está ligado ao que precisa. Mostra só se a chave existe, nunca o valor.</p>

      <div className="cartao">
        <h2>Versão</h2>
        <p className="pequeno">
          Sistema {VERSAO_SISTEMA} · ambiente <strong>{ambiente}</strong>
          {commit && <> · versão do código {commit}</>}
        </p>
      </div>

      <div className="cartao tabela-rolagem">
        <h2>Ligações</h2>
        <table>
          <thead><tr><th>Item</th><th>Situação</th><th>Detalhe</th></tr></thead>
          <tbody>
            <Item nome="Endereço do Supabase" ok={Boolean(url)} detalhe={projeto ? `projeto ${projeto}` : undefined} />
            <Item nome="Chave pública do Supabase" ok={Boolean(supabaseChavePublica())} />
            <Item nome="Chave secreta do Supabase (só servidor)" ok={chaveSecretaPresente()} detalhe="necessária para criar e alterar acessos" />
            <Item nome="Tabela de usuários com RLS" ok={bancoOk} detalhe={bancoOk ? `${count ?? 0} usuário(s)` : "rode a migração 0001 no Supabase"} />
            <Item nome="Bling (Client ID e Secret)" ok={blingConfigurado()} detalhe="app próprio BSH Painel OS" />
            <Item nome="Bling conectado (somente leitura)" ok={conexao.conectado} detalhe={erroConexao || (conexao.conectado ? `renovação válida até ${dataHora(conexao.renovacaoExpiraEm)}` : "clique em Conectar ao Bling abaixo")} />
            <Item nome="PrintNode" ok={Boolean(process.env.PRINTNODE_API_KEY)} detalhe="usado no pedaço 8" />
          </tbody>
        </table>
      </div>

      <div className="cartao" id="bling">
        <h2>Bling</h2>
        {avisoBling && (
          <p className={`mensagem ${avisoBling === "conectado" ? "ok" : "erro"}`}>
            {AVISOS_BLING[avisoBling] ?? `Não deu certo (${avisoBling}). Tente de novo.`}
          </p>
        )}
        {conexao.conectado ? (
          <p className="pequeno">
            Conectado em {dataHora(conexao.conectadoEm)}. Acesso atual vale até {dataHora(conexao.expiraEm)} e se renova sozinho.
            {conexao.renovadoEm && <> Última renovação: {dataHora(conexao.renovadoEm)}.</>}
            {conexao.ultimoErro && <> <strong>Último erro:</strong> {conexao.ultimoErro}</>}
          </p>
        ) : (
          <p className="pequeno">O sistema ainda não está conectado ao Bling. A conexão é só para LER (contatos, serviços e OS). Nada é escrito no Bling.</p>
        )}
        <p className="acoes">
          <a className="botao" href="/api/bling/conectar">{conexao.conectado ? "Reconectar ao Bling" : "Conectar ao Bling"}</a>
          {conexao.conectado && <a className="botao secundario" href="/diagnostico?teste=bling#bling">Testar leitura do Bling</a>}
          {conexao.conectado && <a className="botao secundario" href="/diagnostico?servicos=atualizar#bling">Atualizar serviços do Bling</a>}
        </p>
        {resultadoServicos && <p className="mensagem aviso" data-teste="resultado-servicos">{resultadoServicos} A tabela também se atualiza sozinha a cada 12 horas, quando alguém abre um atendimento.</p>}
        {verificacoes && (
          <div className="tabela-rolagem">
            <p className="suave pequeno">Mostra a estrutura das respostas (nomes de campos), não os dados dos clientes.</p>
            {verificacoes.map((c, i) => (
              <details key={i} open={!c.ok} data-teste="verificacao-bling">
                <summary>
                  <span className={`etiqueta ${c.ok ? "sim" : "nao"}`}>{c.ok ? "OK" : "Atenção"}</span> {c.nome}: {c.detalhe}
                </summary>
                {c.lista && <ul className="pequeno">{c.lista.map((l) => <li key={l}>{l}</li>)}</ul>}
                {c.estrutura && (
                  <table className="pequeno">
                    <tbody>
                      {c.estrutura.map((l) => (
                        <tr key={l.campo}><td><code>{l.campo}</code></td><td>{l.tipo}</td><td>{l.exemplo}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </details>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
