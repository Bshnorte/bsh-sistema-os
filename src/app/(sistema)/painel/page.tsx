import { lerConfigDecisoes } from "@/lib/decisao-servidor";
import { exigirComercial } from "@/lib/usuario";
import { hojeManaus } from "@/lib/atendimento";
import { lerLocais } from "@/lib/local-maquina";
import { nomeVendedorBling } from "@/lib/os-para-bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarPainel, contarEncerradas, MAX_ENCERRADAS, preferenciasDoUsuario, usuariosDoSistema } from "./dados";
import { carregarResultado } from "./resultado";
import { carregarContatos } from "./contatos";
import { carregarRetiradas, saldosDasProntas, semUrgencia } from "./retiradas";
import { salvarVendedor } from "./acoes";
import PainelNovo from "./PainelNovo";

// Painel de OS novo (protótipo V3 aprovado pelo gestor em 27/12/2026). Nada muda no Bling e nenhuma
// mensagem é enviada. Aqui só se lê; filtros, metas, lista e contatos ficam no PainelNovo.
// O PCP não abre esta tela (tem valores): exigirComercial() confere no servidor.
type Params = Record<string, string | string[] | undefined>;

/** Retirar várias máquinas relê cada OS no Bling antes de imprimir. */
export const maxDuration = 60;

export default async function PaginaPainel({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await exigirComercial();
  const gestor = usuario.perfil === "gestor";
  const p = await searchParams;
  const hoje = hojeManaus();
  const painel = carregarPainel();
  const [dados, pref, encerradas, resultado, contatos, locais, usuarios, retiradas, saldos, decisao, faltaUrgencia] = await Promise.all([
    painel, preferenciasDoUsuario(usuario.id), contarEncerradas(),
    carregarResultado(hoje).catch((e) => { console.error("[painel] metas:", e instanceof Error ? e.message : e); return null; }),
    carregarContatos(painel.then((d) => new Set(d.lista.map((o) => o.bling_id))), hoje).catch(() => null),
    painel.then((d) => lerLocais(clienteAdmin(), d.lista.map((o) => o.bling_id))),
    gestor ? usuariosDoSistema() : [],
    painel.then((d) => carregarRetiradas(d.lista.map((o) => o.bling_id))).catch(() => null),
    // Sem conseguir calcular, a OS pronta sai como "conferir valor".
    painel.then((d) => saldosDasProntas(d.lista, d.estadia, hoje)).catch((e) => { console.error("[painel] saldos:", e instanceof Error ? e.message : e); return null; }),
    lerConfigDecisoes().catch(() => null),
    gestor ? semUrgencia().catch(() => false) : false,
  ]);
  const { vendedores } = dados;
  // Nenhum local lido = a leitura falhou: não escreve "sem local" em todas.
  const lista = dados.lista.map((o) => ({
    ...o, ...(locais.size ? { local: (locais.get(o.bling_id) ?? "").trim().toUpperCase() } : {}),
    ...(o.retirar ? { retirar: { ...o.retirar, saldo: saldos?.get(o.bling_id) } } : {}),
  }));

  // Vendedor ligado a um código tem o botão "Minhas"; o Painel abre sem filtro (gestor, 01/01/2027).
  const meu = [...vendedores.values()].find((v) => v.usuario_id === usuario.id)?.codigo ?? null;
  const abertas = new Map<number, number>();
  for (const o of dados.lista) if (o.vendedor != null) abertas.set(o.vendedor, (abertas.get(o.vendedor) ?? 0) + 1);
  const codigos = [...new Set([...abertas.keys(), ...vendedores.keys()])].sort((a, b) => (abertas.get(b) ?? 0) - (abertas.get(a) ?? 0));

  return (
    <div className="tela-painel">
      {dados.semParametros && (
        <p className="mensagem aviso pequeno" data-teste="sem-parametros">
          Os parâmetros da loja ainda não estão no banco: o painel usa os valores iniciais aprovados e os nomes dos vendedores não podem ser gravados.
        </p>
      )}
      {gestor && !contatos && <p className="mensagem aviso pequeno" data-teste="sem-contatos">O botão Registrar aparece depois de rodar no banco o SQL dos contatos (painel_contatos).</p>}
      {gestor && !retiradas && <p className="mensagem aviso pequeno" data-teste="sem-retiradas">O botão Retirar aparece depois de rodar no banco o SQL das retiradas.</p>}
      {gestor && retiradas && faltaUrgencia && <p className="mensagem aviso pequeno" data-teste="sem-urgencia">O aviso da Chavinha para retirada parada há mais de 2 horas começa depois de rodar no banco o SQL da urgência das retiradas.</p>}
      {p.ok === "vendedor" && <p className="mensagem ok pequeno">Vendedor salvo.</p>}
      {p.ok === "visao" && <p className="mensagem ok pequeno">Visão salva.</p>}
      {(p.erro === "vendedor" || p.erro === "visao") && <p className="mensagem erro pequeno" role="alert">Não consegui salvar.</p>}

      <PainelNovo
        hoje={hoje} gestor={gestor} meu={meu == null ? "" : String(meu)}
        lista={lista} encerradas={encerradas} maxEncerradas={MAX_ENCERRADAS}
        vendedores={codigos.map((c) => ({ codigo: c, nome: vendedores.get(c)?.nome ?? nomeVendedorBling(c) ?? `Vendedor ${c}`, usuario_id: vendedores.get(c)?.usuario_id ?? null }))}
        mes={dados.mes} resultado={resultado} estadiaDesde={dados.estadia.a_partir_do_dia} cartoes={pref.cartoes} visoes={pref.visoes}
        eu={usuario.id} decisao={decisao} contatos={contatos} retiradas={retiradas}
      />

      <details className="pn-ajuda">
        <summary>Como ler esta tela</summary>
        <p>
          Situações do Bling conferidas a cada 5 minutos (a cada 20 das 17:30 às 21:00, sem leitura à noite) e cada OS aberta relida em até ~45 min. Nada aqui muda o Bling nem manda mensagem ao cliente.
          Tempo em vermelho = atrasada; amarelo = vencendo; &quot;≥&quot; = a OS já estava na situação antes de o registro de mudanças começar (11/12), então conta desde a entrada.
          Data combinada = Data prevista da OS no Bling; em vermelho quando já passou ou chega até o próximo dia de loja e a máquina não está pronta.
          Embaixo do número da OS = local da máquina, copiado do campo Localização do Bling uma vez por dia útil; &quot;sem local&quot; = nada na última cópia.
          Falta receber = total da OS menos o que está escrito como &quot;PG R$&quot; ou &quot;PAGOU R$&quot; nas Observações internas; na recusada, só a taxa de análise.
          Registrar = anota o que o cliente respondeu; a OS sai do &quot;Fazer hoje&quot; e volta no dia indicado. Se a situação mudar no Bling, vale a nova situação.
          Retirar = registra que o cliente veio buscar e imprime um papel por máquina na térmica; não muda o Bling, não dá baixa e não avisa o cliente. &quot;Conferir valor&quot; = o sistema não tem certeza do saldo.
          Retirada com mais de 10 minutos sem encerrar fica vermelha e conta no botão do alto; com mais de 2 horas de loja aberta, a Chavinha avisa quem pediu e o gestor. Ela se encerra quando a OS passa para Finalizada no Bling ou quando é cancelada.
          Chance = aprovação de OS parecidas nos últimos 2 anos.
        </p>
      </details>

      {gestor && (
        <details className="cartao" id="vendedores" open={p.ok === "vendedor" || p.erro === "vendedor"}>
          <summary><strong>Nomes dos vendedores</strong> <span className="suave pequeno">(código do vendedor no Bling → nome que aparece no painel)</span></summary>
          {dados.semParametros ? (
            <p className="suave pequeno">Disponível depois de aplicar a migração do painel no banco.</p>
          ) : (
            <div className="lista-vendedores">
              {codigos.map((c) => {
                const v = vendedores.get(c);
                return (
                  <form key={c} action={salvarVendedor} className="linha-vendedor" data-teste="form-vendedor">
                    <input type="hidden" name="codigo" value={c} />
                    <span className="codigo">{c}<small className="suave"> · {abertas.get(c) ?? 0} abertas</small></span>
                    <input type="text" name="nome" defaultValue={v?.nome ?? ""} placeholder="Nome do vendedor" maxLength={60} aria-label={`Nome do vendedor ${c}`} />
                    <select name="usuario_id" defaultValue={v?.usuario_id ?? ""} aria-label="Usuário do sistema">
                      <option value="">Usuário do sistema (opcional)</option>
                      {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                    </select>
                    <button type="submit" className="secundario pequeno">Salvar</button>
                  </form>
                );
              })}
              <p className="suave pequeno">Ligar ao usuário dá ao vendedor o botão &quot;Minhas&quot; e o resumo dele. Nome vazio volta a mostrar o código.</p>
            </div>
          )}
        </details>
      )}
    </div>
  );
}
