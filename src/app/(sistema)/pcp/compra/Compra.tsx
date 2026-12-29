"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { freteDe, lerRetorno, passaDoLimite, prazoDaResposta, prazoPadrao, PRAZOS, reais, repartirChegada, soHunter, textoCompra, textoPedido, type Divergencia, type Giro, type ItemCompra, type MotivoFalta, type Linha } from "@/lib/compras";
import { CONTATO_FORNECEDOR, PEDIDO_EM_TESTE } from "@/lib/pedido-kommo";
import { juntar, leuTudo, type Lida } from "@/lib/resposta-fornecedor";
import type { Fornecedor, SitLote } from "@/lib/compras-servidor";
import { Janela, useAcao, Vivo } from "../ui";
import { NotasACobrar } from "@/componentes/Entradas";
import { Matriz } from "./Matriz";
import { Anexos, juntarArquivos, preparar, TETO_ENVIO, type Arquivo } from "./Anexos";
import { e, TabelaDoPedido, type OsVista } from "./Tabela";
import {
  buscarNoKommo, chegouCompra, clienteAceitou, conferirHunter, conferirPedido, devolvida, enviarCompraKommo, enviarPedidoKommo, liberarNaoChegou, escolhaDoSistema, escolher, lerComIa, liberarLote, marcarEnviado, marcarFornecedor, marcarTudo, mudarFrete, mudarQtd, novoLote, osDosProximosDias, osNoLote, passarAgora, pedidoFeito, precoMudou, pedirAceite, porEstoque, preencherMakita,
  salvarRetorno, usarCompativel, usarHunter,
} from "./acoes";
import type { Ajuda } from "./ajuda-servidor";

export type LinhaVista = Linha & { ordem: string[]; melhor: string | null; pronta: boolean; ninguemTem: boolean; valor: number; partes: { item: number; fornecedor: string; qtd: number; valor: number }[]; sobras: { item: number; qtd: number }[]; motivo: string | null; avisos: Record<string, { tarde: string[]; soTem: number | null }> };
type LoteVista = { id: number; situacao: SitLote; urgente: boolean; motivo: string | null; fretes: Record<string, number>; itens: ItemCompra[] };
const NOME_LOTE: Record<SitLote, [string, string]> = { cotando: ["cotando", "a"], marcus: ["com o Marcus", "a"], comprado: ["comprado, a caminho", ""], fim: ["tudo chegou", "o"] };
const numero = (t: string) => { const n = Number(t.trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
/** Leitura demorada por fora das ações, para não segurar os botões. Desiste em 30 segundos. */
async function ler<T>(lote?: number): Promise<T> {
  const r = await fetch(`/pcp/compra/ajuda${lote ? `?lote=${lote}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}
const osDaLinha = (l: Linha) => l.estoque ? "Estoque" : `OS ${e([...new Set(l.itens.filter((i) => !i.hunterOs).map((i) => i.n ?? "?"))])}`;
const listaCurta = (n: string[]) => `${n.slice(0, 8).join(", ")}${n.length > 8 ? ` e mais ${n.length - 8}` : ""}`;
const br = (n: number) => String(n).replace(".", ",");
const seloAtende = (a: OsVista) => a.tudo ? "Completa" : a.vai ? "Em parte" : "Ainda não atende";

export function Compra({ lotes, lote, linhas, fornecedores, os, atende, divergencias, valorOs, valorEstoque, limite, frete, gestor, pediuHoje }: {
  lotes: { id: number; situacao: SitLote; urgente: boolean; os: string[]; atende: OsVista[] }[]; lote: LoteVista | null; linhas: LinhaVista[]; fornecedores: Fornecedor[];
  os: { id: number; n: string; saida: string; marcada: boolean; corte: boolean }[]; atende: OsVista[]; divergencias: Divergencia[]; valorOs: number; valorEstoque: number; limite: number; frete: number; gestor: boolean; pediuHoje: string[];
}) {
  const acao = useAcao(), router = useRouter(), { rodar, ocupado } = acao;
  const chegadas = lote?.itens.filter((i) => i.situacao === "chegou").length ?? 0;
  return (
    <>
      <Vivo />
      <div className="of-lts">
        {lotes.map((l) => (
          <Link key={l.id} href={`/pcp/compra?lote=${l.id}`} className="of-lt" aria-current={l.id === lote?.id ? "true" : undefined}>
            <span className={`of-tg ${NOME_LOTE[l.situacao][1]}`}>{NOME_LOTE[l.situacao][0]}</span><b>Lote {l.id}{l.urgente ? ", urgente" : ""}</b>
            {l.atende.length ? ["Completa", "Em parte", "Ainda não atende"].map((nome) => {
              const g = l.atende.filter((o) => seloAtende(o) === nome).map((o) => o.n);
              return g.length > 0 && <small key={nome}><b className={nome === "Completa" ? "of-o" : nome === "Em parte" ? "of-am" : ""}>{nome === "Completa" && g.length > 1 ? "Completas" : nome}</b>: OS {listaCurta(g)}</small>;
            }) : <small>{l.os.length ? `OS ${listaCurta(l.os)}` : "vazio"}</small>}
          </Link>
        ))}
        <button type="button" className="of-lt nl" disabled={ocupado} onClick={() => rodar(novoLote, (r: { lote?: number }) => router.push(`/pcp/compra?lote=${r.lote}`))} data-teste="novo-lote">+ Novo lote</button>
      </div>
      <NotasACobrar key={chegadas} />
      {lote && linhas.length > 0 && <Etapas em={lote.situacao === "cotando" ? Number(linhas.some((l) => l.cotacoes.some((c) => c.respondido))) : lote.situacao === "marcus" ? 2 : lote.situacao === "comprado" ? 3 : 4} />}
      {!lote && <section className="of-cx"><p>Ainda não há lote de compra. A peça que você marcar como “Não tem” na separação abre um lote sozinha.</p></section>}
      {lote?.situacao === "cotando" && <Cotando {...{ acao, lote, linhas, fornecedores, os, atende, valorOs, valorEstoque, limite, frete, gestor, pediuHoje }} />}
      {lote?.situacao === "marcus" && (
        <section className="of-cx"><h2>Lote {lote.id} enviado para o Marcus</h2>
          {gestor ? <p><Link href={`/gerencia/compras?lote=${lote.id}`} className="of-b p" data-teste="ir-aprovar">Avaliar na Gerência</Link></p> : <p>{lote.itens.length} peças. Enquanto ele não libera, você pode abrir outro lote.</p>}
        </section>
      )}
      {(lote?.situacao === "comprado" || lote?.situacao === "fim") && <Comprado acao={acao} gestor={gestor} lote={lote} fornecedores={fornecedores} atende={atende} divergencias={divergencias} />}
      {acao.balao}
    </>
  );
}

function Etapas({ em }: { em: number }) {
  return <ol className="mz-et">{["Cotação", "Preços", "Aprovação", "Pedidos"].map((n, i) => <li key={n} className={i < em ? "f" : i === em ? "on" : undefined} aria-current={i === em ? "step" : undefined}>{n}</li>)}</ol>;
}

type Acao = ReturnType<typeof useAcao>;

function Cotando({ acao, lote, linhas, fornecedores, os, atende, valorOs, valorEstoque, limite, frete, gestor, pediuHoje }: {
  acao: Acao; lote: LoteVista; linhas: LinhaVista[]; fornecedores: Fornecedor[]; os: { id: number; n: string; saida: string; marcada: boolean; corte: boolean }[];
  atende: OsVista[]; valorOs: number; valorEstoque: number; limite: number; frete: number; gestor: boolean; pediuHoje: string[];
}) {
  const { rodar, ocupado } = acao;
  const [ajuda, setAjuda] = useState<Ajuda | null>(null), [falhou, setFalhou] = useState(false), [vez, setVez] = useState(0);
  const [janela, setJanela] = useState<{ tipo: "pedido" | "retorno" | "corrigir"; f: string[]; grupo?: string } | null>(null);
  // A reserva muda quais máquinas estão livres: procura de novo.
  const chave = linhas.map((l) => `${l.grupo}:${l.itens.map((i) => i.hunterOs ?? "").join()}`).join("|");
  // A máquina já escolhida para outra OS desta mesma peça sai da oferta na hora.
  const livresNoHunter = (l: Linha) => (ajuda?.hunter[l.grupo] ?? []).filter((d) => !l.itens.some((i) => i.hunterOs === d.id));
  const presasNoHunter = (l: Linha, n?: string | null) => (ajuda?.reservadas[l.grupo] ?? []).filter((x) => x.para !== n);
  useEffect(() => {
    let vivo = true;
    ler<Ajuda>(lote.id).then((a) => { if (vivo) { setAjuda(a); setFalhou(false); } }).catch(() => vivo && setFalhou(true));
    return () => { vivo = false; };
  }, [lote.id, chave, vez]);
  // Marcou a Makita, ou chegou planilha nova: a coluna dela se preenche sozinha (gestor, 28/12/2026).
  const naMakita = linhas.filter((l) => l.qtd > 0 && l.cotacoes.some((c) => c.fornecedor === "Makita" && c.marcado && !c.respondido)).map((l) => l.grupo).join("|"), makitaNova = Boolean(ajuda?.makitaNova);
  useEffect(() => { if (naMakita || makitaNova) rodar(() => preencherMakita(lote.id)); }, [naMakita, makitaNova, lote.id, rodar]);

  const daCompra = linhas.filter((l) => !soHunter(l));
  // Na ordem em que aparecem na lista: A, B, C...
  const usados = [...new Set(daCompra.flatMap((l) => [...l.ordem, ...l.cotacoes.map((c) => c.fornecedor)].filter((f) => l.cotacoes.some((c) => c.fornecedor === f && c.marcado))))];
  const quadros = usados.map((f) => {
    const l = daCompra.filter((x) => x.cotacoes.some((c) => c.fornecedor === f && c.marcado)), cot = l.map((x) => x.cotacoes.find((c) => c.fornecedor === f)!);
    return { f, l, cot, info: fornecedores.find((x) => x.nome === f), sit: cot.every((c) => c.respondido) ? "ret" : cot.every((c) => c.enviado || c.respondido) ? "env" : "" };
  });
  const prontas = linhas.filter((l) => l.pronta), soDaPeca = (q: QuadroF, g: string): QuadroF => { const k = q.l.findIndex((l) => l.grupo === g); return { ...q, l: [q.l[k]], cot: [q.cot[k]], sit: "" }; }, atendidas = atende.filter((a) => a.tudo).length, passou = passaDoLimite(valorOs, valorEstoque), podeLiberar = prontas.some((l) => !l.estoque);

  // Coluna do Hunter: peça usada, sem custo. Reservar guarda para uma OS só; conferir diz se ela serve.
  const colunaHunter = (l: LinhaVista, i: ItemCompra) => {
    if (l.estoque) return null;
    const doadora = livresNoHunter(l)[0], presas = presasNoHunter(l, i.n);
    if (i.hunterOs) return (
      <>
        <label className="mz-ck" data-teste={`sem-hunter-${l.codigo}-${i.n}`}><input type="checkbox" checked disabled={ocupado} onChange={() => rodar(() => usarHunter(lote.id, i.id, null))} /><span>tirar da OS {i.hunterN}</span></label>
        {i.hunterConferida ? <span className="of-tg o">conferida, vai para a sacola</span> : <><span className="of-tg a">reservada, falta conferir</span>
          <span className="mz-2"><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => conferirHunter(lote.id, i.id, true))} data-teste={`serve-${l.codigo}-${i.n}`}>Serve</button><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => conferirHunter(lote.id, i.id, false))} data-teste={`nao-serve-${l.codigo}-${i.n}`}>Não serve</button></span></>}
      </>
    );
    if (doadora) return <label className="mz-ck" data-teste={`hunter-${l.codigo}-${i.n}`}><input type="checkbox" checked={false} disabled={ocupado} onChange={() => rodar(() => usarHunter(lote.id, i.id, doadora.id))} /><span>tirar da OS {doadora.n}</span></label>;
    if (falhou || ajuda?.semBusca.includes(l.grupo)) return <button type="button" className="of-ln" onClick={() => { setAjuda(null); setFalhou(false); setVez((x) => x + 1); }} data-teste="hunter-de-novo">não consegui, procurar de novo</button>;
    if (!ajuda) return <span className="mz-no">procurando…</span>;
    return presas.length ? <span className="mz-no" data-teste={`presa-${l.codigo}-${i.n}`}>{presas.map((x) => <span key={x.n}>OS {x.n}<span className="mz-am">já reservada para a OS {x.para}</span></span>)}</span> : <span className="mz-no">nenhuma</span>;
  };
  // O que aparece junto da peça: compatível, internet e o saldo da Makita.
  const extras = (l: LinhaVista, i: ItemCompra) => {
    if (i.hunterOs) return null;
    const manaus = ajuda?.manaus[l.grupo], espera = l.cotacoes.some((c) => c.escolhido && c.fornecedor === "Internet") || l.cotacoes.filter((c) => c.marcado && c.respondido && !c.naoTem).every((c) => c.fornecedor === "Internet");
    const net = !l.estoque && espera && l.cotacoes.some((c) => c.fornecedor === "Internet" && c.respondido && !c.naoTem) && l.itens.some((x) => !x.hunterOs && !x.clienteAceitou);
    return (
      <>
        {manaus != null && <small>Makita em Manaus: {manaus > 0 ? `${br(manaus)} un.` : "sem estoque"}{ajuda?.planilha && `, planilha de ${ajuda.planilha.data}`}</small>}
        {ajuda?.foraDaTabela.includes(l.grupo) && <small className="of-am" data-teste={`fora-${l.codigo}`}>Este código não está nas planilhas da Makita: confira.</small>}
        {(ajuda?.compativeis[l.grupo] ?? []).map((c) => <button key={c.id} type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => usarCompativel(lote.id, l.grupo, c.id))}>Usar a compatível {c.codigo}</button>)}
        {l.ninguemTem && !l.estoque && <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => passarAgora(lote.id, l.grupo))} data-teste={`internet-${l.codigo}`}>Buscar na internet</button>}
        {net && <><small className="of-am">Falta o cliente aceitar o novo prazo.</small><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => pedirAceite(lote.id, l.grupo))}>Avisar o consultor</button><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => clienteAceitou(lote.id, l.grupo))}>O cliente aceitou</button></>}
        {l.estoque && l.itens.length === 1 && <span className="of-acoes"><Quantidade q={i.qtd} ocupado={ocupado} mudar={(q) => rodar(() => mudarQtd(lote.id, i.id, q))} /><button type="button" className="of-ln" disabled={ocupado} onClick={() => rodar(() => mudarQtd(lote.id, i.id, 0))}>Tirar da lista</button></span>}
      </>
    );
  };
  const aPedir = quadros.filter((q) => q.f !== "Internet").map((q) => ({ ...q, l: q.l.filter((_, k) => !q.cot[k].enviado && !q.cot[k].respondido) })).filter((q) => q.l.length);
  const compraDe = [...new Set(linhas.flatMap((l) => l.partes.map((p) => p.fornecedor)))].filter((f) => f !== "Hunter" && f !== "Internet"), buscas = compraDe.reduce((x, f) => x + freteDe({ frete, fretes: lote.fretes }, f), 0);

  return (
    <>
      {lote.motivo && <p className="of-av v" data-teste="motivo-devolucao"><b>O Marcus devolveu esta compra.</b> Para rever: {lote.motivo}</p>}
      <details className="tb-mais" open={!linhas.length} data-teste="mudar-lista"><summary>Mudar as OS desta compra</summary>
      <section className="of-cx"><div className="of-entre"><h2>Lista do lote {lote.id}{lote.urgente && <span className="of-tg r">urgente</span>}</h2></div>
        <p className="of-s">Só entra o que estiver marcado. OS que já está em outro lote não aparece aqui.</p>
        <div className="of-acoes">
          <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => osDosProximosDias(lote.id))}>Marcar as dos próximos 3 dias</button>
          {os.map((o) => <label key={o.id} className="of-ch"><input type="checkbox" checked={o.marcada} disabled={ocupado} onChange={(e) => { const sim = e.target.checked; rodar(() => osNoLote(lote.id, o.id, sim)); }} />OS {o.n} <small>{o.saida}</small></label>)}
          {!os.length && <span className="of-s">Nenhuma OS com peça a comprar agora.</span>}
        </div>
      </section>
      </details>


      {linhas.length > 0 && (
        <section className="of-cx" data-teste="lista-completa">
          <h2>Peças de cada OS, compra {lote.id}{lote.urgente && <span className="of-tg r">urgente</span>}</h2>
          <Matriz linhas={linhas} os={atende} fornecedores={fornecedores} fretes={lote.fretes} frete={frete} ocupado={ocupado} hunter={colunaHunter} extras={extras}
            topo={linhas.some((l) => l.cotacoes.some((c) => c.escolhido)) && <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => escolhaDoSistema(lote.id))} data-teste="escolha-do-sistema">Voltar à escolha do sistema</button>}
            acoes={{
              perguntar: (l, f, sim) => rodar(() => marcarFornecedor(lote.id, l.grupo, f, sim)), tudo: (f, sim) => rodar(() => marcarTudo(lote.id, f, sim)), escolher: (l, f) => rodar(() => escolher(lote.id, l.grupo, f)), retorno: (f) => setJanela({ tipo: "retorno", f: [f] }),
              corrigir: (l) => setJanela({ tipo: "corrigir", f: [], grupo: l.grupo }), frete: (f, v) => rodar(() => mudarFrete(lote.id, f, v)),
              enviar: (l) => setJanela({ tipo: "pedido", f: l.cotacoes.filter((c) => c.marcado && !c.enviado && !c.respondido && c.fornecedor !== "Internet").map((c) => c.fornecedor), grupo: l.grupo }),
            }} />
        </section>
      )}
      {aPedir.length > 0 && (
        <section className="of-cx" data-teste="lista-por-fornecedor">
          <div className="of-entre"><div><h2>Pedido de preço por fornecedor</h2><p className="of-s">Muda junto com as marcas de cima. A mesma peça de várias OS vai somada.</p></div>
            <button type="button" className="of-b p" onClick={() => setJanela({ tipo: "pedido", f: aPedir.map((q) => q.f) })} data-teste="enviar-para-todos">Enviar para todos</button></div>
          <div className="mz-gr">{aPedir.map((q) => (
            <div key={q.f} data-teste={`pedir-preco-${q.f}`}><h3>{q.f}{q.info?.contato && ` (${q.info.contato})`}</h3>
              <ul>{q.l.map((l) => <li key={l.grupo}><span>{l.codigo}<small>{l.nome}, {osDaLinha(l)}</small></span><b>{br(l.qtd)} un.</b></li>)}</ul>
              <button type="button" className="of-b" onClick={() => setJanela({ tipo: "pedido", f: [q.f] })}>{q.f === "Makita" ? "Copiar para o portal da Makita" : "Ver o texto e enviar"}</button></div>
          ))}</div>
        </section>
      )}

      {linhas.some((l) => !l.estoque) && <Estoque acao={acao} lote={lote.id} valorOs={valorOs} valorEstoque={valorEstoque} limite={limite} jaTem={linhas.filter((l) => l.estoque).map((l) => l.codigo)} />}

      {linhas.length > 0 && (
        <section className="of-cx mz-barra" data-teste="resumo-compra">
          {passou && <p className="of-av v">As peças para o estoque passam de 10%. Tire uma ou diminua a quantidade.</p>}
          <div className="of-entre" id="liberar"><p><b className="of-total">{reais(valorOs + valorEstoque + buscas)}, {atendidas} de {atende.length} OS {atende.length === 1 ? "completa" : "completas"}</b><br /><span className="of-s">{compraDe.length > 0 && `${reais(valorOs + valorEstoque)} em peças e ${reais(buscas)} em ${compraDe.length} ${compraDe.length === 1 ? "busca" : "buscas"}. `}{podeLiberar ? "O que ainda não tem preço passa sozinho para o próximo lote." : "Para liberar, falta salvar o preço de pelo menos uma peça de OS."}</span></p>
            <button type="button" className="of-b ok" disabled={ocupado || passou || !podeLiberar} onClick={() => rodar(() => liberarLote(lote.id))} data-teste="liberar-lote">Liberar e enviar para o Marcus</button></div>
        </section>
      )}

      {janela?.tipo === "pedido" && <JanelaPedido key={janela.f.join()} gestor={gestor} pediuHoje={pediuHoje} acao={acao} lote={lote.id} quadros={quadros.filter((q) => janela.f.includes(q.f)).map((q) => (janela.grupo ? soDaPeca(q, janela.grupo) : q))} fechar={() => setJanela(null)} />}
      {janela?.tipo === "retorno" && quadros.filter((q) => q.f === janela.f[0]).map((q) => <JanelaRetorno key={q.f} acao={acao} lote={lote.id} f={q.f} linhas={q.l} fechar={() => setJanela(null)} />)}
      {janela?.tipo === "corrigir" && linhas.filter((l) => l.grupo === janela.grupo).map((l) => <JanelaCorrigir key={l.grupo} acao={acao} lote={lote.id} l={l} fechar={() => setJanela(null)} />)}
    </>
  );
}

function Quantidade({ q, mudar, ocupado }: { q: number; mudar: (q: number) => void; ocupado: boolean }) {
  return <span className="of-qt"><button type="button" className="of-b" aria-label="Menos" disabled={ocupado || q <= 1} onClick={() => mudar(q - 1)}>−</button><b>{q}</b><button type="button" className="of-b" aria-label="Mais" disabled={ocupado} onClick={() => mudar(q + 1)}>+</button></span>;
}

function Estoque({ acao, lote, valorOs, valorEstoque, limite, jaTem }: { acao: Acao; lote: number; valorOs: number; valorEstoque: number; limite: number; jaTem: string[] }) {
  const { rodar, ocupado } = acao;
  const [sug, setSug] = useState<{ lista: (Giro & { qtd: number })[]; erro?: string } | null>(null);
  const [f, setF] = useState({ codigo: "", nome: "", marca: "Makita", qtd: "1" });
  useEffect(() => { let vivo = true; ler<NonNullable<typeof sug>>().then((s) => vivo && setSug(s)).catch(() => vivo && setSug({ lista: [], erro: "Não consegui ler agora." })); return () => { vivo = false; }; }, []);
  const teto = valorOs * limite;
  return (
    <section className="of-cx"><h2>Sugestões para o estoque</h2><p className="of-s">Peças baratas e que saem bastante. A que você escolher entra na lista acima.</p>
      <div className={`of-lim${valorEstoque > teto + 0.005 ? " x" : ""}`}><i style={{ width: `${teto ? Math.min(100, (valorEstoque / teto) * 100) : 0}%` }} /></div>
      <p><b>{reais(valorEstoque)} de {reais(teto)}</b> <span className="of-s">(limite de 10% do valor das peças das OS com preço)</span></p>
      {!sug && <p className="of-s">Conferindo o saldo no Bling…</p>}
      {sug?.erro && <p className="of-am">{sug.erro}</p>}
      {sug && !sug.erro && !sug.lista.length && <p className="of-s">Nenhuma peça barata acabando agora.</p>}
      {sug?.lista.filter((s) => !jaTem.includes(s.codigo)).map((s) => (
        <div key={s.codigo} className="of-sg"><span><b>{s.codigo}</b> {s.nome}{s.marca && `, ${s.marca}`}<small>saíram {s.saiu} em 30 dias, {s.saldo} fora das sacolas</small></span>
          <Quantidade q={s.qtd} ocupado={ocupado} mudar={(q) => setSug((x) => x && { ...x, lista: x.lista.map((y) => (y.codigo === s.codigo ? { ...y, qtd: q } : y)) })} />
          <span>{s.custo != null && reais(s.custo * s.qtd)}</span>
          <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => porEstoque(lote, { ...s, preco: null, origem: "ia" }))}>Pôr na lista</button></div>
      ))}
      <form className="of-form of-nsg" onSubmit={(e) => { e.preventDefault(); rodar(() => porEstoque(lote, { ...f, qtd: Number(f.qtd), preco: null, origem: "pcp" }), () => setF({ ...f, codigo: "", nome: "", qtd: "1" })); }}>
        <input aria-label="Código" placeholder="Digite o código" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} /><input aria-label="Nome da peça" placeholder="Nome da peça" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
        <select aria-label="Marca" value={f.marca} onChange={(e) => setF({ ...f, marca: e.target.value })}>{["Makita", "Bosch", "Skil", "DeWalt", "Outra"].map((m) => <option key={m}>{m}</option>)}</select>
        <input className="q" aria-label="Quantidade" inputMode="numeric" value={f.qtd} onChange={(e) => setF({ ...f, qtd: e.target.value })} /><button className="of-b" disabled={ocupado || !f.codigo.trim()}>Pôr na lista</button>
      </form>
    </section>
  );
}

type QuadroF = { f: string; l: LinhaVista[]; cot: Linha["cotacoes"]; sit: string; info?: Fornecedor };

/** O texto sai pronto. Vai pelo Kommo com um toque ou a pessoa copia e manda. */
function JanelaPedido({ acao, lote, quadros, gestor, pediuHoje, fechar }: { acao: Acao; lote: number; quadros: QuadroF[]; gestor: boolean; pediuHoje: string[]; fechar: () => void }) {
  return (
    <Janela titulo={quadros.length === 1 ? `Pedido para ${quadros[0].f}` : "Pedidos de preço"} fechar={fechar}>
      <p className="of-s">{!PEDIDO_EM_TESTE ? "Confira o texto antes de mandar. Se preferir, copie, mande por fora e toque em “Já mandei”."
        : `Copie o texto, mande ao fornecedor e toque em “Já mandei”.${gestor ? " O envio pelo Kommo está em teste: vai só para o seu celular e o fornecedor não recebe." : ""}`}</p>
      {quadros.map((q) => <Pedido key={q.f} acao={acao} lote={lote} q={q} gestor={gestor} primeiro={!pediuHoje.includes(q.f)} />)}
    </Janela>
  );
}
function Pedido({ acao, lote, q, gestor, primeiro }: { acao: Acao; lote: number; q: QuadroF; gestor: boolean; primeiro: boolean }) {
  const [qtd, setQtd] = useState<Record<string, string>>(Object.fromEntries(q.l.map((l, i) => [l.grupo, String(q.cot[i].qtdPedida ?? l.qtd)])));
  // Peça que entrou depois do pedido: pede só ela, não repete as que já foram.
  const linhas = q.sit ? q.l : q.l.filter((_, i) => !q.cot[i].enviado && !q.cot[i].respondido);
  const quanto = (l: LinhaVista) => numero(qtd[l.grupo] ?? "") ?? l.qtd, quantidades = () => Object.fromEntries(linhas.map((l) => [l.grupo, quanto(l)]));
  const texto = textoPedido(q.f, linhas.map((l) => ({ codigo: l.codigo, qtd: quanto(l) })), { contato: q.info?.contato, primeiro });
  const pelo = Boolean(CONTATO_FORNECEDOR[q.f]) && (PEDIDO_EM_TESTE ? gestor : !q.sit);
  // Já pediram por fora? Avisa antes, para o fornecedor não receber duas vezes (gestor, 28/12/2026).
  const [ja, setJa] = useState<string | null>(null), pedidos = linhas.map((l) => l.grupo).join();
  useEffect(() => { let vivo = true; if (pelo && pedidos) conferirPedido(lote, q.f, pedidos.split(",")).then((x) => vivo && setJa(x)).catch(() => {}); return () => { vivo = false; }; }, [lote, q.f, pelo, pedidos]);
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); acao.avisar("Texto copiado."); } catch { acao.avisar("Não consegui copiar. Selecione o texto e use Ctrl+C.", true); } };
  return (
    <div className="of-sep"><div className="of-entre"><h3>{q.f}{q.info?.contato && ` (${q.info.contato})`}</h3>{q.sit && <span className="of-tg o">já enviado</span>}</div>
      {linhas.map((l) => <div key={l.grupo} className="of-pq"><span><b>{l.codigo}</b> {l.nome}</span><input aria-label={`Quantidade de ${l.codigo} para ${q.f}`} inputMode="decimal" value={qtd[l.grupo] ?? String(l.qtd)} onChange={(e) => setQtd({ ...qtd, [l.grupo]: e.target.value })} />
        <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => marcarFornecedor(lote, l.grupo, q.f, false))}>Tirar</button></div>)}
      <pre className="of-pre">{texto}</pre>
      {ja && <p className="of-am" data-teste={`ja-pedido-${q.f}`}>{ja} Se é o mesmo pedido, toque em “Já mandei”.</p>}
      <div className="of-acoes">
        {pelo && <button type="button" className={`of-b${PEDIDO_EM_TESTE || ja ? "" : " p"}`} disabled={acao.ocupado} onClick={() => acao.rodar(() => enviarPedidoKommo(lote, q.f, quantidades(), texto, Boolean(ja)))} data-teste={`kommo-${q.f}`}>{PEDIDO_EM_TESTE ? "Testar o Kommo no meu celular" : ja ? "Mandar de novo pelo Kommo" : "Mandar pelo Kommo"}</button>}
        <button type="button" className={`of-b${pelo && !PEDIDO_EM_TESTE ? "" : " p"}`} onClick={copiar}>Copiar o texto</button><button type="button" className="of-b ok" disabled={acao.ocupado} onClick={() => acao.rodar(() => marcarEnviado(lote, q.f, quantidades()))} data-teste={`ja-mandei-${q.f}`}>Já mandei</button></div>
    </div>
  );
}

type Campo = { naoTem: boolean; preco: string; qtd: string; prazo: string };
const txt = (n: number | null | undefined) => (n == null ? "" : br(n));
const campoDe = (f: string, c: Linha["cotacoes"][number] | undefined, l: LinhaVista): Campo => ({ naoTem: Boolean(c?.naoTem), preco: c?.preco == null ? "" : c.preco.toFixed(2).replace(".", ","), qtd: txt(c?.qtdTem ?? c?.qtdPedida ?? l.qtd), prazo: c?.prazo ?? prazoPadrao(f) });
const respostaDe = (grupo: string, c: Campo) => ({ grupo, naoTem: c.naoTem, preco: numero(c.preco), qtd: numero(c.qtd), prazo: c.prazo || null });
function Campos({ codigo, c, muda }: { codigo: string; c: Campo; muda: (m: Partial<Campo>) => void }) {
  return (
    <>
      <label>Preço cada<input inputMode="decimal" value={c.preco} disabled={c.naoTem} onChange={(e) => muda({ preco: e.target.value })} data-teste={`preco-${codigo}`} /></label>
      <label>Tem<input inputMode="decimal" value={c.qtd} disabled={c.naoTem} onChange={(e) => muda({ qtd: e.target.value })} /></label>
      <label>Chega em<select value={c.prazo} disabled={c.naoTem} onChange={(e) => muda({ prazo: e.target.value })} data-teste={`prazo-${codigo}`}><option value="">Escolha</option>{[...new Set([...PRAZOS, ...(c.prazo ? [c.prazo] : [])])].map((p) => <option key={p}>{p}</option>)}</select></label>
      <label className="nt"><input type="checkbox" checked={c.naoTem} onChange={(e) => muda({ naoTem: e.target.checked })} data-teste={`nao-${codigo}`} />Não tem</label>
    </>
  );
}
/** Corrige a resposta de uma peça só, fornecedor por fornecedor. */
function JanelaCorrigir({ acao, lote, l, fechar }: { acao: Acao; lote: number; l: LinhaVista; fechar: () => void }) {
  const quem = l.cotacoes.filter((c) => c.marcado), inicio = Object.fromEntries(quem.map((c) => [c.fornecedor, campoDe(c.fornecedor, c, l)]));
  const [v, setV] = useState<Record<string, Campo>>(inicio);
  const mudou = quem.map((c) => c.fornecedor).filter((f) => JSON.stringify(v[f]) !== JSON.stringify(inicio[f]) && (v[f].naoTem || v[f].preco.trim()));
  const salvar = async () => { let r: Awaited<ReturnType<typeof salvarRetorno>> = {}; for (const f of mudou) { r = await salvarRetorno(lote, f, [respostaDe(l.grupo, v[f])]); if (r.erro) return { erro: `${f}: ${r.erro}` }; } return r; };
  return (
    <Janela titulo={`Corrigir: ${l.nome}`} fechar={fechar} larga>
      <p className="of-s">{l.codigo}, pedir {br(l.qtd)}. Deixe sem preço quem ainda não respondeu.</p>
      {quem.map((c) => <div key={c.fornecedor} className="of-it"><span><b>{c.fornecedor}</b></span><Campos codigo={`${l.codigo}-${c.fornecedor}`} c={v[c.fornecedor]} muda={(m) => setV((x) => ({ ...x, [c.fornecedor]: { ...x[c.fornecedor], ...m } }))} /></div>)}
      <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado || !mudou.length} onClick={() => acao.rodar(salvar, fechar)} data-teste="salvar-correcao">Salvar a correção</button></div>
    </Janela>
  );
}
function JanelaRetorno({ acao, lote, f, linhas, fechar }: { acao: Acao; lote: number; f: string; linhas: LinhaVista[]; fechar: () => void }) {
  const [v, setV] = useState<Record<string, Campo>>(() => Object.fromEntries(linhas.map((l) => [l.grupo, campoDe(f, l.cotacoes.find((x) => x.fornecedor === f), l)])));
  const [colado, setColado] = useState("");
  const muda = (g: string, m: Partial<Campo>) => setV((x) => ({ ...x, [g]: { ...x[g], ...m } }));
  const [lendo, setLendo] = useState(false), [nota, setNota] = useState(CONTATO_FORNECEDOR[f] ? "Procurando a resposta no Kommo…" : ""), [duvidas, setDuvidas] = useState<Record<string, string>>({});
  const [anexos, setAnexos] = useState<Arquivo[]>([]), [aberta, setAberta] = useState<string | null>(null), [origens, setOrigens] = useState<Record<string, string>>({}), [conferi, setConferi] = useState(false), [naoChegou, setNaoChegou] = useState<string[]>([]);
  // Traz sozinho o que o fornecedor escreveu, sem passar por cima do que já foi colado.
  useEffect(() => {
    if (!CONTATO_FORNECEDOR[f]) return;
    let vivo = true;
    buscarNoKommo(lote, f).then((r) => { if (!vivo) return; setNota(r.nota ?? ""); setNaoChegou(r.naoChegou ?? []); if (r.texto) setColado((x) => x || r.texto!); setAnexos((x) => juntarArquivos(x, (r.anexos ?? []).map((a) => ({ id: a.id, tipo: a.tipo, ver: a.link, quando: a.quando })))); }).catch(() => vivo && setNota(""));
    return () => { vivo = false; };
  }, [lote, f]);
  // Ctrl+V vale em qualquer lugar da janela: ela abre sem o cursor no campo (gestor, 28/12/2026).
  const { avisar } = acao;
  const anexar = useCallback(async (fs: File[]) => {
    const novos = await preparar(fs);
    setAnexos((x) => juntarArquivos(x, novos));
    if (novos.length < fs.length) avisar("Só leio foto e áudio. O resto ficou de fora.", true);
  }, [avisar]);
  useEffect(() => {
    const colar = (e: ClipboardEvent) => {
      const t = e.clipboardData?.getData("text/plain") ?? "", campo = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (!t.trim()) { const fs = [...(e.clipboardData?.files ?? [])]; e.preventDefault(); if (fs.length) void anexar(fs); else avisar("Não há texto nem foto copiada. Copie a resposta de novo.", true); return; }
      if (campo) return;
      e.preventDefault(); setColado((x) => (x.trim() ? `${x.trimEnd()}\n${t}` : t));
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
  }, [avisar, anexar]);
  // Primeiro a leitura fixa, sem custo. A IA só entra no que ela não deu conta.
  const ler = async () => {
    const codigos = linhas.map((l) => l.codigo), fixa = lerRetorno(colado, codigos);
    let r: Map<string, Lida> = juntar(fixa, new Map()), falhou = "";
    if (!leuTudo(fixa, codigos)) {
      setLendo(true);
      const envio = new FormData();
      envio.set("lote", String(lote)); envio.set("fornecedor", f); envio.set("texto", colado);
      envio.set("itens", JSON.stringify(anexos.map((x) => ({ rotulo: x.rotulo, id: x.id, ouvido: x.ouvido, arquivo: x.arquivo && !x.ouvido ? x.rotulo : undefined }))));
      for (const x of anexos) if (x.arquivo && !x.ouvido) envio.set(x.rotulo, x.arquivo, x.rotulo);
      try {
        if (anexos.reduce((n, x) => n + (x.ouvido ? 0 : x.arquivo?.size ?? 0), 0) > TETO_ENVIO) falhou = "Os arquivos colados são grandes demais. Tire alguns e leia em duas vezes.";
        else {
          const ia = await lerComIa(envio);
          if (ia.ouvidos) setAnexos((x) => x.map((y) => (ia.ouvidos![y.rotulo] ? { ...y, ouvido: ia.ouvidos![y.rotulo] } : y)));
          if (ia.lidas) { r = juntar(fixa, new Map(ia.lidas)); falhou = ia.aviso ?? ""; } else falhou = ia.erro ?? "";
        }
      } catch { falhou = "A IA não respondeu agora."; }
      setLendo(false);
    }
    for (const l of linhas) { const x = r.get(l.codigo); if (x) muda(l.grupo, { naoTem: x.naoTem, preco: x.preco == null ? "" : x.preco.toFixed(2).replace(".", ","), qtd: txt(x.qtd ?? l.qtd), prazo: prazoDaResposta(x.prazo, `${colado} ${x.duvida ?? ""}`, f) }); }
    const d = Object.fromEntries(linhas.flatMap((l) => { const x = r.get(l.codigo)?.duvida; return x ? [[l.grupo, x]] : []; })), n = linhas.filter((l) => r.has(l.codigo)).length;
    setDuvidas(d); setConferi(false);
    setOrigens(Object.fromEntries(linhas.flatMap((l) => { const o = r.get(l.codigo)?.origem; return o ? [[l.grupo, o]] : []; })));
    acao.avisar(`${falhou && `${falhou} `}${n ? `Li ${n} de ${linhas.length} peças${Object.keys(d).length ? `, ${Object.keys(d).length} com dúvida` : ""}. Confira antes de salvar.` : "Não achei as peças na resposta. Preencha à mão."}`, !n);
  };
  const certo = (g: string) => setDuvidas((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== g)));
  // Só vai o que foi respondido: preço ou "não tem". O resto continua esperando.
  const deArquivo = linhas.some((l) => origens[l.grupo]);
  const resp = linhas.filter((l) => v[l.grupo]?.naoTem || v[l.grupo]?.preco.trim());
  return (
    <Janela titulo={`Retorno: ${f}`} fechar={fechar} larga>
      <label htmlFor="of-colar">Cole aqui a resposta do fornecedor, texto ou foto, ou preencha abaixo</label>
      {naoChegou.length > 0 && <div className="of-am" role="alert" data-teste="nao-chegou"><b>O pedido não chegou à {f}.</b> O Kommo deu erro na entrega: {naoChegou.join(", ")}.
        <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => liberarNaoChegou(lote, f), fechar)} data-teste="liberar-nao-chegou">Liberar para mandar de novo</button></div></div>}
      {nota && <p className="of-s" data-teste="nota-kommo">{nota}</p>}
      <textarea id="of-colar" value={colado} onChange={(e) => setColado(e.target.value)} data-teste="colar" />
      <Anexos l={anexos} aberta={aberta} abrir={setAberta} tirar={(x) => setAnexos((y) => y.filter((z) => z.rotulo !== x))} escolher={anexar} travado={lendo} />
      <div className="of-acoes"><button type="button" className="of-b" disabled={(!colado.trim() && !anexos.length) || lendo} onClick={ler} data-teste="ler-resposta">{lendo ? "A IA está lendo…" : "Ler a resposta"}</button></div>
      {linhas.map((l) => { const c = v[l.grupo]; return !c ? null : (
        <div key={l.grupo} className="of-it"><span><b>{l.codigo}</b><small>{l.nome}, pedido {l.qtd}{l.estoque && ", Estoque"}</small></span>
          <Campos codigo={l.codigo} c={c} muda={(m) => { muda(l.grupo, m); certo(l.grupo); }} />
          {duvidas[l.grupo] && <p className="of-am of-duvida" data-teste={`duvida-${l.codigo}`}>Confira: {duvidas[l.grupo]}. <button type="button" className="of-b" onClick={() => certo(l.grupo)}>Está certo</button></p>}
          {origens[l.grupo] && <p className="of-s of-duvida">Lido {origens[l.grupo].startsWith("Foto") ? "na" : "no"} {origens[l.grupo]}.{origens[l.grupo].startsWith("Foto") && <> <button type="button" className="of-ln" onClick={() => setAberta(origens[l.grupo])}>Ver a foto</button></>}</p>}</div>
      ); })}
      {deArquivo && <label className="cp-conferi"><input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} data-teste="conferi" />Conferi os preços com as fotos e os áudios</label>}
      <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado || lendo || !resp.length || Object.keys(duvidas).length > 0 || (deArquivo && !conferi)} data-teste="salvar-retorno"
        onClick={() => acao.rodar(() => salvarRetorno(lote, f, resp.map((l) => respostaDe(l.grupo, v[l.grupo]))), fechar)}>Salvar o retorno</button></div>
    </Janela>
  );
}

function Comprado({ acao, gestor, lote, fornecedores, atende, divergencias }: { acao: Acao; gestor: boolean; lote: LoteVista; fornecedores: Fornecedor[]; atende: OsVista[]; divergencias: Divergencia[] }) {
  const vez = (os: number | null) => { const k = atende.findIndex((o) => o.id === os); return os == null ? 1e6 : k < 0 ? 1e5 : k; };
  const pedir = lote.itens.filter((i) => i.situacao === "comprada" && !i.pedidoEm && !i.hunterOs), [janela, setJanela] = useState<number[] | null>(null), naJanela = pedir.filter((i) => janela?.includes(i.id));
  const quem = [...new Set(lote.itens.filter((i) => i.situacao === "comprada").map((i) => i.fornecedor ?? ""))], chegaram = lote.itens.filter((i) => i.situacao === "chegou");
  return (
    <>
      {pedir.length > 0 && (
        <section className="of-cx"><div className="of-entre"><div><h2>Pedidos a fazer</h2><p className="of-s">Já aprovado. Envie todos os pedidos de uma vez ou peça por peça.</p></div>
          <button type="button" className="of-b p" onClick={() => setJanela(pedir.map((i) => i.id))} data-teste="pedir-todos">Enviar para todos</button></div>
          <TabelaDoPedido itens={pedir} os={atende} pedir={setJanela} /></section>
      )}
      {naJanela.length > 0 && <JanelaCompra key={naJanela.map((i) => i.id).join()} acao={acao} gestor={gestor} lote={lote.id} itens={naJanela} fornecedores={fornecedores} fechar={() => setJanela(null)} />}
      {quem.map((f) => { const itens = lote.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === f).sort((a, b) => vez(a.os) - vez(b.os)); return <Chegada key={`${f}-${itens.map((i) => `${i.id}:${i.qtd}`).join()}`} acao={acao} lote={lote.id} f={f} itens={itens} />; })}
      {divergencias.length > 0 && <Diferente acao={acao} l={divergencias} />}
      {chegaram.length > 0 && <section className="of-cx" data-teste="ja-chegou"><h2>Já chegou</h2><ul className="of-lista">{chegaram.map((i) => <li key={i.id}><span><b>{i.usado || i.codigo}</b> {i.nome}, {br(i.qtd)} un.</span><span>{i.n ? `OS ${i.n}` : "Estoque"}, {i.fornecedor}</span></li>)}</ul></section>}
    </>
  );
}
/** O que veio diferente do aprovado. Peça errada ou com defeito fica aqui até voltar ao fornecedor. */
function Diferente({ acao, l }: { acao: Acao; l: Divergencia[] }) {
  return (
    <section className="of-cx" data-teste="diferente"><h2>Veio diferente do aprovado</h2>
      <ul className="of-lista">{l.map((d) => <li key={d.id}><span><b>{d.codigo}</b> {d.nome}, {br(d.qtd)} un.<small>{d.fornecedor}, {d.n ? `OS ${d.n}` : "Estoque"}</small></span>
        {d.tipo === "preco" ? <span className={(d.cobrado ?? 0) > (d.combinado ?? 0) ? "of-r" : "of-o"}>cobrou {reais(d.cobrado ?? 0)}{d.combinado != null && `, aprovado ${reais(d.combinado)}`}</span>
          : <span className="of-acoes"><span className="of-am">{d.tipo === "errada" ? "peça errada" : "com defeito"}</span>{d.devolvida ? <span className="of-o">devolvida</span> : <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => devolvida(d.id))} data-teste={`devolvida-${d.codigo}`}>Já devolvi</button>}</span>}</li>)}</ul></section>
  );
}
/** O texto do pedido já aprovado, um por fornecedor. O PCP copia, manda e marca. */
function JanelaCompra({ acao, gestor, lote, itens, fornecedores, fechar }: { acao: Acao; gestor: boolean; lote: number; itens: ItemCompra[]; fornecedores: Fornecedor[]; fechar: () => void }) {
  const copiar = async (texto: string) => { try { await navigator.clipboard.writeText(texto); acao.avisar("Texto copiado."); } catch { acao.avisar("Não consegui copiar. Selecione o texto e use Ctrl+C.", true); } };
  return (
    <Janela titulo="Pedido ao fornecedor" fechar={fechar}><p className="of-s">{PEDIDO_EM_TESTE ? "Copie, mande ao fornecedor e marque “Pedido feito”." : "Confira o texto antes de mandar. Se preferir, copie, mande por fora e marque “Pedido feito”."}{gestor && PEDIDO_EM_TESTE && " O envio pelo Kommo está em teste: vai só para o seu celular e o fornecedor não recebe."}</p>
      {[...new Set(itens.map((i) => i.fornecedor ?? ""))].map((f) => {
        const l = itens.filter((i) => i.fornecedor === f), texto = textoCompra(f, l.map((i) => ({ codigo: i.usado || i.codigo, qtd: i.qtd, preco: i.preco })), fornecedores.find((x) => x.nome === f)?.contato);
        return <div key={f} className="of-sep" data-teste={`pedir-${f}`}><h3>{f}</h3><pre className="of-pre">{texto}</pre>
          <div className="of-acoes">{CONTATO_FORNECEDOR[f] && (gestor || !PEDIDO_EM_TESTE) && <button type="button" className={`of-b${PEDIDO_EM_TESTE ? "" : " p"}`} disabled={acao.ocupado} onClick={() => acao.rodar(() => enviarCompraKommo(lote, f, l.map((i) => i.id), texto))} data-teste={`compra-kommo-${f}`}>{PEDIDO_EM_TESTE ? "Testar o Kommo no meu celular" : "Mandar pelo Kommo"}</button>}
            <button type="button" className="of-b" onClick={() => copiar(texto)}>Copiar o texto</button><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => pedidoFeito(lote, f, true, l.map((i) => i.id)))} data-teste={`pedido-feito-${f}`}>Pedido feito</button></div>
          <PrecoMudou acao={acao} lote={lote} f={f} itens={l} fechar={fechar} /></div>;
      })}
    </Janela>
  );
}
/** O fornecedor mudou o preço na hora do pedido. Mais caro volta para o Marcus; mais barato só grava. */
function PrecoMudou({ acao, lote, f, itens, fechar }: { acao: Acao; lote: number; f: string; itens: ItemCompra[]; fechar: () => void }) {
  const [v, setV] = useState<Record<string, string>>({}), cod = (i: ItemCompra) => i.usado || i.codigo;
  const novos = itens.flatMap((i) => { const p = numero(v[cod(i)] ?? ""); return p != null && p > 0 && p !== i.preco ? [{ i, p }] : []; }), sobe = novos.some(({ i, p }) => p > (i.preco ?? 0));
  return (
    <details className="of-det" data-teste={`mudou-${f}`}><summary>O preço mudou</summary>
      {[...new Map(itens.map((i) => [cod(i), i])).values()].map((i) => <div key={i.id} className="of-pq"><span><b>{cod(i)}</b> {i.nome}, aprovado {reais(i.preco ?? 0)}</span>
        <input aria-label={`Preço novo de ${cod(i)}`} inputMode="decimal" placeholder="novo" value={v[cod(i)] ?? ""} onChange={(e) => setV({ ...v, [cod(i)]: e.target.value })} data-teste={`novo-preco-${cod(i)}`} /></div>)}
      <div className="of-acoes"><button type="button" className="of-b" disabled={acao.ocupado || !novos.length} onClick={() => acao.rodar(() => precoMudou(lote, f, Object.fromEntries(novos.map(({ i, p }) => [i.id, p]))), fechar)} data-teste={`preco-mudou-${f}`}>{sobe ? "Mandar para o Marcus aprovar" : "Gravar o preço novo"}</button></div>
    </details>
  );
}
/** Um fornecedor da compra aprovada: receber, inteiro ou em parte. */
function Chegada({ acao, lote, f, itens }: { acao: Acao; lote: number; f: string; itens: ItemCompra[] }) {
  const hunter = f === "Hunter", pedir = hunter ? [] : itens.filter((i) => !i.pedidoEm), valor = itens.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
  const [veio, setVeio] = useState<Record<number, string>>(() => Object.fromEntries(itens.map((i) => [i.id, br(i.qtd)])));
  const [resto, setResto] = useState<"outro" | "depois" | null>(null);
  const q = (i: ItemCompra) => Math.min(i.qtd, numero(veio[i.id] ?? "") ?? 0), vieram = itens.filter((i) => q(i) > 0), faltou = itens.some((i) => q(i) < i.qtd);
  // O preço é um por código: a mesma peça em várias OS vem na mesma nota.
  const cod = (i: ItemCompra) => i.usado || i.codigo, [precos, setPrecos] = useState<Record<string, string>>({}), [motivos, setMotivos] = useState<Record<number, MotivoFalta>>({});
  const cobrado = (i: ItemCompra) => (precos[cod(i)] == null ? i.preco : numero(precos[cod(i)])), outroPreco = (i: ItemCompra) => q(i) > 0 && cobrado(i) !== i.preco, semPreco = itens.some((i) => q(i) > 0 && !hunter && cobrado(i) == null && precos[cod(i)] != null);
  const receber = (nota: boolean) => acao.rodar(() => chegouCompra(lote, f, Object.fromEntries(itens.map((i) => [i.id, q(i)])), nota, resto ?? "outro", {
    precos: Object.fromEntries(itens.filter((i) => outroPreco(i) && cobrado(i) != null).map((i) => [i.id, cobrado(i)!])), motivos: Object.fromEntries(itens.filter((i) => q(i) < i.qtd && motivos[i.id]).map((i) => [i.id, motivos[i.id]])),
  }));
  const repetidas = hunter ? [] : [...new Set(itens.map(cod))].map((c) => itens.filter((i) => cod(i) === c)).filter((g) => g.length > 1);
  const dividirChegada = (g: ItemCompra[], total: number) => setVeio((x) => ({ ...x, ...Object.fromEntries(Object.entries(repartirChegada(g, total)).map(([id, v]) => [id, br(v)])) }));
  const resumo = !vieram.length ? "Não veio nada" : faltou ? "Chegou parte" : "Chegou tudo";
  return (
    <section className="of-cx" data-teste={`chegada-${f}`}>
      <div className="of-entre"><h2>{hunter ? "Pegar no Hunter" : `Comprado na ${f}`}</h2>{!hunter && <b>{reais(valor)}</b>}</div>
      {pedir.length > 0 && <p className="of-am">{pedir.length === itens.length ? "Falta fazer o pedido." : "Falta pedir uma parte."}</p>}
      {!hunter && !pedir.length && <p className="of-o" data-teste={`feito-${f}`}>Pedido feito {new Date(itens[0].pedidoEm!).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => pedidoFeito(lote, f, false))}>Desmarcar</button></p>}
      <p className="of-s">{hunter ? "Desmarque o que não deu para tirar." : "Quando chegar, confira a quantidade e o preço da nota. Se faltou, veio errada ou com defeito, diminua o número."}</p>
      {repetidas.map((g) => { const c = cod(g[0]), soma = (x: number[]) => Math.round(x.reduce((a, b) => a + b, 0) * 1000) / 1000, pedidas = soma(g.map((i) => i.qtd)), total = soma(g.map(q)); return (
        <div key={c} className="of-entre of-sep" data-teste={`repartir-${c}`}><span><b>{c}</b> é de {g.length} pedidos<small>Se veio menos, diga o total: quem sai antes leva primeiro.</small></span>
          <span className="of-acoes"><button type="button" className="of-b" aria-label={`Menos ${c} no total`} disabled={total <= 0} onClick={() => dividirChegada(g, total - 1)}>−</button><b>{br(total)} de {br(pedidas)}</b>
            <button type="button" className="of-b" aria-label={`Mais ${c} no total`} disabled={total >= pedidas} onClick={() => dividirChegada(g, total + 1)}>+</button></span></div>); })}
      {itens.map((i) => (
        <div key={i.id} className="of-sep"><div className="of-entre">
          <span className="of-s"><b>{i.usado || i.codigo}</b> {i.nome}<br /><small>{i.n ? `OS ${i.n}` : "Estoque"}{i.hunterOs ? `, tirar da OS ${i.hunterN}` : `, ${reais((i.preco ?? 0) * i.qtd)}`}{i.prazo && `, chega em ${i.prazo}`}</small></span>
          <span className="of-acoes">{hunter ? <label className="of-ch"><input type="checkbox" checked={q(i) > 0} onChange={(e) => { const sim = e.target.checked; setVeio((x) => ({ ...x, [i.id]: sim ? br(i.qtd) : "0" })); }} />Tirei {br(i.qtd)} un.</label> : <>
            <button type="button" className="of-b" aria-label={`Menos ${i.usado || i.codigo}`} disabled={q(i) <= 0} onClick={() => setVeio((x) => ({ ...x, [i.id]: br(Math.max(0, q(i) - 1)) }))}>−</button>
            <input className="of-veio" style={{ width: 56, textAlign: "center" }} inputMode="decimal" aria-label={`Chegaram de ${i.usado || i.codigo}`} value={veio[i.id] ?? ""} onChange={(e) => { const v = e.target.value; setVeio((x) => ({ ...x, [i.id]: v })); }} data-teste={`veio-${i.usado || i.codigo}-${i.n ?? "estoque"}`} />
            <button type="button" className="of-b" aria-label={`Mais ${i.usado || i.codigo}`} disabled={q(i) >= i.qtd} onClick={() => setVeio((x) => ({ ...x, [i.id]: br(Math.min(i.qtd, q(i) + 1)) }))}>+</button>
            <span className={q(i) < i.qtd ? "of-r" : "of-s"}>de {br(i.qtd)}</span></>}</span></div>
          {!hunter && <div className="of-acoes of-dif">
            {q(i) > 0 && <label>Cobrou, cada <input className="of-veio" inputMode="decimal" value={precos[cod(i)] ?? (i.preco == null ? "" : i.preco.toFixed(2).replace(".", ","))} onChange={(e) => { const v = e.target.value; setPrecos((x) => ({ ...x, [cod(i)]: v })); }} data-teste={`cobrou-${cod(i)}-${i.n ?? "estoque"}`} /></label>}
            {outroPreco(i) && i.preco != null && <span className={(cobrado(i) ?? 0) > i.preco ? "of-r" : "of-o"}>o aprovado era {reais(i.preco)}</span>}
            {q(i) < i.qtd && <span className="of-acoes" role="group" aria-label={`O que houve com ${cod(i)}`}>{([[null, "Não veio"], ["errada", "Veio errada"], ["defeito", "Com defeito"]] as const).map(([m, nome]) => <button key={nome} type="button" className={`of-b${(motivos[i.id] ?? null) === m ? " on" : ""}`} aria-pressed={(motivos[i.id] ?? null) === m} onClick={() => setMotivos((x) => (m ? { ...x, [i.id]: m } : Object.fromEntries(Object.entries(x).filter(([k]) => Number(k) !== i.id))))} data-teste={`motivo-${m ?? "nao-veio"}-${cod(i)}-${i.n ?? "estoque"}`}>{nome}</button>)}</span>}</div>}
        </div>
      ))}
      {faltou && !hunter && (
        <div className="of-acoes" data-teste={`faltou-${f}`}><b>{itens.some((i) => q(i) < i.qtd && motivos[i.id]) ? "O que não serviu ou faltou:" : "O que faltou:"}</b>
          <button type="button" className={`of-b${resto === "outro" ? " p" : ""}`} aria-pressed={resto === "outro"} onClick={() => setResto("outro")} data-teste={`outro-${f}`}>Procurar outro fornecedor</button>
          <button type="button" className={`of-b${resto === "depois" ? " p" : ""}`} aria-pressed={resto === "depois"} onClick={() => setResto("depois")} data-teste={`depois-${f}`}>Ele manda depois</button></div>
      )}
      <div className="of-acoes">{(hunter || !vieram.length ? [null] : [true, false]).map((nota) => (
        <button key={String(nota)} type="button" className={`of-b${nota === false ? "" : " ok"}`} disabled={acao.ocupado || semPreco || (faltou && !hunter && !resto)} onClick={() => receber(nota === true)} data-teste={`chegou-${f}${nota == null ? "" : nota ? "-com-nota" : "-sem-nota"}`}>
          {resumo}{nota == null ? "" : nota ? ", com nota" : ", sem nota"}</button>))}</div>
    </section>
  );
}
