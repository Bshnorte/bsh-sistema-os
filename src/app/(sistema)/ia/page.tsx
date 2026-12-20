import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveDoProvedor, gastoDoMes, lerConfigIA } from "@/lib/ia-porta";
import { CASOS } from "@/lib/ia-casos";
import { dolar, dolarFino, modelo, NOME_PROVEDOR, situacaoTeto, TAREFAS, type Provedor } from "@/lib/ia-precos";
import { Configuracao } from "./Configuracao";
import { TesteCego, type RespostaTeste } from "./TesteCego";
import { DocumentoMestre } from "./DocumentoMestre";
import { TesteDocumento } from "./TesteDocumento";
import { faltaTabela, lerDocumentoAtual, listarVersoes, TAMANHO_MAXIMO } from "@/lib/revisao-ia-documento";
import { lerConfigRevisao, lerLimitesRisco, lerLinhasMaquina, listarEnsinamentos } from "@/lib/revisao-ia-servidor";
import { LINHAS_PADRAO } from "@/lib/chance-fechar";
import { LIMITES_PADRAO, ROTULO_LIMITE, type LimitesRisco } from "@/lib/riscos-revisao";
import { salvarLimites, salvarLinhas, validarEnsino } from "./acoes";

// Tela IA (gestor, 16/12/2026): porta de IA com ChatGPT e Claude lado a lado.
// Gasto do mês e teto (só o gestor vê), provedor por tarefa e o teste cego.
// Só leitura: nada vai ao Bling e nenhuma mensagem sai.

// Rodar um caso chama os dois provedores; pode levar mais de um minuto.
export const maxDuration = 300;

const nomeTarefa = (t: string) => TAREFAS.find((x) => x.chave === t)?.nome ?? t;
const nomeModelo = (id: string) => modelo(id)?.nome ?? id;

export default async function PaginaIA() {
  await exigirGestor();
  const limites = await lerLimitesRisco().catch(() => LIMITES_PADRAO);
  const linhas = await lerLinhasMaquina().catch(() => LINHAS_PADRAO);
  const ensinos = await listarEnsinamentos().catch(() => ({ lista: [], faltaSql: false }));
  const [config, gasto, docAtual, versoesDoc, configRevisao] = await Promise.all([
    lerConfigIA(), gastoDoMes(), lerDocumentoAtual(), listarVersoes(), lerConfigRevisao(),
  ]);
  const admin = clienteAdmin();
  const { data: rodadas } = await admin.from("ia_testes").select("rodada, criado_em, revelado").order("rodada", { ascending: false }).limit(5);
  const atual = rodadas?.[0] ?? null;
  const { data: respostas } = atual
    ? await admin.from("ia_teste_respostas")
      .select("id, caso, tarefa, rotulo, provedor, modelo, resposta, erro, custo_usd, ms, nota, erro_grave, comentario")
      .eq("rodada", atual.rodada)
    : { data: [] };

  const sit = situacaoTeto(gasto.total, config.teto_usd);
  const pct = config.teto_usd > 0 ? Math.min(100, (gasto.total / config.teto_usd) * 100) : 100;
  const chaves: Record<Provedor, boolean> = { openai: chaveDoProvedor("openai"), anthropic: chaveDoProvedor("anthropic") };

  // Depois de revelar: placar por tarefa e provedor.
  type Placar = { notas: number[]; graves: number; ms: number[]; custo: number; respostas: number };
  const placar = new Map<string, Placar>();
  if (atual?.revelado) {
    for (const r of respostas ?? []) {
      const k = `${r.tarefa}|${r.provedor}`;
      const p = placar.get(k) ?? { notas: [], graves: 0, ms: [], custo: 0, respostas: 0 };
      if (r.nota) p.notas.push(r.nota);
      if (r.erro_grave) p.graves += 1;
      if (r.ms) p.ms.push(r.ms);
      p.custo += Number(r.custo_usd) || 0;
      p.respostas += 1;
      placar.set(k, p);
    }
  }
  const media = (l: number[]) => (l.length ? (l.reduce((a, b) => a + b, 0) / l.length) : null);

  return (
    <div className="tela-ia">
      <h1>IA: ChatGPT e Claude lado a lado</h1>
      <p className="suave">
        Toda IA do sistema passa por aqui. Nesta etapa a IA <strong>só lê e responde</strong>: nada vai ao Bling e nenhuma mensagem sai.
        Celular, CPF e endereço de cliente não são enviados.
      </p>

      <section className="cartao" data-teste="ia-gasto">
        <h2>Gasto do mês com IA (só você vê)</h2>
        <div className="ia-barra" aria-label={`Gasto ${dolar(gasto.total)} de ${dolar(config.teto_usd)}`}>
          <div className={`ia-barra-cheia ia-${sit}`} style={{ width: `${pct}%` }} />
        </div>
        <p>
          <strong>{dolar(gasto.total)}</strong> de {dolar(config.teto_usd)} (cerca de R$ {(gasto.total * 6).toFixed(2).replace(".", ",")}) · {gasto.chamadas} chamadas
          {sit === "aviso" && <span className="selo selo-laranja" style={{ marginLeft: 8 }}>Passou de 80% do teto</span>}
          {sit === "parado" && <span className="selo selo-vermelho" style={{ marginLeft: 8 }}>Teto atingido: a IA está parada até você aumentar</span>}
        </p>
        <p className="pequeno suave">
          Chaves na Vercel: ChatGPT {chaves.openai ? "✓" : "✗ ausente"} · Claude {chaves.anthropic ? "✓" : "✗ ausente"}. Valores em dólar; real a R$ 6.
        </p>
        {gasto.linhas.length > 0 && (
          <div className="tabela-rolagem">
            <table className="tabela-historico">
              <thead><tr><th>Tarefa</th><th>Provedor</th><th>Modelo</th><th>Origem</th><th>Chamadas</th><th>Erros</th><th>Gasto</th></tr></thead>
              <tbody>
                {gasto.linhas.map((l) => (
                  <tr key={`${l.tarefa}${l.provedor}${l.modelo}${l.origem}`}>
                    <td>{nomeTarefa(l.tarefa)}</td><td>{NOME_PROVEDOR[l.provedor as Provedor] ?? l.provedor}</td><td>{nomeModelo(l.modelo)}</td>
                    <td>{l.origem === "teste" ? "Teste cego" : "Uso"}</td><td>{l.chamadas}</td><td>{l.erros}</td><td>{dolarFino(l.custo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <TesteCego
        rodada={atual ? { numero: atual.rodada, revelado: atual.revelado } : null}
        casos={CASOS}
        respostas={(respostas ?? []).map((r) => ({
          ...r, custo_usd: Number(r.custo_usd) || 0,
          // Antes de revelar, o navegador não recebe qual provedor é A ou B.
          provedor: atual?.revelado ? r.provedor : null, modelo: atual?.revelado ? nomeModelo(r.modelo) : null,
        })) as RespostaTeste[]}
      />

      {atual?.revelado && (
        <section className="cartao" data-teste="ia-placar">
          <h2>Placar da rodada {atual.rodada}</h2>
          <div className="tabela-rolagem">
            <table className="tabela-historico">
              <thead><tr><th>Tarefa</th><th>Provedor</th><th>Nota média</th><th>Erros graves</th><th>Tempo médio</th><th>Custo</th></tr></thead>
              <tbody>
                {TAREFAS.flatMap((t) => (["openai", "anthropic"] as Provedor[]).map((prov) => {
                  const p = placar.get(`${t.chave}|${prov}`);
                  if (!p) return null;
                  const m = media(p.notas);
                  const tm = media(p.ms);
                  return (
                    <tr key={`${t.chave}${prov}`}>
                      <td>{t.nome}</td><td>{NOME_PROVEDOR[prov]}</td>
                      <td>{m == null ? "sem nota" : `${m.toFixed(1).replace(".", ",")} (${p.notas.length} de ${p.respostas})`}</td>
                      <td>{p.graves}</td><td>{tm == null ? "—" : `${(tm / 1000).toFixed(0)} s`}</td><td>{dolarFino(p.custo)}</td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          <p className="pequeno suave">Com o placar, escolha abaixo o provedor de cada tarefa.</p>
        </section>
      )}

      <DocumentoMestre
        atual={docAtual.doc ? { versao: docAtual.doc.versao, texto: docAtual.doc.texto } : null}
        versoes={versoesDoc}
        usando={configRevisao.documento_mestre}
        faltaSql={faltaTabela(docAtual.erro)}
        erroBanco={docAtual.erro && !faltaTabela(docAtual.erro) ? docAtual.erro : null}
        maximo={TAMANHO_MAXIMO}
      />

      <TesteDocumento temDocumento={Boolean(docAtual.doc)} />

      <section className="cartao" data-teste="limites-risco">
        <h2>Limites do radar de riscos</h2>
        <p className="pequeno suave">Proposta inicial para aprovar ou mudar. Valem para o radar do relatório da revisão (financeiro, prazo, fechamento) na próxima vez que ele for aberto. Sem dado, o risco aparece como indeterminado.</p>
        <form action={salvarLimites} className="form-limites">
          {(Object.keys(LIMITES_PADRAO) as (keyof LimitesRisco)[]).map((k) => (
            <label key={k}>
              <span>{ROTULO_LIMITE[k]}</span>
              <input type="number" name={k} step="any" min={0} defaultValue={limites[k]} />
              {limites[k] !== LIMITES_PADRAO[k] && <small className="suave">proposta: {LIMITES_PADRAO[k]}</small>}
            </label>
          ))}
          <div className="linha-botoes">
            <button type="submit">Salvar limites</button>
            <button type="submit" name="padrao" value="1" className="secundario">Voltar à proposta</button>
          </div>
        </form>
      </section>

      <section className="cartao" data-teste="linhas-maquina">
        <h2>Chance de fechar: linhas de máquina</h2>
        <p className="pequeno suave">Começo do nome do modelo, um por linha ou separado por vírgula (ex.: PSB, GSH 11, M95). Se casar nas duas listas, vale hobby. Fora das listas, a classe sai pelo preço da máquina nova (limites acima). Lista inicial escolhida pelo Claude: ajuste à vontade.</p>
        <form action={salvarLinhas} className="form-limites">
          <label><span>Indústria (nota maior: quem usa sabe a importância)</span><textarea name="industria" rows={4} defaultValue={linhas.industria.join(", ")} /></label>
          <label><span>Hobby (nota menor: máquina barata, aprovação difícil)</span><textarea name="hobby" rows={4} defaultValue={linhas.hobby.join(", ")} /></label>
          <div className="linha-botoes">
            <button type="submit">Salvar linhas</button>
            <button type="submit" name="padrao" value="1" className="secundario">Voltar à lista inicial</button>
          </div>
        </form>
      </section>

      <section className="cartao" data-teste="ensinamentos">
        <h2>Ensinamentos da IA de revisão ({ensinos.lista.length})</h2>
        <p className="pequeno suave">Decisões registradas no relatório (&quot;Ensinar à IA&quot;). Só as validadas, de um modelo ou regra geral, entram nas próximas revisões. &quot;Só esta OS&quot; fica como exceção registrada. O documento mestre não muda.</p>
        {ensinos.faltaSql && <p className="mensagem aviso">Falta rodar o SQL do BSH Flow (bsh-os-dev_2026-12-20_bsh_flow_acoes_ensinamentos.sql).</p>}
        {ensinos.lista.length > 0 && (
          <div className="tabela-rolagem">
            <table className="tabela-painel">
              <thead><tr><th>Quando</th><th>Vale para</th><th>Decisão e motivo</th><th>Situação</th></tr></thead>
              <tbody>
                {ensinos.lista.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap pequeno">{new Date(e.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}<br />{e.autor ?? "?"}</td>
                    <td className="pequeno">{e.escopo === "esta_os" ? "Só a OS" : e.escopo === "modelo" ? `Modelo ${e.modelo ?? "?"}` : "Regra geral"} · {e.tipo}</td>
                    <td className="pequeno"><strong>{e.decisao}</strong><br />{e.motivo}{e.recomendacao ? <><br /><span className="suave">IA: {e.recomendacao}</span></> : null}</td>
                    <td>
                      {e.escopo === "esta_os" ? <span className="suave pequeno">exceção</span> : (
                        <form action={validarEnsino}>
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="validar" value={e.validado ? "0" : "1"} />
                          <span className="pequeno">{e.validado ? "✅ validado " : "⏳ aguardando "}</span>
                          <button type="submit" className="secundario pequeno">{e.validado ? "Retirar" : "Validar"}</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Configuracao config={config} />
    </div>
  );
}
