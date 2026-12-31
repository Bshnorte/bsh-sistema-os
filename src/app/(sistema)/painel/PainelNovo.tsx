"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { reais } from "@/lib/atendimento";
import { FORA, PARECIDO } from "@/lib/busca-painel";
import { formatarCelular } from "@/lib/formatos";
import { CARTOES_ESCOLHA, type GrupoOp } from "@/lib/painel";
import {
  alternar, aReceber, assuntoDe, cartaoProprio, chaveDaSituacao, chips, diaBr, doVendedor, ehAntiga, emEspera, emRisco, FILAS, filaDe, filtro, lerFiltros, limpar,
  limitesDaMeta, metaDoPeriodo, norm, notaDoPainel, ordemDoCaminho, ordenarPainel, paraConsulta, periodoEntrada, proximoAberto, realizado, rotuloEntrada, seloDoRitmo,
  situacoesDoCartao, FILA_MAX_DIAS, VOLTAM, type Datas, type FiltroLista, type FiltrosPainel, type Ordem, type Padrao, type PeriodoMeta,
} from "@/lib/painel-filtros";
import { acaoDoContato, contatosPorOs, diaAnotado, faltaNoBling, textoDoContato, type Contato } from "@/lib/painel-contatos";
import type { OsPainel, ResumoMes, SituacaoEncerrada } from "./dados";
import type { ResultadoMes } from "./resultado";
import { apagarVisao, lerEncerradas, salvarCartao, salvarVisao } from "./acoes";
import { desfazerContato } from "./contatos-acoes";
import { Historico, Registrar } from "./Contatos";
import { BarraRetirada, CancelarRetirada, LinhaRetirada, porQueBarrada, useRetirada, type ControleRetirada } from "./Retirada";
import type { Retirada } from "./retiradas";
import { BotaoResumo } from "../resumo/ResumoOS";
import Documentos from "./Documentos";
import PeriodoEntrada from "./Periodo";
import "./painel.css";

// Painel de OS novo (protótipo V3 aprovado pelo gestor em 27/12/2026). Nada muda no Bling: a única
// coisa gravada é o contato com o cliente (Contatos.tsx) e a retirada (Retirada.tsx), nas nossas tabelas.
// A lista vem inteira do servidor e os filtros agem aqui, na hora: um clique marca, outro
// desmarca, várias opções ao mesmo tempo. Quem manda é a URL (dá para favoritar e salvar visão).
// O resumo por pessoa é o lugar da folha de trabalho (worksheet) que o gestor vai criar.

export type VendedorPainel = { codigo: number; nome: string; usuario_id: string | null };
type Visao = { id: string; nome: string; filtros: string };
type Props = {
  hoje: string; gestor: boolean; meu: string; sitsGuardadas: string;
  lista: OsPainel[]; encerradas: SituacaoEncerrada[]; maxEncerradas: number;
  vendedores: VendedorPainel[]; mes: ResumoMes; resultado: ResultadoMes | null; estadiaDesde: number;
  cartoes: string[]; visoes: Visao[];
  /** Quem está usando a tela. */ eu: string;
  /** null = falta rodar o SQL dos contatos: sem Registrar. */ contatos: Contato[] | null;
  /** null = falta rodar o SQL das retiradas: sem Retirar. */ retiradas: Retirada[] | null;
};

const PASSO = 100;
const UM_ANO = 60 * 60 * 24 * 365;
const SELO: Record<string, string> = { ok: "vd", amarelo: "am", vermelho: "vm", sem: "" };
const COR_SITUACAO: Record<string, string> = { orcada: "rx", aguardando_aprovacao: "rx", aprovada: "az", em_andamento: "az", aguardando_componentes: "am", aguardando_peca: "am", servico_concluido: "vd" };
const curto = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
const inteiro = (v: number) => Math.round(v).toLocaleString("pt-BR");
/** As situações marcadas valem na próxima abertura do Painel, neste computador (gestor, 13/12/2026). */
const lembrarSituacoes = (sits: string[]) => { document.cookie = `painel_sits=${encodeURIComponent(sits.join("|"))}; path=/; max-age=${UM_ANO}; samesite=lax`; };
/** Troca a URL sem ir ao servidor e avisa a tela na hora (pelo Next, o clique demorava a aparecer). */
const MUDOU = "painel-url";
const trocarUrl = (url: string) => { window.history.replaceState(null, "", url); window.dispatchEvent(new Event(MUDOU)); };
const ouvirUrl = (avisar: () => void) => {
  for (const e of [MUDOU, "popstate"]) window.addEventListener(e, avisar);
  return () => { for (const e of [MUDOU, "popstate"]) window.removeEventListener(e, avisar); };
};
const soma = (l: OsPainel[], f: (o: OsPainel) => number | null) => l.reduce((s, o) => s + (f(o) ?? 0), 0);

export default function PainelNovo(x: Props) {
  const { hoje, gestor, meu, eu } = x;
  // ── Contatos com o cliente: o que veio do servidor mais o que se registra aqui.
  const [contatos, setContatos] = useState(x.contatos ?? []);
  const comContatos = x.contatos != null;
  const lista = useMemo(() => {
    const ultimo = contatosPorOs(contatos, hoje);
    return ultimo.size ? x.lista.map((o) => (ultimo.has(o.bling_id) ? { ...o, contato: ultimo.get(o.bling_id) } : o)) : x.lista;
  }, [x.lista, contatos, hoje]);
  const [abertaId, setAbertaId] = useState<number | null>(null);
  const [historico, setHistorico] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; desfazer?: Contato } | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), aviso.desfazer ? 12000 : 6000); return () => clearTimeout(t); }, [aviso]);
  const retirada = useRetirada(lista, x.retiradas, useCallback((texto: string) => setAviso({ texto }), []));
  const registrar = useCallback((o: OsPainel) => setAbertaId(o.bling_id), []);
  const aberta = abertaId == null ? undefined : lista.find((o) => o.bling_id === abertaId);
  const salvou = (c: Contato, extra?: string) => {
    setAbertaId(null);
    setContatos((l) => [c, ...l]);
    const o = x.lista.find((y) => y.bling_id === c.bling_id);
    const bling = o ? faltaNoBling({ ...o, contato: contatosPorOs([c], hoje).get(c.bling_id) }) : "";
    setAviso({ texto: [`OS ${c.numero}: ${textoDoContato(c, hoje)}.`, bling && `Agora falta: ${bling.toLowerCase().replace("bling", "Bling").replace("aprovada", "Aprovada")}.`, c.volta && `Volta à fila ${diaBr(c.volta, hoje)}.`, extra].filter(Boolean).join(" "), desfazer: c });
  };
  const desfazer = async (c: Contato) => {
    const r = await desfazerContato(c.id).catch(() => ({ ok: false, erro: "Sem conexão: não desfiz." }));
    if (r.ok) setContatos((l) => l.filter((y) => y.id !== c.id));
    setAviso({ texto: r.ok ? `OS ${c.numero}: registro desfeito.` : ("erro" in r && r.erro) || "Não consegui desfazer." });
  };

  const padrao: Padrao = useMemo(() => ({ meu: gestor ? "" : meu, sits: x.sitsGuardadas }), [gestor, meu, x.sitsGuardadas]);
  const feriados = useMemo(() => new Set(x.resultado?.feriados ?? []), [x.resultado]);
  const datas: Datas = useMemo(() => ({ hoje, proximo: proximoAberto(hoje, feriados) }), [hoje, feriados]);
  const nomes = useMemo(() => {
    const m = new Map<string, { nome: string; chave: string; grupo: GrupoOp }>();
    for (const o of lista) if (!m.has(o.situacao)) m.set(o.situacao, { nome: o.situacao, chave: o.chave, grupo: o.grupo });
    return [...m.values()].sort((a, b) => ordemDoCaminho(a.chave) - ordemDoCaminho(b.chave) || a.nome.localeCompare(b.nome));
  }, [lista]);

  // ── Filtros: a URL é a única fonte. O clique lê a URL de agora (não a da última tela
  // desenhada), então dois cliques seguidos nunca perdem a primeira marca.
  const doServidor = useSearchParams().toString();
  const busca = useSyncExternalStore(ouvirUrl, () => new URLSearchParams(window.location.search).toString(), () => doServidor);
  const f = useMemo(() => lerFiltros(Object.fromEntries(new URLSearchParams(busca)), padrao, nomes), [busca, padrao, nomes]);
  const mudar = (como: (f: FiltrosPainel) => FiltrosPainel, guardarSituacoes = false) => {
    const novo = como(lerFiltros(Object.fromEntries(new URLSearchParams(window.location.search)), padrao, nomes));
    if (guardarSituacoes) lembrarSituacoes(novo.sits);
    const q = paraConsulta(novo, padrao);
    trocarUrl(q ? `/painel?${q}` : "/painel");
  };
  const marcar = (k: FiltroLista, v: string) => mudar((a) => alternar(a, k, v), k === "sits");
  const consulta = paraConsulta(f, padrao);

  // ── Encerradas: só vêm do servidor quando marcadas.
  const nomesEnc = useMemo(() => x.encerradas.filter((e) => !nomes.some((n) => n.nome === e.nome)), [x.encerradas, nomes]);
  const encMarcadas = nomesEnc.filter((e) => f.sits.includes(e.nome)).map((e) => e.nome);
  const pedido = encMarcadas.length ? JSON.stringify([encMarcadas, periodoEntrada(f, hoje)]) : "";
  const [enc, setEnc] = useState<{ pedido: string; lista: OsPainel[]; erro?: boolean }>({ pedido: "", lista: [] });
  useEffect(() => {
    if (!pedido) return;
    let vale = true;
    const [quais, periodo] = JSON.parse(pedido);
    lerEncerradas(quais, periodo).then((l) => vale && setEnc({ pedido, lista: l }), () => vale && setEnc({ pedido, lista: [], erro: true }));
    return () => { vale = false; };
  }, [pedido]);
  const buscandoEnc = Boolean(pedido) && enc.pedido !== pedido;
  const todas = useMemo(() => (pedido && enc.pedido === pedido ? [...lista, ...enc.lista] : lista), [lista, enc, pedido]);
  const [verEnc, setVerEnc] = useState(false);

  // ── Contas
  const ctx = useMemo(() => ({ ...datas, estadiaDesde: x.estadiaDesde }), [datas, x.estadiaDesde]);
  const passa = useMemo(() => filtro(f, ctx), [f, ctx]);
  const mostradas = useMemo(() => ordenarPainel(todas.filter((o) => passa(o)), f.ordem, datas, f.q), [todas, passa, f.ordem, datas, f.q]);
  // Busca: a nota diz o que é só parecido e o que os outros filtros estão escondendo.
  const nota = useMemo(() => notaDoPainel(f.q), [f.q]);
  const comBusca = f.q.trim() !== "";
  const parecidas = comBusca ? mostradas.filter((o) => nota(o) >= PARECIDO).length : 0;
  const escondidas = useMemo(() => (comBusca ? todas.filter((o) => o.grupo !== "encerradas" && !passa(o) && nota(o) < FORA).length : 0), [comBusca, todas, passa, nota]);
  const semSit = useMemo(() => { const c = new Map<string, number>(); for (const o of lista) if (passa(o, true)) c.set(o.situacao, (c.get(o.situacao) ?? 0) + 1); return c; }, [lista, passa]);
  const doVend = useMemo(() => lista.filter((o) => doVendedor(o, f.vend)), [lista, f.vend]);
  const filas = useMemo(() => {
    const m = new Map<string, OsPainel[]>(Object.keys(FILAS).map((k) => [k, []]));
    for (const o of doVend) m.get(filaDe(o, datas))?.push(o);
    return m;
  }, [doVend, datas]);
  const paraFazer = [...filas.values()].reduce((s, l) => s + l.length, 0);
  const voltam = useMemo(() => doVend.filter((o) => emEspera(o, hoje)), [doVend, hoje]);
  const proximaVolta = voltam.map((o) => o.contato!.volta!).sort()[0];
  const historia = useMemo(() => { const minhas = new Set(lista.filter((o) => String(o.vendedor) === padrao.meu).map((o) => o.bling_id)); return padrao.meu ? contatos.filter((c) => c.por === eu || minhas.has(c.bling_id)) : contatos; }, [lista, contatos, padrao.meu, eu]);
  const antigas = doVend.filter((o) => ehAntiga(o, hoje) && !filaDe(o, datas) && !emEspera(o, hoje) && Object.values(FILAS).some((r) => r.regra(o, datas))).length;

  const nomeVendedor = (c: number) => x.vendedores.find((v) => v.codigo === c)?.nome ?? `Vendedor ${c}`;
  const listaChips = chips(f, { hoje, meu: padrao.meu, nomeVendedor });
  const outrosFiltros = listaChips.filter((c) => !("q" in c.tirar)).map((c) => c.texto);
  const verTodasDaBusca = () => mudar((a) => ({ ...limpar(a), q: a.q }));
  const temFiltro = listaChips.length > 0 && !(listaChips.length === 1 && padrao.meu !== "" && f.vend.join() === padrao.meu);
  const visaoAtual = x.visoes.find((v) => paraConsulta(lerFiltros(Object.fromEntries(new URLSearchParams(v.filtros)), padrao, nomes), padrao) === consulta && consulta !== "");
  const [quantas, setQuantas] = useState(PASSO);

  const linha = (k: FiltroLista, rotulo: string, ops: [string, string][]) => (
    <div className="pn-seg" role="group" aria-label={rotulo} data-teste={`seg-${k}`}>
      {ops.map(([v, t]) => {
        const ligado = v ? f[k].includes(v) : f[k].length === 0;
        return <button type="button" key={v} className={ligado ? "on" : ""} aria-pressed={ligado} onClick={() => marcar(k, v)} data-v={v}>{ligado && v ? "✓ " : ""}{t}</button>;
      })}
    </div>
  );

  return (
    <div className="painel-novo">
      <div className="pn-l">
        <h1>Painel de OS</h1>
        <div className="pn-l pn-dir">
          {linha("vend", "Vendedor", [["", "Todos"], ...x.vendedores.map((v): [string, string] => [String(v.codigo), String(v.codigo) === padrao.meu ? "Minhas" : v.nome]), ["sem", "Sem vendedor"]])}
        </div>
      </div>

      <Resultado x={x} f={f} feriados={feriados} doVend={doVend} nomes={nomes} ctx={ctx} mudar={mudar} consulta={consulta} nomeVendedor={nomeVendedor} />

      <section className="pn-cx" data-teste="fazer-hoje">
        <div className="pn-l pn-cab">
          <h2>Fazer hoje</h2>
          <small>{paraFazer} OS para falar com o cliente</small>
          {antigas > 0 && <small className="pn-dir" title={`Entraram há mais de ${FILA_MAX_DIAS} dias. Continuam na lista abaixo e nos valores.`}>{antigas} OS com mais de {FILA_MAX_DIAS} dias de casa ficam fora desta fila</small>}
          {comContatos && <button type="button" className={`pn-chip${antigas ? "" : " pn-dir"}`} onClick={() => setHistorico(true)} data-teste="historico">Contatos registrados</button>}
        </div>
        <Pessoas lista={lista} datas={datas} vendedores={x.vendedores} meu={padrao.meu} vend={f.vend} marcar={(v) => marcar("vend", v)} contatos={comContatos ? contatos : null} eu={eu} />
        <div className="pn-fila">
          {Object.entries(FILAS).map(([k, r]) => {
            const l = filas.get(k)!, on = f.fila.includes(k);
            return (
              <button type="button" key={k} className={`f-${k}${on ? " on" : ""}`} aria-pressed={on} onClick={() => marcar("fila", k)} data-teste={`fila-${k}`}>
                <b>{l.length}</b>
                <span><strong>{on ? "✓ " : ""}{r.rotulo}</strong><small>{curto(soma(l, k === "re" ? (o) => o.valor : aReceber))} · {r.explica}</small></span>
              </button>
            );
          })}
          {comContatos && (
            <button type="button" className={`f-de${f.fila.includes(VOLTAM) ? " on" : ""}`} aria-pressed={f.fila.includes(VOLTAM)} onClick={() => marcar("fila", VOLTAM)} data-teste="fila-de">
              <b>{voltam.length}</b>
              <span><strong>{f.fila.includes(VOLTAM) ? "✓ " : ""}Voltam outro dia</strong><small>{proximaVolta ? `próxima: ${diaBr(proximaVolta, hoje)}` : "já falamos, com dia para voltar"}</small></span>
            </button>
          )}
        </div>
      </section>

      <section className="pn-cx">
        <div className="pn-l pn-sit" role="group" aria-label="Situação, pode marcar várias" data-teste="situacoes">
          <button type="button" className={f.sits.length ? "" : "on"} aria-pressed={!f.sits.length} onClick={() => marcar("sits", "")}>Todas abertas<em>{[...semSit.values()].reduce((s, n) => s + n, 0)}</em></button>
          {nomes.map((n) => <BotaoSituacao key={n.nome} nome={n.nome} qtd={semSit.get(n.nome) ?? 0} on={f.sits.includes(n.nome)} onClick={() => marcar("sits", n.nome)} />)}
          {nomesEnc.length > 0 && <button type="button" className="pn-abre" aria-expanded={verEnc || encMarcadas.length > 0} onClick={() => setVerEnc((v) => !v)} data-teste="ver-encerradas">Encerradas {verEnc || encMarcadas.length > 0 ? "▴" : "▾"}</button>}
          {(verEnc || encMarcadas.length > 0) && nomesEnc.map((n) => <BotaoSituacao key={n.nome} nome={n.nome} qtd={n.qtd} on={f.sits.includes(n.nome)} onClick={() => marcar("sits", n.nome)} />)}
        </div>
        <div className="pn-l pn-bus">
          <Busca valor={f.q} mudar={(q) => mudar((a) => ({ ...a, q }))} />
          {linha("marca", "Marca", [["", "Todas"], ["Makita", "Makita"], ["Bosch", "Bosch"], ["Skil", "Skil"], ["DeWalt", "DeWalt"], ["outras", "Outras"]])}
          {linha("prazo", "Prazo", [["", "Prazo: todos"], ["atrasadas", "Atrasadas"], ["vencendo", "Vencendo"], ["no_prazo", "No prazo"]])}
        </div>
        <div className="pn-l pn-bus pn-b2">
          {linha("pf", "Tipo de cliente", [["", "PF e empresa"], ["pf", "Pessoa física"], ["pj", "Empresa"]])}
          {linha("chance", "Chance", [["", "Chance: todas"], ["alta", "Alta"], ["media", "Média"], ["baixa", "Baixa"]])}
          <div className="pn-seg" role="group" aria-label="Entrada da OS" data-teste="seg-per">
            {([["", "Entrada: todas"], ["hoje", "Hoje"], ["7d", "7 dias"], ["mes", "Este mês"]] as const).map(([v, t]) => {
              const on = v ? f.per === v : !f.per && !f.de && !f.ate;
              return <button type="button" key={v} className={on ? "on" : ""} aria-pressed={on} onClick={() => mudar((a) => ({ ...a, per: a.per === v ? "" : v, de: "", ate: "" }))}>{t}</button>;
            })}
          </div>
          <PeriodoEntrada key={`${f.per}-${f.de}-${f.ate}`} per={f.per} de={f.de} ate={f.ate} hoje={hoje} rotulo={rotuloEntrada(f, hoje)} onFiltrar={(p) => mudar((a) => ({ ...a, ...p }))} />
          <Minimo valor={f.min} mudar={(min) => mudar((a) => ({ ...a, min }))} />
        </div>

        <div className="pn-l pn-res">
          <strong data-teste="resumo">{mostradas.length} OS · {curto(soma(mostradas, aReceber))} a receber se tudo fechar</strong>
          <span className="pn-l" data-teste="filtros-ativos">
            {listaChips.map((c) => <button type="button" key={c.texto} className="pn-chip" aria-label={`Tirar filtro ${c.texto}`} onClick={() => mudar((a) => ({ ...a, ...tirarAgora(a, c.tirar, f) }), "sits" in c.tirar)}>{c.texto} ✕</button>)}
            {temFiltro && <button type="button" className="pn-chip pn-limpa" onClick={() => mudar(limpar, true)} data-teste="limpar">Limpar tudo</button>}
          </span>
          <span className="pn-l pn-dir">
            {buscandoEnc && <small role="status">Buscando as encerradas…</small>}
            {!buscandoEnc && enc.erro && pedido && <small className="pn-tg vm" role="alert">Não consegui buscar as encerradas</small>}
            {!buscandoEnc && pedido && enc.lista.length >= x.maxEncerradas && <small className="pn-tg am">Encerradas: só as {x.maxEncerradas} mais recentes. Use o 📅 Período</small>}
            <OrdemDaLista ordem={f.ordem} mudar={(ordem) => mudar((a) => ({ ...a, ordem }))} />
          </span>
        </div>
        {comBusca && (escondidas > 0 || parecidas > 0) && (
          <div className="pn-l pn-achou" role="status" data-teste="aviso-busca">
            {escondidas > 0 && <><strong data-teste="escondidas">Mais {escondidas} OS desta busca {escondidas === 1 ? "está escondida" : "estão escondidas"} pelos filtros: {outrosFiltros.join(", ")}.</strong>
              <button type="button" className="pn-chip" onClick={verTodasDaBusca} data-teste="ver-escondidas">Mostrar todas</button></>}
            {parecidas > 0 && <small data-teste="parecidas">{parecidas} com nome só parecido, no fim da lista: confira o telefone.</small>}
          </div>
        )}
        {(x.visoes.length > 0 || temFiltro) && (
          <div className="pn-l pn-visoes" data-teste="visoes">
            {x.visoes.length > 0 && <small>Visões salvas:</small>}
            {x.visoes.map((v) => (
              <button type="button" key={v.id} className={`pn-chip${visaoAtual?.id === v.id ? " on" : ""}`}
                onClick={() => mudar(() => lerFiltros(Object.fromEntries(new URLSearchParams(v.filtros)), padrao, nomes))}>⭐ {v.nome}</button>
            ))}
            {visaoAtual ? (
              <form action={apagarVisao}><input type="hidden" name="id" value={visaoAtual.id} /><button type="submit" className="pn-chip" data-teste="apagar-visao">Apagar &quot;{visaoAtual.nome}&quot;</button></form>
            ) : temFiltro && (
              <details className="pn-salvar">
                <summary className="pn-chip" data-teste="salvar-visao">Salvar esta seleção</summary>
                <form action={salvarVisao}>
                  <input type="hidden" name="filtros" value={consulta} />
                  <input type="text" name="nome" maxLength={40} placeholder="Nome da visão" required aria-label="Nome da visão" />
                  <button type="submit">Salvar</button>
                </form>
              </details>
            )}
          </div>
        )}

        <table className="pn-tabela" data-teste="lista-painel">
          <thead><tr><th>OS</th><th>Cliente</th><th>Máquina</th><th>Situação</th><th>Tempo · prazo</th><th>Data combinada</th><th className="num">Falta receber</th><th>Chance</th><th>Próxima ação</th><th>Documentos</th>{comContatos && <th>Contato</th>}</tr></thead>
          <tbody>
            {mostradas.length === 0 && <tr className="pn-vazia"><td colSpan={11}>{buscandoEnc ? "Buscando…" : comBusca && !escondidas && !encMarcadas.length ? "Nenhuma OS aberta com essa busca. As já entregues ficam em Encerradas, junto das situações." : "Nenhuma OS com essa seleção."}</td></tr>}
            {mostradas.slice(0, quantas).map((o) => <LinhaOs key={o.bling_id} o={o} datas={datas} gestor={gestor} registrar={comContatos ? registrar : undefined} parecida={comBusca && nota(o) >= PARECIDO}
              retirada={retirada.porOs.get(o.bling_id)} marcada={retirada.escolhidas.includes(o)} ocupada={retirada.ocupadas.includes(o.bling_id)} barrada={porQueBarrada(o, retirada)} parou={retirada.parou}
              pedir={retirada.ligada ? retirada.pedir : undefined} reimprimir={retirada.reimprimir} marcar={retirada.marcar} cancelar={retirada.cancelar} />)}
          </tbody>
        </table>
        {mostradas.length > quantas && <p className="pn-mais"><button type="button" onClick={() => setQuantas((q) => q + PASSO)} data-teste="mostrar-mais">Mostrar mais {Math.min(PASSO, mostradas.length - quantas)} de {mostradas.length - quantas}</button></p>}
      </section>

      {aberta && assuntoDe(aberta) && <Registrar key={aberta.bling_id} o={aberta} feriados={feriados} hoje={hoje} eu={eu} gestor={gestor} contatos={contatos.filter((c) => c.bling_id === aberta.bling_id)} desfazer={desfazer} salvou={salvou} onFechar={() => setAbertaId(null)} />}
      {historico && <Historico contatos={historia} hoje={hoje} eu={eu} gestor={gestor} desfazer={desfazer} onFechar={() => setHistorico(false)} />}
      {retirada.cancelando && <CancelarRetirada key={retirada.cancelando.id} r={retirada.cancelando} onFechar={() => retirada.cancelar(null)} cancelou={retirada.cancelou} />}
      <BarraRetirada c={retirada} alta={aviso != null} />
      {aviso && <div className="pn-aviso" role="status" data-teste="aviso-contato"><span>{aviso.texto}</span>{aviso.desfazer && <button type="button" onClick={() => { const c = aviso.desfazer!; setAviso(null); void desfazer(c); }} data-teste="desfazer">Desfazer</button>}</div>}
    </div>
  );
}

/** O ✕ tira só o que o chip mostra, mesmo que outra opção tenha sido marcada logo antes. */
function tirarAgora(agora: FiltrosPainel, tirar: Partial<FiltrosPainel>, visto: FiltrosPainel): Partial<FiltrosPainel> {
  const [k, v] = Object.entries(tirar)[0] as [keyof FiltrosPainel, string | string[]];
  if (!Array.isArray(v)) return tirar;
  const saiu = (visto[k] as string[]).filter((y) => !v.includes(y));
  return { [k]: (agora[k] as string[]).filter((y) => !saiu.includes(y)) };
}

function BotaoSituacao({ nome, qtd, on, onClick }: { nome: string; qtd: number; on: boolean; onClick: () => void }) {
  return <button type="button" className={on ? "on" : ""} aria-pressed={on} onClick={onClick} data-sit={nome}>{on ? "✓ " : ""}{nome.charAt(0).toUpperCase() + nome.slice(1)}<em>{qtd.toLocaleString("pt-BR")}</em></button>;
}

function OrdemDaLista({ ordem, mudar }: { ordem: Ordem; mudar: (o: Ordem) => void }) {
  return (
    <span className="pn-seg" role="group" aria-label="Ordem da lista" data-teste="ordem">
      {([["", "Mais urgentes"], ["valor", "Maior valor"], ["paradas", "Mais paradas"], ["recentes", "Mais recentes"]] as [Ordem, string][]).map(([v, t]) => (
        <button type="button" key={v} className={ordem === v ? "on" : ""} aria-pressed={ordem === v} onClick={() => mudar(v)}>{t}</button>
      ))}
    </span>
  );
}

/** Campo que filtra enquanto se digita, com uma pausa curta para não travar. */
function useCampo(valor: string, mudar: (v: string) => void) {
  const campo = useRef<HTMLInputElement>(null);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Mudou por fora (✕, visão salva, Limpar): o campo acompanha.
  useEffect(() => { const c = campo.current; if (c && c.value.trim() !== valor.trim() && (document.activeElement !== c || !valor)) { clearTimeout(relogio.current); c.value = valor; } }, [valor]);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const digitou = (v: string) => { clearTimeout(relogio.current); relogio.current = setTimeout(() => mudar(v), 200); };
  return { ref: campo, defaultValue: valor, onInput: (e: React.FormEvent<HTMLInputElement>) => digitou(e.currentTarget.value) };
}
function Busca({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  const campo = useCampo(valor, mudar);
  return <input type="search" className="pn-q" {...campo} placeholder="Procurar OS, cliente, telefone, máquina ou observação" aria-label="Procurar OS, cliente, telefone, máquina ou observação" data-teste="busca" />;
}
function Minimo({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  const campo = useCampo(valor, mudar);
  return <label className="pn-min">mínimo R$ <input {...campo} inputMode="decimal" data-teste="minimo" /></label>;
}

/** Resumo por pessoa. O vendedor vê o dele; o gestor vê o de cada vendedor (e, no futuro, a folha de cada um). */
function Pessoas({ lista, datas, vendedores, meu, vend, marcar, contatos, eu }: { lista: OsPainel[]; datas: Datas; vendedores: VendedorPainel[]; meu: string; vend: string[]; marcar: (v: string) => void; contatos: Contato[] | null; eu: string }) {
  const resumos = useMemo(() => {
    const m = new Map<string, { qtd: number; valor: number; risco: number; voltam: number }>();
    for (const o of lista) {
      if (o.vendedor == null) continue;
      const fila = filaDe(o, datas), volta = emEspera(o, datas.hoje) && o.contato!.volta === datas.proximo;
      if (!fila && !volta) continue;
      const r = m.get(String(o.vendedor)) ?? { qtd: 0, valor: 0, risco: 0, voltam: 0 };
      m.set(String(o.vendedor), r);
      if (volta) { r.voltam++; continue; }
      r.qtd++; r.valor += aReceber(o); if (fila === "ri") r.risco++;
    }
    return m;
  }, [lista, datas]);
  const feitos = (id: string | null) => (contatos && id ? contatos.filter((c) => c.por === id && c.quando === datas.hoje).length : 0);
  const texto = (c: string, id: string | null) => {
    const r = resumos.get(c) ?? { qtd: 0, valor: 0, risco: 0, voltam: 0 };
    return <>Para fazer: {r.qtd} · {curto(r.valor)}{r.risco ? ` · ${r.risco} em risco` : ""}{contatos && <small>Feitos hoje: {feitos(id)} · Voltam {diaBr(datas.proximo, datas.hoje)}: {r.voltam}</small>}</>;
  };
  if (meu) return <div className="pn-l pn-pes" data-teste="resumo-pessoas"><div><strong>Meu resumo</strong>{texto(meu, eu)}</div></div>;
  const quem = vendedores.filter((v) => v.usuario_id || resumos.has(String(v.codigo)));
  if (!quem.length) return null;
  return (
    <div className="pn-l pn-pes" data-teste="resumo-pessoas">
      {contatos && !vendedores.some((v) => v.usuario_id === eu) && <div><strong>Você</strong>Feitos hoje: {feitos(eu)}</div>}
      {quem.map((v) => {
        const c = String(v.codigo), on = vend.includes(c);
        return <button type="button" key={c} className={on ? "on" : ""} aria-pressed={on} onClick={() => marcar(c)}><strong>{on ? "✓ " : ""}{v.nome}</strong>{texto(c, v.usuario_id)}</button>;
      })}
    </div>
  );
}

type PropsResultado = {
  x: Props; f: FiltrosPainel; feriados: ReadonlySet<string>; doVend: OsPainel[]; nomes: { nome: string; chave: string; grupo: GrupoOp }[];
  ctx: Datas & { estadiaDesde: number }; mudar: (como: (f: FiltrosPainel) => FiltrosPainel) => void; consulta: string; nomeVendedor: (c: number) => string;
};
/** Metas do período e cartões do que está na loja agora (clicar filtra a lista; clicar de novo tira). */
function Resultado({ x, f, feriados, doVend, nomes, ctx, mudar, consulta, nomeVendedor }: PropsResultado) {
  const [per, setPer] = useState<PeriodoMeta>("mes");
  const { hoje, mes, resultado } = x;
  const um = f.vend.length === 1;
  const dono = um ? (f.vend[0] === "sem" ? "Sem vendedor" : f.vend[0] === x.meu && !x.gestor ? "Suas" : nomeVendedor(Number(f.vend[0]))) : "";
  const quando = { hoje: "hoje", semana: "na semana", mes: "no mês" }[per];

  const meta = (teste: string, rotulo: string, real: number, metaMes: number, mostra: (v: number) => string, extra?: React.ReactNode) => {
    const m = metaDoPeriodo(metaMes, per, hoje, feriados), selo = seloDoRitmo(real, m.esperado);
    return (
      <div className="pn-cx" data-teste={teste}>
        <div className="t">{rotulo}</div>
        <div className="n">{mostra(real)}</div>
        {um || f.vend.length > 1 ? <div className="r"><span>{um ? dono : `${f.vend.length} vendedores`}, {quando}</span></div> : m.meta === 0 ? <div className="r"><span>Loja fechada hoje</span></div> : (
          <>
            <div className="bar" title="A marca preta é o esperado até hoje"><i style={{ width: `${Math.min(100, (real / m.meta) * 100)}%` }} /><u style={{ left: `${Math.min(99.5, m.fracaoPassada * 100)}%` }} /></div>
            <div className="r"><span>Meta {mostra(m.meta)}</span><span className={`pn-tg ${SELO[selo]}`}>{selo === "ok" ? "no ritmo" : `era para ter ${mostra(m.esperado)}`}</span></div>
          </>
        )}
        {extra}
      </div>
    );
  };
  // Cartão de situações: marca todas de uma vez; se já são exatamente essas, desmarca.
  const estoque = (g: string, rotulo: string, valor: number, texto: string, extra?: React.ReactNode, teste = `cartao-${g}`, nota?: string) => {
    const sits = situacoesDoCartao(g, nomes);
    const on = sits ? sits.length > 0 && sits.length === f.sits.length && sits.every((s) => f.sits.includes(s)) : g === "hoje" ? f.per === "hoje" : f.g === g;
    const clicar = () => mudar((a) => (sits ? { ...a, sits: on ? [] : sits } : g === "hoje" ? { ...a, per: on ? "" : "hoje", de: "", ate: "" } : { ...a, g: on ? "" : g }));
    return (
      <div className={`pn-cx${on ? " at" : ""}`} key={teste} data-teste={teste}>
        <div className="t"><button type="button" className="gr" aria-pressed={on} onClick={clicar}>{rotulo}</button></div>
        <div className="n">{nota ?? curto(valor)}</div>
        <div className="r"><span>{texto}</span></div>
        {extra}
      </div>
    );
  };
  const doCartao = (g: string) => { const s = situacoesDoCartao(g, nomes); return s ? doVend.filter((o) => s.includes(o.situacao)) : g === "hoje" ? doVend.filter((o) => (o.data ?? "").slice(0, 10) === hoje) : doVend.filter((o) => cartaoProprio(g, o, ctx)); };
  const cp = doCartao("componente"), ng = doCartao("negociacao"), pr = doCartao("concluidas"), pot = doCartao("potencial");

  const escolhido = (chave: string, pos: number) => {
    const rotulo = CARTOES_ESCOLHA.find((c) => c.chave === chave)!.rotulo, teste = `cartao-escolha-${pos}`;
    const trocar = (
      <details className="pn-troca" key={chave}>
        <summary title="Trocar este cartão" aria-label={`Trocar o cartão ${rotulo}`}>⚙</summary>
        <form action={salvarCartao}>
          <input type="hidden" name="posicao" value={pos} /><input type="hidden" name="volta" value={consulta ? `/painel?${consulta}` : "/painel"} />
          <select name="cartao" defaultValue={chave} aria-label="Cartão">{CARTOES_ESCOLHA.map((c) => <option key={c.chave} value={c.chave}>{c.rotulo}</option>)}</select>
          <button type="submit">Trocar</button>
        </form>
      </details>
    );
    const fixo = (n: string, linha: string) => <div className="pn-cx" key={teste} data-teste={teste}><div className="t">{rotulo}</div><div className="n">{n}</div><div className="r"><span>{linha}</span></div>{trocar}</div>;
    if (chave === "aprovacao_mes") return fixo(mes.aprovacao == null ? "—" : `${Math.round(mes.aprovacao * 100)}%`, "das OS do mês já decididas");
    if (chave === "ticket_mes") return fixo(mes.ticket == null ? "—" : curto(mes.ticket), "aprovadas que entraram no mês");
    const l = doCartao(chave);
    if (chave === "hoje") return estoque(chave, rotulo, 0, `${l.length} ainda abertas`, trocar, teste, String(mes.hoje));
    return estoque(chave, rotulo, 0, curto(soma(l, aReceber)), trocar, teste, String(l.length));
  };

  const entradas = resultado && realizado(resultado.entradas, per, hoje, f.vend), aprov = resultado && realizado(resultado.aprovacoes, per, hoje, f.vend);
  const p = limitesDaMeta(per, hoje), m = mes.metrica, dec = (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
  return (
    <>
      <div className="pn-l pn-meta-cab">
        <h2>Resultado e loja agora</h2>
        <span className="pn-seg pn-dir" role="group" aria-label="Período das metas" data-teste="periodo-metas">
          {([["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"]] as const).map(([v, t]) => <button type="button" key={v} className={per === v ? "on" : ""} aria-pressed={per === v} onClick={() => setPer(v)}>{t}</button>)}
        </span>
      </div>
      <section className="pn-mts" aria-label={`Resultado de ${p.de} a ${p.ate} e OS na loja`} data-teste="cartoes">
        {resultado && entradas && aprov ? (
          <>
            {meta("meta-entradas", "Entrada de máquinas", entradas.qtd, resultado.metas.entrada, inteiro, !f.vend.length && per === "mes" && (
              <small className="x" title="Média de OS por dia de loja aberta: este mês, mês anterior e ano">por dia {dec(m.mediaDia)} · mês ant. {dec(m.mediaMesAnterior)} · ano {dec(m.mediaAno)}</small>))}
            {meta("meta-aprovacoes", "Aprovações", aprov.qtd, resultado.metas.aprovacoes, inteiro)}
            {meta("meta-valor", "Valor aprovado", aprov.valor, resultado.metas.valor, curto)}
          </>
        ) : <div className="pn-cx" role="alert"><div className="t">Metas</div><div className="r"><span>Não consegui ler as metas agora. O resto do Painel está certo.</span></div></div>}
        {estoque("negociacao", "Em negociação", soma(ng, (o) => o.valor), `${ng.length} OS`)}
        {estoque("componente", "Aguardando componentes", soma(cp, (o) => o.falta), `${cp.length} OS, falta receber`)}
        {estoque("concluidas", "Prontas", soma(pr, (o) => o.falta), `${pr.length} OS, falta receber`, <Link href="/painel/conferencia" className="cf" data-teste="link-conferencia">Lista para conferir</Link>)}
        {estoque("potencial", "Potencial", soma(pot, (o) => o.falta), `${pot.length} OS, de aprovadas até prontas`)}
        {x.cartoes.map(escolhido)}
      </section>
    </>
  );
}

type PropsLinhaOs = {
  o: OsPainel; datas: Datas; gestor: boolean; registrar?: (o: OsPainel) => void; /** Achada só por nome parecido. */ parecida?: boolean;
  retirada?: Retirada; marcada: boolean; ocupada: boolean; barrada: string; parou: boolean; /** Sem ele, sem Retirar. */ pedir?: ControleRetirada["pedir"];
} & Pick<ControleRetirada, "reimprimir" | "marcar" | "cancelar">;
const LinhaOs = memo(function LinhaOs({ o, datas, gestor, registrar, parecida, retirada, marcada, ocupada, barrada, parou, pedir, reimprimir, marcar, cancelar }: PropsLinhaOs) {
  const fechada = o.grupo === "encerradas", recusada = o.grupo === "recusadas", receber = aReceber(o);
  const data = o.dataPrevista, vencida = !fechada && !recusada && data != null && (data < datas.hoje || emRisco(o, datas));
  const cor = COR_SITUACAO[chaveDaSituacao(o.situacao)] ?? "";
  const falou = acaoDoContato(o, datas.hoje), anotado = diaAnotado(o);
  return (
    <tr data-teste="linha-os" data-os={o.numero}>
      <td className="c-os"><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero />{o.local !== undefined && <small className={o.local ? "pn-local" : ""} title={o.local ? "Local da máquina (campo Localização do Bling)" : "Sem local na última cópia do campo Localização do Bling"} data-teste="local">{o.local || "sem local"}</small>}</td>
      <td className="c-cli">{o.cliente_id ? <Link href={`/?cliente=${o.cliente_id}`} prefetch={false} title="Abrir o cliente no Atendimento">{o.cliente}</Link> : <span className="pn-sv" title="A OS do Bling não está ligada a um cliente da base nova">{o.clienteBling || o.cliente}</span>}{o.telefone && <small className="pn-fone" data-teste="telefone">{formatarCelular(o.telefone)}</small>}{parecida && <small className="pn-tg am pn-parecida" data-teste="nome-parecido">nome parecido</small>}</td>
      <td className="c-maq"><strong>{o.maquina}</strong>{o.marca && !o.maquina.toLowerCase().includes(o.marca.toLowerCase()) && <small>{o.marca}</small>}</td>
      <td className="c-sit"><span className={`pn-tg ${cor}`}>{o.situacao.charAt(0).toUpperCase() + o.situacao.slice(1)}</span></td>
      <td className="c-tempo"><Tempo o={o} /></td>
      <td className="c-data" data-teste="data-combinada">{data ? <span className={vencida ? "pn-tg vm" : ""}>{data === datas.hoje ? "Hoje" : diaBr(data, datas.hoje)}</span> : <small>sem data</small>}{anotado && <small title="Dito pelo cliente e registrado aqui; ainda não é a Data prevista do Bling">cliente: {diaBr(anotado, datas.hoje)}</small>}</td>
      <td className="num c-valor" data-teste="valor">
        {fechada ? (o.total != null ? <span className="pn-sv">total {reais(o.total)}</span> : "—")
          : recusada ? <><strong>{receber ? reais(receber) : "—"}</strong><small>{receber ? "taxa de análise" : o.taxaReceber === 0 ? "sem taxa a receber" : ""}</small></>
          : o.valor == null ? <span className="pn-sv" title="Valor de R$ 20 mil ou mais (peça marcadora): fora das somas">{o.total != null ? "fora da soma" : "sem orçamento"}</span>
          : o.valor === 0 ? <small>sem orçamento</small>
          : <><strong>{o.falta ? reais(o.falta) : "Pago"}</strong>{o.pago > 0 && <small>de {reais(o.valor)}, pago {reais(o.pago)}</small>}</>}
        {o.conferirPagamento && <small className="pn-tg am" title="As observações internas falam em pagamento sem um valor PG R$ / PAGOU R$ claro">conferir pagamento</small>}
      </td>
      <td className="c-chance">{o.chance && <span className={`chance pn-tg ${{ alta: "vd", media: "am", baixa: "vm" }[norm(o.chance.rotulo)] ?? ""}`} title={`${o.chance.pct}% de aprovação em OS parecidas (máquina, valor${o.cliente_id ? " e cliente" : ""})`}>{o.chance.rotulo}</span>}</td>
      <td className="c-acao">{retirada ? null : falou ? <><strong className={falou.alerta ? "pn-verm" : ""}>{falou.titulo}</strong><small>{falou.nota}</small></> : <><strong className={o.faixa === "vermelho" ? "pn-verm" : ""}>{emRisco(o, datas) ? (data! < datas.hoje ? "Data vencida: combinar outra" : "Data chegando: confirmar com a oficina") : o.acao}</strong>
        {emRisco(o, datas) && <small>{o.acao}</small>}</>}
        {gestor && o.chave === "aprovada" && <Link href={`/pcp?picking=${o.bling_id}`} prefetch={false} className="pn-pick" data-teste="picking">Picking</Link>}
        {pedir && !fechada && <LinhaRetirada o={o} hoje={datas.hoje} retirada={retirada} marcada={marcada} ocupada={ocupada} barrada={barrada} parou={parou} pedir={pedir} reimprimir={reimprimir} marcar={marcar} cancelar={cancelar} />}
      </td>
      <td className="c-doc"><Documentos blingId={o.bling_id} numero={o.numero} docs={o.docs} pago={o.pago} falta={o.falta} conferir={o.conferirPagamento} grupo={o.grupoPagamento} /></td>
      {registrar && <td className="c-reg">{assuntoDe(o) && <button type="button" onClick={() => registrar(o)} data-teste="registrar" aria-label={`Registrar contato da OS ${o.numero}`}>Registrar</button>}</td>}
    </tr>
  );
});

function Tempo({ o }: { o: OsPainel }) {
  if (o.dias == null) return <span className="pn-sv">—</span>;
  const titulo = o.estimado
    ? "Já estava nesta situação quando o registro começou (11/12). Contado desde a entrada: o tempo real pode ser menor."
    : o.chave === "servico_concluido" ? "Desde a data de conclusão no Bling" : "Desde que o sistema viu a OS entrar nesta situação";
  const uteis = o.uteis ? (o.dias === 1 ? " útil" : " úteis") : "";
  return <span className={`pn-tg ${SELO[o.faixa]}`} title={titulo} data-faixa={o.faixa}>{o.estimado && o.dias > 0 ? "≥ " : ""}{o.dias === 0 ? "hoje" : `${o.dias} ${o.dias === 1 ? "dia" : "dias"}${uteis}`}</span>;
}

