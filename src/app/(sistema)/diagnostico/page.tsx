export const maxDuration = 300;

import { exigirGestor } from "@/lib/usuario";
import { TestePicking } from "../pcp/Termica";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { chaveSecretaPresente } from "@/lib/supabase/admin";
import { supabaseChavePublica, supabaseUrl, VERSAO_SISTEMA } from "@/lib/config";
import { blingConfigurado, situacaoConexao, type SituacaoConexao } from "@/lib/bling";
import { testeLeituraBling, type Verificacao } from "@/lib/bling-teste";
import { mensagemErroBling, sincronizarServicos } from "@/lib/bling-leitura";
import { projetar } from "@/lib/bling-importacao";
import { clienteAdmin } from "@/lib/bling";
import { importarTesteOs, iniciarCargaCompleta, iniciarCargaClientes, pausarCarga, continuarCarga, ligarAtualizacao, desligarAtualizacao, atualizarSituacoesAgora, recalcularEstimativasAgora } from "./acoes";
import { situacaoEstimativas } from "@/lib/estimativa-servidor";
import { SITUACOES_FINAIS, type ResultadoAtualizacao } from "@/lib/bling-situacoes";
import BotaoImportar from "./BotaoImportar";
import BotaoAtualizar from "./BotaoAtualizar";

const AVISOS_BLING: Record<string, string> = {
  conectado: "Bling conectado. O sistema já pode LER do Bling.",
  "sem-app": "Faltam o Client ID e o Client Secret do Bling na Vercel.",
  "estado-invalido": "A volta do Bling não conferiu (link vencido ou aberto em outra aba). Clique de novo em Conectar.",
  recusado: "A autorização foi recusada na tela do Bling.",
  "sem-codigo": "O Bling voltou sem o código de autorização. Tente de novo.",
  "erro-reconectar": "O Bling recusou o código. Clique de novo em Conectar.",
};

type HistoricoSituacoes = { hoje: number; total: number; inicio: string | null; ultima: { numero: string; de: string | null; para: string | null; em: string } | null };

/** Painel de OS, pedaço 1: quantas mudanças de situação o banco já anotou (migração 20261211010000). */
async function lerHistoricoSituacoes(): Promise<HistoricoSituacoes | null> {
  const admin = clienteAdmin();
  // Meia-noite de hoje em Manaus (UTC−4, sem horário de verão).
  const agora = new Date(Date.now() - 4 * 3_600_000);
  const meiaNoite = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), 4)).toISOString();
  const mudancas = () => admin.from("os_bling_situacoes").select("id", { count: "exact", head: true }).eq("origem", "mudanca");
  const { count: total, error } = await mudancas();
  if (error) return null; // migração ainda não rodada
  const { count: hoje } = await mudancas().gte("visto_em", meiaNoite);
  const { data: ini } = await admin.from("os_bling_situacoes").select("visto_em").order("visto_em", { ascending: true }).limit(1).maybeSingle();
  const { data: ult } = await admin.from("os_bling_situacoes")
    .select("situacao_anterior_nome, situacao_nome, visto_em, os_bling(numero)").eq("origem", "mudanca")
    .order("visto_em", { ascending: false }).limit(1).maybeSingle();
  const u = ult as { situacao_anterior_nome: string | null; situacao_nome: string | null; visto_em: string; os_bling: { numero: string } | null } | null;
  return {
    hoje: hoje ?? 0,
    total: total ?? 0,
    inicio: (ini as { visto_em: string } | null)?.visto_em ?? null,
    ultima: u ? { numero: u.os_bling?.numero ?? "?", de: u.situacao_anterior_nome, para: u.situacao_nome, em: u.visto_em } : null,
  };
}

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
  searchParams: Promise<{ bling?: string; teste?: string; servicos?: string; importacao?: string; erro_importacao?: string; carga?: string; erro_carga?: string; atualizacao?: string; erro_atualizacao?: string; estimativas?: string; erro_estimativas?: string }>;
}) {
  await exigirGestor();
  const { bling: avisoBling, teste, servicos, erro_importacao: erroImportacao, carga: avisoCarga, erro_carga: erroCarga, atualizacao: avisoAtualizacao, erro_atualizacao: erroAtualizacao, estimativas: avisoEstimativas, erro_estimativas: erroEstimativas } = await searchParams;
  const estimativas = chaveSecretaPresente() ? await situacaoEstimativas().catch(() => null) : null;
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

  // Última medição da importação de OS do Bling (só leitura no Bling).
  type Rodada = {
    id: string; iniciado_em: string; pedidas: number; importadas: number; ligadas_cliente: number; chamadas: number; limites_429: number;
    ms_total: number | null; ms_por_os: number[]; total_os_bling: number | null; chamadas_contagem: number | null;
    bytes_medio: number | null; bytes_tabela: number | null; erro: string | null;
  };
  let rodada: Rodada | null = null;
  if (chaveSecretaPresente()) {
    const { data } = await clienteAdmin().from("importacoes_bling").select("*").order("iniciado_em", { ascending: false }).limit(1).maybeSingle();
    rodada = (data as Rodada | null) ?? null;
  }
  const proj = rodada ? projetar({ importadas: rodada.importadas, msPorOs: rodada.ms_por_os ?? [], totalOsBling: rodada.total_os_bling, bytesMedio: rodada.bytes_medio }) : null;
  // Carga completa (rotina no servidor).
  type Carga = {
    id: string; situacao: string; pagina_atual: number; total_estimado: number | null; importadas: number; ja_estavam: number;
    erros: number; lotes: number; chamadas: number; limites_429: number; ultimo_erro: string | null;
    em_execucao_desde: string | null; iniciado_em: string; atualizado_em: string; terminado_em: string | null;
    sem_celular: number; documento_repetido: number; ligadas: number | null;
  };
  let carga: Carga | null = null;
  let cargaCli: Carga | null = null;
  let osNaBase = 0;
  let osLigadas = 0;
  if (chaveSecretaPresente()) {
    const campos = "id, situacao, pagina_atual, total_estimado, importadas, ja_estavam, erros, lotes, chamadas, limites_429, ultimo_erro, em_execucao_desde, iniciado_em, atualizado_em, terminado_em, sem_celular, documento_repetido, ligadas";
    const ultima = async (tipo: string) => ((await clienteAdmin().from("carga_os_bling").select(campos).eq("tipo", tipo)
      .order("iniciado_em", { ascending: false }).limit(1).maybeSingle()).data as Carga | null) ?? null;
    carga = await ultima("os");
    cargaCli = await ultima("clientes");
    const { count } = await clienteAdmin().from("os_bling").select("bling_id", { count: "exact", head: true });
    osNaBase = count ?? 0;
    const { count: lig } = await clienteAdmin().from("os_bling").select("bling_id", { count: "exact", head: true }).not("cliente_id", "is", null);
    osLigadas = lig ?? 0;
  }
  // Atualização automática da situação das OS (horário na migração 20261222020000).
  type Atualizacao = {
    ligada: boolean; em_execucao_desde: string | null; ultima_em: string | null; ultima_ok_em: string | null;
    ultimo_resultado: ResultadoAtualizacao | null; ultimo_erro: string | null; rodadas: number; chamadas: number;
  };
  let atualizacao: Atualizacao | null = null;
  let osAbertas: number | null = null;
  let historico: HistoricoSituacoes | null = null;
  let ocupado: { hoje: number; total: number; ultima: { em: string; metodo: string; caminho: string } | null } | null = null;
  if (chaveSecretaPresente()) {
    const { data: at } = await clienteAdmin().from("atualizacao_os_bling")
      .select("ligada, em_execucao_desde, ultima_em, ultima_ok_em, ultimo_resultado, ultimo_erro, rodadas, chamadas").eq("id", 1).maybeSingle();
    atualizacao = (at as Atualizacao | null) ?? null;
    if (atualizacao) {
      const { data: ab } = await clienteAdmin().rpc("os_bling_abertas", { p_finais: SITUACOES_FINAIS });
      osAbertas = Array.isArray(ab) ? ab.length : null;
    }
    historico = await lerHistoricoSituacoes();
    // Vezes em que o Bling recusou por limite de pedidos (SQL 20270114010000; sem ele a linha não aparece).
    const meiaNoite = `${new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" })}T00:00:00-04:00`;
    const [oc, ocHoje] = await Promise.all([
      clienteAdmin().from("bling_ocupado").select("em, metodo, caminho", { count: "exact" }).order("em", { ascending: false }).limit(1),
      clienteAdmin().from("bling_ocupado").select("id", { count: "exact", head: true }).gte("em", meiaNoite),
    ]);
    if (!oc.error && !ocHoje.error) ocupado = { hoje: ocHoje.count ?? 0, total: oc.count ?? 0, ultima: oc.data?.[0] ?? null };
  }
  const NOME_SITUACAO: Record<string, string> = {
    rodando: "Rodando", pausada: "Pausada", concluida: "Concluída", erro: "Parada por erro",
  };
  const num = (n: number, casas = 0) => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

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
            <Item nome="Bling conectado" ok={conexao.conectado} detalhe={erroConexao || (conexao.conectado ? `renovação válida até ${dataHora(conexao.renovacaoExpiraEm)}` : "clique em Conectar ao Bling abaixo")} />
            <Item nome="PrintNode" ok={Boolean(process.env.PRINTNODE_API_KEY)} detalhe="etiqueta na Argox e picking na térmica" />
          </tbody>
        </table>
      </div>

      <div className="cartao" id="impressoras">
        <h2>Impressora do picking</h2>
        <TestePicking />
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
          <p className="pequeno">O sistema ainda não está conectado ao Bling. A conexão serve para LER (contatos, serviços e OS) e, na fase de teste, para gravar OS do cliente TESTE BSH.</p>
        )}
        <p className="acoes">
          <a className="botao" href="/api/bling/conectar">{conexao.conectado ? "Reconectar ao Bling" : "Conectar ao Bling"}</a>
          {conexao.conectado && <a className="botao secundario" href="/diagnostico?teste=bling#bling">Testar leitura do Bling</a>}
          {conexao.conectado && <a className="botao secundario" href="/diagnostico?servicos=atualizar#bling">Atualizar serviços do Bling</a>}
          {conexao.conectado && <a className="botao secundario" href="/bling-gravar" data-teste="link-gravar-bling">Gravar OS no Bling</a>}
          {conexao.conectado && <a className="botao secundario" href="/ensaio-mensagens" data-teste="link-ensaio-mensagens">Ensaio: boas-vindas pelo Kommo</a>}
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

      <div className="cartao" id="importacao" data-teste="importacao-os">
        <h2>Importar OS do Bling (teste)</h2>
        <p className="pequeno">Só LÊ do Bling e copia para a base nova. Nada é alterado no Bling. Rodar de novo não duplica (a chave é o ID da OS no Bling). Este teste traz as 10 OS mais recentes e mede tempo, pedidos e espaço.</p>
        {conexao.conectado && (
          <form action={importarTesteOs}><BotaoImportar /></form>
        )}
        {erroImportacao && <p className="mensagem erro">{erroImportacao}</p>}
        {rodada && (
          <div data-teste="medicao-importacao">
            <h3>Última medição ({dataHora(rodada.iniciado_em)})</h3>
            {rodada.erro && <p className="mensagem erro">Parou com erro: {rodada.erro}</p>}
            <table className="pequeno">
              <tbody>
                <tr><td>OS importadas</td><td><strong>{rodada.importadas}</strong> de {rodada.pedidas} ({rodada.ligadas_cliente} ligadas a cliente já cadastrado na base nova)</td></tr>
                <tr><td>Tempo total do teste</td><td>{rodada.ms_total ? `${num(rodada.ms_total / 1000, 1)} s` : "-"} (inclui contar as OS do Bling)</td></tr>
                <tr><td>Tempo por OS</td><td>{proj ? `${num(proj.mediaMs / 1000, 2)} s em média` : "-"} {rodada.ms_por_os?.length ? `(de ${num(Math.min(...rodada.ms_por_os) / 1000, 2)} a ${num(Math.max(...rodada.ms_por_os) / 1000, 2)} s)` : ""}</td></tr>
                <tr><td>Pedidos ao Bling</td><td>{rodada.chamadas} no total ({rodada.chamadas_contagem ?? 0} só para contar as OS) · limite atingido (HTTP 429): {rodada.limites_429} vez(es)</td></tr>
                <tr><td>Espaço por OS no banco</td><td>{rodada.bytes_medio ? `${num(rodada.bytes_medio / 1024, 1)} KB em média` : "-"} · tabela inteira hoje: {rodada.bytes_tabela ? `${num(rodada.bytes_tabela / 1024)} KB` : "-"}</td></tr>
                <tr><td>Total de OS no Bling</td><td><strong>{rodada.total_os_bling !== null ? num(rodada.total_os_bling) : "-"}</strong></td></tr>
                {proj && (
                  <tr><td>Projeção da carga completa</td><td><strong>~{proj.horas < 1 ? `${num(proj.horas * 60)} min` : `${num(proj.horas, 1)} h`}</strong> · ~{num(proj.chamadas)} pedidos ao Bling{proj.megabytes !== null ? ` · ~${num(proj.megabytes, 1)} MB no banco` : ""}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="cartao" id="atualizacao" data-teste="atualizacao-situacoes">
        <h2>Situação das OS do Bling (atualização automática)</h2>
        <p className="pequeno">Das 7:45 às 17:30 a cada 5 minutos, e das 17:30 às 21:00 a cada 20 minutos (hora de Manaus), o sistema traz as OS novas do Bling e relê a situação das OS que ainda não foram finalizadas (finalizada, sem conserto, sucata, vendida, substituída, teste e DUMMY não mudam mais e ficam de fora). Só lê o Bling; nada muda lá. Roda sozinha no servidor e para das 21:00 até a manhã seguinte.</p>
        {!atualizacao && <p className="pequeno suave">Falta rodar a migração da atualização no Supabase.</p>}
        {avisoAtualizacao === "ligada" && <p className="mensagem ok">Atualização automática ligada. A 1ª rodada começa em até 5 minutos (fora do horário, na próxima rodada do horário).</p>}
        {avisoAtualizacao === "feita" && <p className="mensagem ok" data-teste="atualizacao-feita">Atualização feita agora.</p>}
        {avisoAtualizacao === "andamento" && <p className="mensagem">Já há uma atualização rodando. Veja o resultado daqui a pouco.</p>}
        {erroAtualizacao && <p className="mensagem erro">{erroAtualizacao}</p>}
        {atualizacao && (() => {
          const a = atualizacao;
          const u = a.ultimo_resultado;
          return (
            <table className="pequeno">
              <tbody>
                <tr><td>Automática</td><td><span className={`etiqueta ${a.ligada ? "sim" : "nao"}`} data-teste="atualizacao-ligada">{a.ligada ? "Ligada, a cada 5 minutos (20 à noite)" : "Desligada"}</span>{a.em_execucao_desde && <span className="suave"> · rodando agora</span>}</td></tr>
                <tr><td>Última atualização</td><td><strong data-teste="ultima-atualizacao">{a.ultima_ok_em ? dataHora(a.ultima_ok_em) : "ainda não rodou"}</strong></td></tr>
                {u && <tr><td>Na última rodada</td><td data-teste="resultado-atualizacao">{num(u.novas)} OS nova(s) · {num(u.mudaram + u.sumiram)} mudaram de situação · {num(u.vigiadas ?? 0)} em negociação relidas · {num(u.fechadas ?? 0)} fechadas recentes relidas · {num(u.relidas ?? 0)} relidas no rodízio · {num(u.conferidas)} conferidas · {num(u.chamadas)} pedidos ao Bling · {num(u.ms / 1000, 1)} s</td></tr>}
                {osAbertas !== null && <tr><td>OS que ainda podem mudar</td><td>{num(osAbertas)}</td></tr>}
                {historico && (
                  <tr data-teste="historico-situacoes">
                    <td>Mudanças de situação anotadas</td>
                    <td>
                      <strong data-teste="mudancas-hoje">{num(historico.hoje)}</strong> hoje · {num(historico.total)} desde {historico.inicio ? dataHora(historico.inicio) : "o início"}
                      {historico.ultima && <div className="suave">Última: OS {historico.ultima.numero}, {historico.ultima.de ?? "?"} → {historico.ultima.para ?? "?"} ({dataHora(historico.ultima.em)})</div>}
                    </td>
                  </tr>
                )}
                {ocupado && (
                  <tr data-teste="bling-ocupado">
                    <td>Bling ocupado (limite de pedidos)</td>
                    <td><strong>{num(ocupado.hoje)}</strong> hoje · {num(ocupado.total)} no total{ocupado.ultima && <div className="suave">Última: {dataHora(ocupado.ultima.em)}, {ocupado.ultima.metodo === "GET" ? "lendo" : "gravando"} {ocupado.ultima.caminho}</div>}</td>
                  </tr>
                )}
                {a.ultimo_erro && <tr><td>Último erro</td><td>{a.ultimo_erro}{a.ultima_em ? ` (${dataHora(a.ultima_em)})` : ""}</td></tr>}
                <tr><td>Total</td><td>{num(a.rodadas)} rodada(s) · {num(Number(a.chamadas))} pedidos ao Bling</td></tr>
              </tbody>
            </table>
          );
        })()}
        {conexao.conectado && atualizacao && (
          <div className="linha-botoes">
            <form action={atualizarSituacoesAgora}><BotaoAtualizar /></form>
            {atualizacao.ligada
              ? <form action={desligarAtualizacao}><button type="submit" className="secundario" data-teste="desligar-atualizacao">Desligar a automática</button></form>
              : <form action={ligarAtualizacao}><button type="submit" className="secundario" data-teste="ligar-atualizacao">Ligar a automática</button></form>}
          </div>
        )}
        {!conexao.conectado && <p className="pequeno suave">Conecte o Bling primeiro.</p>}
      </div>
      <div className="cartao" id="estimativas" data-teste="estimativas">
        <h2>Estimativa de gasto por modelo (Atendimento)</h2>
        <p className="pequeno">Faixa de valor, aprovação e problemas mais comuns de cada modelo, tirados das OS do Bling já copiadas (últimos 24 meses). Recalcula sozinha de madrugada; o botão recalcula agora. Só lê o nosso banco: nada muda no Bling.</p>
        {avisoEstimativas && <p className="mensagem ok">Recalculado: {avisoEstimativas}.</p>}
        {erroEstimativas && <p className="mensagem erro">{erroEstimativas}</p>}
        {estimativas && !estimativas.existe && <p className="mensagem aviso pequeno">Falta aplicar no Supabase a atualização do banco de 16/12 (estimativa e agenda).</p>}
        {estimativas?.existe && (
          <p className="pequeno" data-teste="estimativas-situacao">
            <strong>{num(estimativas.comEstimativa)}</strong> modelo(s) com estimativa (20+ OS aprovadas), de {num(estimativas.modelos)} reconhecidos
            {estimativas.calculadoEm ? ` · calculado em ${dataHora(estimativas.calculadoEm)}` : " · ainda não calculado"}
          </p>
        )}
        {estimativas?.existe && <form action={recalcularEstimativasAgora}><button type="submit" data-teste="recalcular-estimativas">Recalcular agora</button></form>}
      </div>
      <div className="cartao" id="carga" data-teste="carga-completa">
        <h2>Carga completa das OS do Bling</h2>
        <p className="pequeno">Traz TODAS as OS do Bling para a base nova, só lendo (nada muda no Bling). Roda sozinha no servidor, em lotes de ~4 minutos, a cada minuto: pode fechar a aba e desligar o computador. Se cair, continua de onde parou. Não duplica.</p>
        {avisoCarga === "iniciada" && carga?.situacao === "rodando" && <p className="mensagem ok">Carga iniciada. O 1º lote começa em até 1 minuto. Volte aqui quando quiser ver o andamento.</p>}
        {erroCarga && <p className="mensagem erro">{erroCarga}</p>}
        {carga && (() => {
          const feitas = carga.importadas + carga.ja_estavam;
          const pct = carga.total_estimado ? Math.min(100, (feitas / carga.total_estimado) * 100) : null;
          return (
            <div data-teste="andamento-carga">
              <p>
                <span className={`etiqueta ${carga.situacao === "concluida" ? "sim" : carga.situacao === "erro" ? "nao" : ""}`} data-teste="situacao-carga">{NOME_SITUACAO[carga.situacao] ?? carga.situacao}</span>
                {carga.situacao === "rodando" && carga.em_execucao_desde && <span className="suave pequeno"> · lote em andamento agora</span>}
              </p>
              {pct !== null && (
                <div className="barra-carga" aria-label="andamento"><div style={{ width: `${pct}%` }} /></div>
              )}
              <table className="pequeno">
                <tbody>
                  <tr><td>OS trazidas</td><td><strong data-teste="carga-importadas">{num(carga.importadas)}</strong>{carga.total_estimado ? ` de ~${num(carga.total_estimado)} (${num(pct ?? 0, 1)}%)` : ""}</td></tr>
                  <tr><td>OS na base nova</td><td>{num(osNaBase)}</td></tr>
                  <tr><td>Página do Bling</td><td>{num(carga.pagina_atual)} (100 OS por página) · {num(carga.lotes)} lote(s)</td></tr>
                  <tr><td>Pedidos ao Bling</td><td>{num(carga.chamadas)} · limite atingido (HTTP 429): {num(carga.limites_429)}</td></tr>
                  <tr><td>Erros</td><td>{num(carga.erros)}{carga.ultimo_erro ? ` · último: ${carga.ultimo_erro}` : ""}</td></tr>
                  <tr><td>Começou</td><td>{dataHora(carga.iniciado_em)} · última atualização {dataHora(carga.atualizado_em)}{carga.terminado_em ? ` · terminou ${dataHora(carga.terminado_em)}` : ""}</td></tr>
                </tbody>
              </table>
            </div>
          );
        })()}
        {conexao.conectado && (
          <div className="linha-botoes">
            {(!carga || carga.situacao === "concluida") && (
              <form action={iniciarCargaCompleta}><button type="submit" data-teste="iniciar-carga">{carga ? "Rodar a carga completa de novo" : "Iniciar carga completa"}</button></form>
            )}
            {carga?.situacao === "rodando" && (
              <form action={pausarCarga.bind(null, "os")}><button type="submit" className="secundario" data-teste="pausar-carga">Pausar</button></form>
            )}
            {(carga?.situacao === "pausada" || carga?.situacao === "erro") && (
              <form action={continuarCarga.bind(null, "os")}><button type="submit" data-teste="continuar-carga">Continuar de onde parou</button></form>
            )}
          </div>
        )}
        {!conexao.conectado && <p className="pequeno suave">Conecte o Bling primeiro.</p>}
      </div>
      <div className="cartao" id="carga-clientes" data-teste="carga-clientes">
        <h2>Clientes das OS do Bling</h2>
        <p className="pequeno">Cria na base nova um cliente para cada contato das OS importadas, lendo o contato no Bling (nada muda no Bling). Só o mínimo: nome, celular e CPF/CNPJ quando houver. Não duplica (a chave é o contato do Bling; CPF/CNPJ repetido não cria outro). Contato sem celular nem telefone não vira cliente (fica contado). Roda sozinha no servidor: pode desligar o computador.</p>
        {avisoCarga === "iniciada" && cargaCli?.situacao === "rodando" && <p className="mensagem ok">Importação iniciada. O 1º lote começa em até 1 minuto.</p>}
        {cargaCli && (() => {
          const c = cargaCli;
          const feitos = c.importadas + c.ja_estavam + c.sem_celular + c.documento_repetido + c.erros;
          const pct = c.total_estimado ? Math.min(100, (feitos / c.total_estimado) * 100) : null;
          return (
            <div data-teste="andamento-clientes">
              <p>
                <span className={`etiqueta ${c.situacao === "concluida" ? "sim" : c.situacao === "erro" ? "nao" : ""}`} data-teste="situacao-clientes">{NOME_SITUACAO[c.situacao] ?? c.situacao}</span>
                {c.situacao === "rodando" && c.em_execucao_desde && <span className="suave pequeno"> · lote em andamento agora</span>}
              </p>
              {pct !== null && <div className="barra-carga" aria-label="andamento"><div style={{ width: `${pct}%` }} /></div>}
              <table className="pequeno">
                <tbody>
                  <tr><td>Contatos lidos</td><td><strong>{num(feitos)}</strong>{c.total_estimado ? ` de ${num(c.total_estimado)} (${num(pct ?? 0, 1)}%)` : ""}</td></tr>
                  <tr><td>Clientes criados</td><td><strong data-teste="clientes-criados">{num(c.importadas)}</strong>{c.ja_estavam ? ` · ${num(c.ja_estavam)} já eram clientes` : ""}</td></tr>
                  <tr><td>Não criados</td><td>{num(c.sem_celular)} sem celular/telefone · {num(c.documento_repetido)} com CPF/CNPJ de outro cliente · {num(c.erros)} erro(s)</td></tr>
                  <tr><td>OS ligadas a cliente</td><td><strong data-teste="os-ligadas">{num(osLigadas)}</strong> de {num(osNaBase)}</td></tr>
                  <tr><td>Pedidos ao Bling</td><td>{num(c.chamadas)} · limite atingido (HTTP 429): {num(c.limites_429)} · {num(c.lotes)} lote(s)</td></tr>
                  {c.ultimo_erro && <tr><td>Último erro</td><td>{c.ultimo_erro}</td></tr>}
                  <tr><td>Começou</td><td>{dataHora(c.iniciado_em)} · última atualização {dataHora(c.atualizado_em)}{c.terminado_em ? ` · terminou ${dataHora(c.terminado_em)}` : ""}</td></tr>
                </tbody>
              </table>
            </div>
          );
        })()}
        {conexao.conectado && (
          <div className="linha-botoes">
            {(!cargaCli || cargaCli.situacao === "concluida") && (
              <form action={iniciarCargaClientes}><button type="submit" data-teste="iniciar-clientes">{cargaCli ? "Rodar de novo (só os que faltam)" : "Importar os clientes das OS"}</button></form>
            )}
            {cargaCli?.situacao === "rodando" && (
              <form action={pausarCarga.bind(null, "clientes")}><button type="submit" className="secundario" data-teste="pausar-clientes">Pausar</button></form>
            )}
            {(cargaCli?.situacao === "pausada" || cargaCli?.situacao === "erro") && (
              <form action={continuarCarga.bind(null, "clientes")}><button type="submit" data-teste="continuar-clientes">Continuar de onde parou</button></form>
            )}
          </div>
        )}
      </div>
    </>
  );
}
