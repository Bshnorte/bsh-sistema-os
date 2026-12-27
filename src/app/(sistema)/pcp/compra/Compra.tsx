"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lerRetorno, passaDoLimite, PRAZOS, reais, textoCompra, textoPedido, type Atende, type Giro, type ItemCompra, type Linha } from "@/lib/compras";
import { CONTATO_FORNECEDOR, PEDIDO_EM_TESTE } from "@/lib/pedido-kommo";
import type { Fornecedor, SitLote } from "@/lib/compras-servidor";
import { Janela, useAcao, Vivo } from "../ui";
import { NotasACobrar } from "@/componentes/Entradas";
import { OsAtendidas, PorFornecedor, seloAtende } from "./Resumo";
import {
  chegouCompra, clienteAceitou, enviarPedidoKommo, escolher, liberarLote, marcarEnviado, marcarFornecedor, mudarQtd, novoLote, osDosProximosDias, osNoLote, passarAgora, pedidoFeito, pedirAceite, porEstoque,
  salvarRetorno, usarCompativel, usarHunter,
} from "./acoes";
import type { Ajuda } from "./ajuda-servidor";

export type LinhaVista = Linha & { ordem: string[]; melhor: string | null; pronta: boolean; ninguemTem: boolean; valor: number; partes: { fornecedor: string; qtd: number; valor: number; os: string[] }[]; sobra: number; avisos: Record<string, { tarde: string[]; soTem: number | null }> };
type OsVista = Atende & { n: string; saida: string };
type LoteVista = { id: number; situacao: SitLote; urgente: boolean; motivo: string | null; itens: ItemCompra[] };
const NOME_LOTE: Record<SitLote, [string, string]> = { cotando: ["cotando", "a"], marcus: ["com o Marcus", "a"], comprado: ["comprado, a caminho", ""], fim: ["tudo chegou", "o"] };
const numero = (t: string) => { const n = Number(t.trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
/** Leitura demorada por fora das ações, para não segurar os botões. Desiste em 30 segundos. */
async function ler<T>(lote?: number): Promise<T> {
  const r = await fetch(`/pcp/compra/ajuda${lote ? `?lote=${lote}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}
const osDaLinha = (l: Linha) => l.estoque ? "Estoque" : [...new Set(l.itens.map((i) => i.n))].join(", ");
const nomeOs = (l: Linha) => l.estoque ? "para o estoque" : `OS ${osDaLinha(l)}`;
const listaCurta = (n: string[]) => `${n.slice(0, 8).join(", ")}${n.length > 8 ? ` e mais ${n.length - 8}` : ""}`;
const br = (n: number) => String(n).replace(".", ",");
const comHunter = (l: Linha) => l.itens.find((i) => i.hunterOs) ?? null;

export function Compra({ lotes, lote, linhas, fornecedores, os, atende, valorOs, valorEstoque, limite, gestor, pediuHoje }: {
  lotes: { id: number; situacao: SitLote; urgente: boolean; os: string[]; atende: OsVista[] }[]; lote: LoteVista | null; linhas: LinhaVista[]; fornecedores: Fornecedor[];
  os: { id: number; n: string; saida: string; marcada: boolean; corte: boolean }[]; atende: OsVista[]; valorOs: number; valorEstoque: number; limite: number; gestor: boolean; pediuHoje: string[];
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
              const g = l.atende.filter((o) => seloAtende(o).nome === nome).map((o) => o.n);
              return g.length > 0 && <small key={nome}><b className={nome === "Completa" ? "of-o" : nome === "Em parte" ? "of-am" : ""}>{nome === "Completa" && g.length > 1 ? "Completas" : nome}</b>: OS {listaCurta(g)}</small>;
            }) : <small>{l.os.length ? `OS ${listaCurta(l.os)}` : "vazio"}</small>}
          </Link>
        ))}
        <button type="button" className="of-lt nl" disabled={ocupado} onClick={() => rodar(novoLote, (r: { lote?: number }) => router.push(`/pcp/compra?lote=${r.lote}`))} data-teste="novo-lote">+ Novo lote</button>
      </div>
      <NotasACobrar key={chegadas} />
      {!lote && <section className="of-cx"><p>Ainda não há lote de compra. A peça que você marcar como “Não tem” na separação abre um lote sozinha.</p></section>}
      {lote?.situacao === "cotando" && <Cotando {...{ acao, lote, linhas, fornecedores, os, atende, valorOs, valorEstoque, limite, gestor, pediuHoje }} />}
      {lote?.situacao === "marcus" && (
        <section className="of-cx"><h2>Lote {lote.id} enviado para o Marcus</h2>
          {gestor ? <p><Link href={`/gerencia/compras?lote=${lote.id}`} className="of-b p" data-teste="ir-aprovar">Avaliar na Gerência</Link></p> : <p>{lote.itens.length} peças. Enquanto ele não libera, você pode abrir outro lote.</p>}
        </section>
      )}
      {(lote?.situacao === "comprado" || lote?.situacao === "fim") && <Comprado acao={acao} lote={lote} fornecedores={fornecedores} />}
      {acao.balao}
    </>
  );
}

type Acao = ReturnType<typeof useAcao>;

function Cotando({ acao, lote, linhas, fornecedores, os, atende, valorOs, valorEstoque, limite, gestor, pediuHoje }: {
  acao: Acao; lote: LoteVista; linhas: LinhaVista[]; fornecedores: Fornecedor[]; os: { id: number; n: string; saida: string; marcada: boolean; corte: boolean }[];
  atende: OsVista[]; valorOs: number; valorEstoque: number; limite: number; gestor: boolean; pediuHoje: string[];
}) {
  const { rodar, ocupado } = acao;
  const [ajuda, setAjuda] = useState<Ajuda | null>(null), [falhou, setFalhou] = useState(false), [vez, setVez] = useState(0);
  const [janela, setJanela] = useState<{ tipo: "pedido" | "retorno"; f: string[] } | null>(null);
  const chave = linhas.map((l) => l.grupo).join("|");
  useEffect(() => {
    let vivo = true;
    ler<Ajuda>(lote.id).then((a) => { if (vivo) { setAjuda(a); setFalhou(false); } }).catch(() => vivo && setFalhou(true));
    return () => { vivo = false; };
  }, [lote.id, chave, vez]);

  const daCompra = linhas.filter((l) => !comHunter(l));
  // Na ordem em que aparecem na lista: A, B, C...
  const usados = [...new Set(daCompra.flatMap((l) => [...l.ordem, ...l.cotacoes.map((c) => c.fornecedor)].filter((f) => l.cotacoes.some((c) => c.fornecedor === f && c.marcado))))];
  const quadros = usados.map((f, i) => {
    const l = daCompra.filter((x) => x.cotacoes.some((c) => c.fornecedor === f && c.marcado)), cot = l.map((x) => x.cotacoes.find((c) => c.fornecedor === f)!);
    return { f, letra: String.fromCharCode(65 + i), l, cot, info: fornecedores.find((x) => x.nome === f), sit: cot.every((c) => c.respondido) ? "ret" : cot.every((c) => c.enviado || c.respondido) ? "env" : "" };
  });
  const aEnviar = quadros.filter((q) => !q.sit && q.f !== "Internet").map((q) => q.f);
  const prontas = linhas.filter((l) => l.pronta), atendidas = atende.filter((a) => a.tudo).length, passou = passaDoLimite(valorOs, valorEstoque), podeLiberar = prontas.some((l) => !l.estoque);

  return (
    <>
      <section className="of-cx"><div className="of-entre"><h2>Lista do lote {lote.id}{lote.urgente && <span className="of-tg r">urgente</span>}</h2>
        {linhas.length > 0 && <a className={`of-b${podeLiberar ? " ok" : ""}`} href="#liberar" data-teste="ir-liberar">{prontas.length} de {linhas.length} com preço, {podeLiberar ? "ir liberar" : "ver o resumo"}</a>}</div>
        {lote.motivo && <p className="of-av v" data-teste="motivo-devolucao"><b>O Marcus devolveu esta compra.</b> Para rever: {lote.motivo}</p>}
        <p className="of-s">Só entra o que estiver marcado. OS que já está em outro lote não aparece aqui.</p>
        <div className="of-acoes">
          <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => osDosProximosDias(lote.id))}>Marcar as dos próximos 3 dias</button>
          {os.map((o) => <label key={o.id} className="of-ch"><input type="checkbox" checked={o.marcada} disabled={ocupado} onChange={(e) => { const sim = e.target.checked; rodar(() => osNoLote(lote.id, o.id, sim)); }} />OS {o.n} <small>{o.saida}</small></label>)}
          {!os.length && <span className="of-s">Nenhuma OS com peça a comprar agora.</span>}
        </div>
        {linhas.length > 0 && <div className="of-lr h"><span>Código</span><span>Marca</span><span>Qtd.</span><span>OS</span><span className="of-fo"><span>Fornecedor A</span><span>Fornecedor B</span><span>Fornecedor C</span><span>Fornecedor D</span><span>Hunter (usada)</span><span>Outro</span></span></div>}
        {linhas.map((l) => {
          const h = comHunter(l), doadoras = ajuda?.hunter[l.grupo] ?? [], extras = l.cotacoes.filter((c) => c.marcado && !l.ordem.includes(c.fornecedor)), manaus = ajuda?.manaus[l.grupo];
          const caixa = (f: string) => { const c = l.cotacoes.find((x) => x.fornecedor === f); return <label key={f} className="of-ch"><input type="checkbox" checked={Boolean(c?.marcado)} disabled={ocupado || Boolean(h)} onChange={(e) => { const sim = e.target.checked; rodar(() => marcarFornecedor(lote.id, l.grupo, f, sim)); }} />{f}</label>; };
          return (
            <div key={l.grupo} className={`of-lr${l.estoque ? " est" : ""}`} data-teste={`linha-${l.codigo}`}>
              <span><b>{l.codigo}</b><small>{l.nome}{l.codigo !== l.original && `, no lugar de ${l.original}`}</small></span><span>{l.marca || "–"}</span><span className="q">{l.qtd}</span><span>{osDaLinha(l)}</span>
              <div>
                <div className="of-fo">
                  {[0, 1, 2, 3].map((i) => l.ordem[i] ? caixa(l.ordem[i]) : <span key={i} className="vz" />)}
                  {l.estoque ? <span className="vz" /> : h || doadoras.length ? (
                    <label className="of-ch hu"><input type="checkbox" checked={Boolean(h)} disabled={ocupado} onChange={(e) => { const sim = e.target.checked; rodar(() => usarHunter(lote.id, l.grupo, sim ? doadoras[0].id : null)); }} /><span>Hunter<small>OS {h ? h.hunterN : doadoras.map((x) => x.n).join(" e ")}</small></span></label>
                  ) : falhou || ajuda?.semBusca.includes(l.grupo) ? <button type="button" className="of-ch hn" onClick={() => { setAjuda(null); setFalhou(false); setVez((x) => x + 1); }} data-teste="hunter-de-novo">não consegui, procurar de novo</button>
                    : <span className="of-ch hn">{ajuda ? "nenhuma máquina" : "procurando…"}</span>}
                  <select aria-label={`Outro fornecedor para ${l.codigo}`} value="" disabled={ocupado || Boolean(h)} onChange={(e) => { const f = e.target.value; if (f) rodar(() => marcarFornecedor(lote.id, l.grupo, f, true)); }}>
                    <option value="">+ outro</option>{fornecedores.filter((f) => !l.ordem.includes(f.nome) && !extras.some((c) => c.fornecedor === f.nome)).map((f) => <option key={f.nome}>{f.nome}</option>)}
                  </select>
                </div>
                {(extras.length > 0 || l.ninguemTem || manaus != null || (ajuda?.compativeis[l.grupo] ?? []).length > 0 || (l.itens.length === 1 && l.estoque)) && (
                  <div className="of-acoes">
                    {extras.map((c) => caixa(c.fornecedor))}
                    {manaus != null && <span className="of-s">Makita em Manaus: {manaus > 0 ? `${manaus} un.` : "sem estoque"}{ajuda?.planilha && <span className={ajuda.planilha.dias > 1 ? "of-am" : undefined}>, planilha de {ajuda.planilha.data}{ajuda.planilha.dias > 1 ? `, há ${ajuda.planilha.dias} dias` : ""}</span>}</span>}
                    {l.ninguemTem && !h && <><span className="of-r">Ninguém tem na praça.</span>{!l.estoque && <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => passarAgora(lote.id, l.grupo))}>Próximo lote, pela internet</button>}</>}
                    {(ajuda?.compativeis[l.grupo] ?? []).map((c) => <button key={c.id} type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => usarCompativel(lote.id, l.grupo, c.id))}>Usar a compatível {c.codigo}</button>)}
                    {l.estoque && l.itens.length === 1 && <Quantidade q={l.qtd} ocupado={ocupado} mudar={(q) => rodar(() => mudarQtd(lote.id, l.itens[0].id, q))} />}
                    {l.estoque && l.itens.length === 1 && <button type="button" className="of-ln" disabled={ocupado} onClick={() => rodar(() => mudarQtd(lote.id, l.itens[0].id, 0))}>Tirar da lista</button>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {linhas.some((l) => !l.estoque) && <Estoque acao={acao} lote={lote.id} valorOs={valorOs} valorEstoque={valorEstoque} limite={limite} jaTem={linhas.filter((l) => l.estoque).map((l) => l.codigo)} />}

      {quadros.length > 0 && (
        <section className="of-cx"><div className="of-entre"><h2>Pedido para cada fornecedor</h2>{aEnviar.length > 1 && <button type="button" className="of-b p" onClick={() => setJanela({ tipo: "pedido", f: aEnviar })}>Enviar para os {aEnviar.length}</button>}</div>
          <div className="of-forn">
            {quadros.map((q) => (
              <div key={q.f} className={`of-f ${q.sit}`} data-teste={`fornecedor-${q.f}`}>
                <div className="of-entre"><b>{q.letra}. {q.f}</b><span className={`of-tg ${q.sit === "ret" ? "o" : q.sit === "env" ? "a" : ""}`}>{q.sit === "ret" ? "Retorno OK" : q.sit === "env" ? "Esperando resposta" : "A enviar"}</span></div>
                <small>{q.f === "Makita" ? "Portal, copia código e quantidade" : q.f === "Internet" ? "Mais de 10 dias, com aviso ao consultor" : `${q.info?.canal ?? ""}${q.info?.contato ? `, ${q.info.contato}` : ""}`}</small>
                <ul>{q.l.map((l, i) => { const c = q.cot[i]; return <li key={l.grupo}><span><b>{l.codigo}</b> · {c.qtdPedida ?? l.qtd} un.</span><span>{c.naoTem ? "não tem" : c.preco != null ? <b>{reais(c.preco)}</b> : ""}</span></li>; })}</ul>
                <div className="bs">
                  <button type="button" className={`of-b${q.sit ? "" : " p"}`} disabled={Boolean(q.sit) || q.f === "Internet"} onClick={() => setJanela({ tipo: "pedido", f: [q.f] })}>{q.sit ? "Enviado" : "Enviar"}</button>
                  <button type="button" className="of-b" onClick={() => setJanela({ tipo: "pedido", f: [q.f] })}>Alterar</button>
                  <button type="button" className="of-b" onClick={() => setJanela({ tipo: "retorno", f: [q.f] })} data-teste={`retorno-${q.f}`}>Retorno</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {linhas.length > 0 && (
        <section className="of-cx" data-teste="lista-completa"><h2>Lista completa</h2><p className="of-s">O sistema já escolheu o menor preço que chega a tempo. Toque em outro para trocar.</p>
          {linhas.map((l) => {
            const h = comHunter(l), net = l.melhor === "Internet" && !h && !l.estoque && l.itens.some((i) => !i.clienteAceitou);
            return (
              <div key={l.grupo} className={`of-lr${l.estoque ? " est" : ""}`}>
                <span><b>{l.codigo}</b><small>{l.nome}</small></span><span>{l.marca || "–"}</span><span className="q">{l.qtd}</span><span>{osDaLinha(l)}</span>
                <div><div className="of-ops">
                  {h ? <span className="of-op sim"><b>Hunter, sem custo</b>usada da OS {h.hunterN}</span> : l.cotacoes.filter((c) => c.marcado).map((c) => {
                    const a = l.avisos[c.fornecedor];
                    if (c.naoTem || c.preco == null) return <span key={c.fornecedor} className="of-op no"><b>{c.fornecedor}</b>{c.naoTem ? `não tem${c.antes?.preco != null ? `, antes ${reais(c.antes.preco)}` : ""}` : c.enviado ? "esperando resposta" : "falta enviar"}</span>;
                    return <button key={c.fornecedor} type="button" className={`of-op${l.melhor === c.fornecedor ? " sim" : ""}`} aria-pressed={l.melhor === c.fornecedor} disabled={ocupado} onClick={() => rodar(() => escolher(lote.id, l.grupo, c.fornecedor))}>
                      <b>{c.fornecedor} {reais(c.preco)}</b>{c.prazo}{c.antes && <em>antes {c.antes.naoTem ? "não tinha" : reais(c.antes.preco ?? 0)}</em>}{a?.soTem != null && <em>só tem {a.soTem}</em>}{a?.tarde.length > 0 && <em>chega tarde para a OS {a.tarde.join(", ")}</em>}</button>;
                  })}
                </div>
                {!h && l.partes.length > 0 && (l.partes.length > 1 || l.sobra > 0) && <p className="of-s" data-teste={`divisao-${l.codigo}`}>Comprar {l.partes.map((p) => `${br(p.qtd)} na ${p.fornecedor}`).join(" e ")}{l.sobra > 0 && <span className="of-am">, {l.sobra === 1 ? "falta 1" : `faltam ${br(l.sobra)}`}: vai para o próximo lote</span>}.</p>}
                {net && <div className="of-acoes"><span className="of-am">Falta o cliente aceitar o novo prazo.</span><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => pedirAceite(lote.id, l.grupo))}>Avisar o consultor</button><button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => clienteAceitou(lote.id, l.grupo))}>O cliente aceitou</button></div>}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {linhas.length > 0 && (
        <section className="of-cx" data-teste="resumo-compra"><h2>Resumo da compra</h2><p className="of-s">O que será comprado em cada fornecedor e as OS que este lote atende.</p>
          <PorFornecedor pecas={prontas.flatMap((l) => l.partes.map((p) => ({ fornecedor: p.fornecedor, codigo: l.codigo, nome: l.nome, qtd: p.qtd, valor: p.valor, os: l.estoque ? nomeOs(l) : `OS ${p.os.join(", ")}` })))}
            semPreco={linhas.filter((l) => l.sobra > 0).map((l) => ({ codigo: l.codigo, nome: l.nome, qtd: l.sobra, os: nomeOs(l) }))} />
          {atende.length > 0 && <><h3>OS deste lote: {atendidas} de {atende.length} {atende.length === 1 ? "atendida" : "atendidas"} por completo</h3><OsAtendidas os={atende} /></>}
          {passou && <p className="of-av v">As peças para o estoque passam de 10%. Tire uma ou diminua a quantidade.</p>}
          <div className="of-entre of-fim" id="liberar"><p><b className="of-total">{prontas.length} de {linhas.length} peças, {reais(valorOs + valorEstoque)}</b><br /><span className="of-s">{podeLiberar ? "As que ainda não têm preço passam sozinhas para o próximo lote." : "Para liberar, falta salvar o preço de pelo menos uma peça de OS, no botão Retorno do fornecedor."}</span></p>
            <button type="button" className="of-b ok" disabled={ocupado || passou || !podeLiberar} onClick={() => rodar(() => liberarLote(lote.id))} data-teste="liberar-lote">Liberar e enviar para o Marcus</button></div>
        </section>
      )}

      {janela?.tipo === "pedido" && <JanelaPedido key={janela.f.join()} gestor={gestor} pediuHoje={pediuHoje} acao={acao} lote={lote.id} quadros={quadros.filter((q) => janela.f.includes(q.f))} fechar={() => setJanela(null)} />}
      {janela?.tipo === "retorno" && quadros.filter((q) => q.f === janela.f[0]).map((q) => <JanelaRetorno key={q.f} acao={acao} lote={lote.id} f={q.f} linhas={q.l} fechar={() => setJanela(null)} />)}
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
        <select aria-label="Marca" value={f.marca} onChange={(e) => setF({ ...f, marca: e.target.value })}>{["Makita", "Bosch", "DeWalt", "Outra"].map((m) => <option key={m}>{m}</option>)}</select>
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
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); acao.avisar("Texto copiado."); } catch { acao.avisar("Não consegui copiar. Selecione o texto e use Ctrl+C.", true); } };
  return (
    <div className="of-sep"><div className="of-entre"><h3>{q.f}{q.info?.contato && ` (${q.info.contato})`}</h3>{q.sit && <span className="of-tg o">já enviado</span>}</div>
      {linhas.map((l) => <div key={l.grupo} className="of-pq"><span><b>{l.codigo}</b> {l.nome}</span><input aria-label={`Quantidade de ${l.codigo} para ${q.f}`} inputMode="decimal" value={qtd[l.grupo] ?? String(l.qtd)} onChange={(e) => setQtd({ ...qtd, [l.grupo]: e.target.value })} />
        <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => marcarFornecedor(lote, l.grupo, q.f, false))}>Tirar</button></div>)}
      <pre className="of-pre">{texto}</pre>
      <div className="of-acoes">
        {pelo && <button type="button" className={`of-b${PEDIDO_EM_TESTE ? "" : " p"}`} disabled={acao.ocupado} onClick={() => acao.rodar(() => enviarPedidoKommo(lote, q.f, quantidades(), texto))} data-teste={`kommo-${q.f}`}>{PEDIDO_EM_TESTE ? "Testar o Kommo no meu celular" : "Mandar pelo Kommo"}</button>}
        <button type="button" className={`of-b${pelo && !PEDIDO_EM_TESTE ? "" : " p"}`} onClick={copiar}>Copiar o texto</button><button type="button" className="of-b ok" disabled={acao.ocupado} onClick={() => acao.rodar(() => marcarEnviado(lote, q.f, quantidades()))} data-teste={`ja-mandei-${q.f}`}>Já mandei</button></div>
    </div>
  );
}

type Campo = { naoTem: boolean; preco: string; qtd: string; prazo: string };
function JanelaRetorno({ acao, lote, f, linhas, fechar }: { acao: Acao; lote: number; f: string; linhas: LinhaVista[]; fechar: () => void }) {
  const txt = (n: number | null | undefined) => (n == null ? "" : br(n));
  const [v, setV] = useState<Record<string, Campo>>(() => Object.fromEntries(linhas.map((l) => { const c = l.cotacoes.find((x) => x.fornecedor === f); return [l.grupo, { naoTem: Boolean(c?.naoTem), preco: c?.preco == null ? "" : c.preco.toFixed(2).replace(".", ","), qtd: txt(c?.qtdTem ?? c?.qtdPedida ?? l.qtd), prazo: c?.prazo ?? "" }]; })));
  const [colado, setColado] = useState("");
  const muda = (g: string, m: Partial<Campo>) => setV((x) => ({ ...x, [g]: { ...x[g], ...m } }));
  const ler = () => {
    const r = lerRetorno(colado, linhas.map((l) => l.codigo));
    for (const l of linhas) { const x = r.get(l.codigo); if (x) muda(l.grupo, { naoTem: x.naoTem, preco: x.preco == null ? "" : x.preco.toFixed(2).replace(".", ","), qtd: txt(x.qtd ?? l.qtd), prazo: x.prazo ?? "" }); }
    acao.avisar(r.size ? `Li ${r.size} de ${linhas.length} peças. Confira antes de salvar.` : "Não achei os códigos no texto. Preencha à mão.", !r.size);
  };
  // Só vai o que foi respondido: preço ou "não tem". O resto continua esperando.
  const resp = linhas.filter((l) => v[l.grupo]?.naoTem || v[l.grupo]?.preco.trim());
  return (
    <Janela titulo={`Retorno: ${f}`} fechar={fechar} larga>
      <label htmlFor="of-colar">Cole aqui a resposta do fornecedor, ou preencha abaixo</label>
      <textarea id="of-colar" value={colado} onChange={(e) => setColado(e.target.value)} data-teste="colar" />
      <div className="of-acoes"><button type="button" className="of-b" disabled={!colado.trim()} onClick={ler} data-teste="ler-resposta">Ler a resposta</button></div>
      {linhas.map((l) => { const c = v[l.grupo]; return !c ? null : (
        <div key={l.grupo} className="of-it"><span><b>{l.codigo}</b><small>{l.nome}, pedido {l.qtd}{l.estoque && ", Estoque"}</small></span>
          <label>Preço cada<input inputMode="decimal" value={c.preco} disabled={c.naoTem} onChange={(e) => muda(l.grupo, { preco: e.target.value })} data-teste={`preco-${l.codigo}`} /></label>
          <label>Tem<input inputMode="decimal" value={c.qtd} disabled={c.naoTem} onChange={(e) => muda(l.grupo, { qtd: e.target.value })} /></label>
          <label>Chega em<select value={c.prazo} disabled={c.naoTem} onChange={(e) => muda(l.grupo, { prazo: e.target.value })} data-teste={`prazo-${l.codigo}`}><option value="">Escolha</option>{[...new Set([...PRAZOS, ...(c.prazo ? [c.prazo] : [])])].map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="nt"><input type="checkbox" checked={c.naoTem} onChange={(e) => muda(l.grupo, { naoTem: e.target.checked })} data-teste={`nao-${l.codigo}`} />Não tem</label></div>
      ); })}
      <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado || !resp.length} data-teste="salvar-retorno"
        onClick={() => acao.rodar(() => salvarRetorno(lote, f, resp.map((l) => { const c = v[l.grupo]; return { grupo: l.grupo, naoTem: c.naoTem, preco: numero(c.preco), qtd: numero(c.qtd), prazo: c.prazo || null }; })), fechar)}>Salvar o retorno</button></div>
    </Janela>
  );
}

function Comprado({ acao, lote, fornecedores }: { acao: Acao; lote: LoteVista; fornecedores: Fornecedor[] }) {
  const quem = [...new Set(lote.itens.filter((i) => i.situacao === "comprada").map((i) => i.fornecedor ?? ""))], chegaram = lote.itens.filter((i) => i.situacao === "chegou");
  return (
    <>
      {quem.map((f) => { const itens = lote.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === f); return <Chegada key={`${f}-${itens.map((i) => `${i.id}:${i.qtd}`).join()}`} acao={acao} lote={lote.id} f={f} itens={itens} contato={fornecedores.find((x) => x.nome === f)?.contato ?? null} />; })}
      {chegaram.length > 0 && <section className="of-cx" data-teste="ja-chegou"><h2>Já chegou</h2><ul className="of-lista">{chegaram.map((i) => <li key={i.id}><span><b>{i.usado || i.codigo}</b> {i.nome}, {br(i.qtd)} un.</span><span>{i.n ? `OS ${i.n}` : "Estoque"}, {i.fornecedor}</span></li>)}</ul></section>}
    </>
  );
}
/** Um fornecedor da compra aprovada: fazer o pedido e receber, inteiro ou em parte. */
function Chegada({ acao, lote, f, itens, contato }: { acao: Acao; lote: number; f: string; itens: ItemCompra[]; contato: string | null }) {
  const hunter = f === "Hunter", pedir = hunter ? [] : itens.filter((i) => !i.pedidoEm), valor = itens.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
  const [veio, setVeio] = useState<Record<number, string>>(() => Object.fromEntries(itens.map((i) => [i.id, br(i.qtd)])));
  const [resto, setResto] = useState<"outro" | "depois" | null>(null);
  const q = (i: ItemCompra) => Math.min(i.qtd, numero(veio[i.id] ?? "") ?? 0), vieram = itens.filter((i) => q(i) > 0), faltou = itens.some((i) => q(i) < i.qtd);
  const texto = textoCompra(f, pedir.map((i) => ({ codigo: i.usado || i.codigo, qtd: i.qtd, preco: i.preco })), contato);
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); acao.avisar("Texto copiado."); } catch { acao.avisar("Não consegui copiar. Selecione o texto e use Ctrl+C.", true); } };
  const receber = (nota: boolean) => acao.rodar(() => chegouCompra(lote, f, Object.fromEntries(itens.map((i) => [i.id, q(i)])), nota, resto ?? "outro"));
  const resumo = !vieram.length ? "Não veio nada" : faltou ? "Chegou parte" : "Chegou tudo";
  return (
    <section className="of-cx" data-teste={`chegada-${f}`}>
      <div className="of-entre"><h2>{hunter ? "Pegar no Hunter" : `Comprado na ${f}`}</h2>{!hunter && <b>{reais(valor)}</b>}</div>
      {pedir.length > 0 && (
        <div className="of-av v" data-teste={`pedir-${f}`}><b>Falta fazer o pedido.</b> Copie, mande ao fornecedor e marque.
          <pre className="of-pre">{texto}</pre>
          <div className="of-acoes"><button type="button" className="of-b" onClick={copiar}>Copiar o texto</button><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => pedidoFeito(lote, f, true))} data-teste={`pedido-feito-${f}`}>Pedido feito</button></div>
        </div>
      )}
      {!hunter && !pedir.length && <p className="of-o" data-teste={`feito-${f}`}>Pedido feito {new Date(itens[0].pedidoEm!).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => pedidoFeito(lote, f, false))}>Desmarcar</button></p>}
      <p className="of-s">{hunter ? "Desmarque o que não deu para tirar." : "Quando chegar, confira a quantidade. Se faltou, diminua o número."}</p>
      {itens.map((i) => (
        <div key={i.id} className="of-entre of-sep">
          <span className="of-s"><b>{i.usado || i.codigo}</b> {i.nome}<br /><small>{i.n ? `OS ${i.n}` : "Estoque"}{i.hunterOs ? `, tirar da OS ${i.hunterN}` : `, ${reais((i.preco ?? 0) * i.qtd)}`}{i.prazo && `, chega em ${i.prazo}`}</small></span>
          <span className="of-acoes">{hunter ? <label className="of-ch"><input type="checkbox" checked={q(i) > 0} onChange={(e) => { const sim = e.target.checked; setVeio((x) => ({ ...x, [i.id]: sim ? br(i.qtd) : "0" })); }} />Tirei {br(i.qtd)} un.</label> : <>
            <button type="button" className="of-b" aria-label={`Menos ${i.usado || i.codigo}`} disabled={q(i) <= 0} onClick={() => setVeio((x) => ({ ...x, [i.id]: br(Math.max(0, q(i) - 1)) }))}>−</button>
            <input className="of-veio" style={{ width: 56, textAlign: "center" }} inputMode="decimal" aria-label={`Chegaram de ${i.usado || i.codigo}`} value={veio[i.id] ?? ""} onChange={(e) => { const v = e.target.value; setVeio((x) => ({ ...x, [i.id]: v })); }} data-teste={`veio-${i.usado || i.codigo}-${i.n ?? "estoque"}`} />
            <button type="button" className="of-b" aria-label={`Mais ${i.usado || i.codigo}`} disabled={q(i) >= i.qtd} onClick={() => setVeio((x) => ({ ...x, [i.id]: br(Math.min(i.qtd, q(i) + 1)) }))}>+</button>
            <span className={q(i) < i.qtd ? "of-r" : "of-s"}>de {br(i.qtd)}</span></>}</span>
        </div>
      ))}
      {faltou && !hunter && (
        <div className="of-acoes" data-teste={`faltou-${f}`}><b>O que faltou:</b>
          <button type="button" className={`of-b${resto === "outro" ? " p" : ""}`} aria-pressed={resto === "outro"} onClick={() => setResto("outro")} data-teste={`outro-${f}`}>Procurar outro fornecedor</button>
          <button type="button" className={`of-b${resto === "depois" ? " p" : ""}`} aria-pressed={resto === "depois"} onClick={() => setResto("depois")} data-teste={`depois-${f}`}>Ele manda depois</button></div>
      )}
      <div className="of-acoes">{(hunter || !vieram.length ? [null] : [true, false]).map((nota) => (
        <button key={String(nota)} type="button" className={`of-b${nota === false ? "" : " ok"}`} disabled={acao.ocupado || (faltou && !hunter && !resto)} onClick={() => receber(nota === true)} data-teste={`chegou-${f}${nota == null ? "" : nota ? "-com-nota" : "-sem-nota"}`}>
          {resumo}{nota == null ? "" : nota ? ", com nota" : ", sem nota"}</button>))}</div>
    </section>
  );
}
