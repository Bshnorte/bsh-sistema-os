"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { VistaExplodida, type ControleVista } from "@/componentes/BibliotecaTecnica";
import EstoqueLivre, { useReservas } from "@/componentes/EstoqueLivre";
import PecaInventariada from "@/componentes/PecaInventariada";
import { chavePeca } from "@/componentes/ListaRapida";
import type { PecaTela } from "@/app/(sistema)/biblioteca/acoes";
import {
  CODIGO_COTACAO, TIPOS, bloqueiosPedido, dinheiro, incluir, novoCodigoCotacao, lerValor, marcaDaCotacao, margem, margemAlvo, precoItem, precoTabela, textoWhatsApp, totais,
  type ClienteCotacao, type ItemCotacao, type Tipo,
} from "@/lib/cotacao";
import { chaveCodigo } from "@/lib/makita";
import { textoEstoqueLivre } from "@/lib/reservas";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";
import type { Venda } from "@/lib/fechamento-vendas";
import { novaVenda, salvarVenda } from "../fechamento/vendas-acoes";
import {
  buscarItens, cadastrarCliente, dadosDaVista, enviarKommo, itensPorCodigo, lancarPedido, locaisNoEstoque, maquinasNaBiblioteca,
  previaKommo, previaPedido, procurarClientes,
  type MaquinaBiblioteca, type PreviaKommo, type PreviaPedido, type ResultadoKommo,
} from "./acoes";

// Cotação rápida (modelo v7 aprovado por Marcus em 21/12/2026). Uma tela só:
// três campos em cima (máquina → vista explodida; busca de máquinas e
// acessórios no Bling e na planilha Makita; códigos direto), resultado ou
// vista no meio e a lista da cotação à direita, com quantidade e preço
// editáveis e a margem de cada item e do pedido. Só consulta.

const GUARDA = "bshCotacaoRapida";
const SELO_TEXTO = { bling: "Bling", estimado: "estimado", negociado: "negociado", sem: "sem preço" } as const;
const pct = (v: number | null) => (v === null ? "–" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`);
const saldo = (v: number | null) => (v === null ? "–" : v.toLocaleString("pt-BR"));

/** `venda`: aberta pela Central de Fechamento. Aí a lista é a da venda guardada, e não a deste navegador. */
export default function Cotacao({ blingLigado, venda = null }: { blingLigado: boolean; venda?: Venda | null }) {
  const router = useRouter();
  const [itens, setItens] = useState<ItemCotacao[]>(venda?.itens ?? []);
  const { mapa: reservas } = useReservas();
  const [cliente, setCliente] = useState<ClienteCotacao | null>(venda?.cliente ?? null);
  const [codigo, setCodigo] = useState(venda?.codigo ?? "");
  const [vendedor, setVendedor] = useState<number | null>(venda?.vendedor ?? null);
  const [pedido, setPedido] = useState<{ id: number; numero: string } | null>(venda?.pedido ?? null);
  const carregou = useRef(false);
  // A cotação sobrevive a recarregar a página (fica só neste navegador).
  useEffect(() => {
    if (venda) return;
    // Lida depois da 1ª pintura (o servidor não tem a guarda do navegador).
    const t = setTimeout(() => {
      try {
        const g = JSON.parse(localStorage.getItem(GUARDA) ?? "null");
        if (g && Array.isArray(g.itens)) {
          setItens(g.itens);
          if (g.cliente && typeof g.cliente === "object") setCliente(g.cliente);
          if (typeof g.vendedor === "number") setVendedor(g.vendedor);
          if (g.pedido && typeof g.pedido === "object") setPedido(g.pedido);
        }
        setCodigo(g && CODIGO_COTACAO.test(String(g.codigo ?? "")) ? g.codigo : novoCodigoCotacao(new Date()));
      } catch { setCodigo(novoCodigoCotacao(new Date())); }
      carregou.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, [venda]);
  useEffect(() => {
    if (carregou.current) localStorage.setItem(GUARDA, JSON.stringify({ itens, cliente, codigo, vendedor, pedido }));
  }, [itens, cliente, codigo, vendedor, pedido]);

  useLocais(itens, setItens);

  // Campo 1: máquina da Biblioteca técnica → vista explodida.
  const [textoMaq, setTextoMaq] = useState("");
  const [maquinas, setMaquinas] = useState<MaquinaBiblioteca[] | null>(null);
  const [versao, setVersao] = useState<MaquinaBiblioteca | null>(null);
  const [precosVista, setPrecosVista] = useState<Record<string, ItemCotacao> | null>(null);
  const [avisoVista, setAvisoVista] = useState("");
  useEffect(() => {
    const q = textoMaq.trim();
    if (q.length < 2) return;
    let vivo = true;
    const t = setTimeout(() => {
      maquinasNaBiblioteca(q).then((m) => { if (vivo) setMaquinas(m); }).catch(() => { if (vivo) setMaquinas([]); });
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [textoMaq]);
  const abrirVista = (m: MaquinaBiblioteca) => {
    setVersao(m);
    setPrecosVista(null);
    setAvisoVista("Lendo preço e estoque…");
    setResultado(null);
    dadosDaVista(m.id)
      .then((r) => { if ("itens" in r) { setPrecosVista(r.itens); setAvisoVista(r.aviso ?? ""); } else setAvisoVista(r.erro); })
      .catch(() => setAvisoVista("Não consegui ler preço e estoque agora."));
  };

  // Campo 2: busca de máquinas e acessórios (Bling + planilha Makita).
  const [textoBusca, setTextoBusca] = useState("");
  const [resultado, setResultado] = useState<{ itens: ItemCotacao[]; aviso?: string; texto: string } | null>(null);
  const [buscando, iniciarBusca] = useTransition();
  const buscar = () => {
    const q = textoBusca.trim();
    if (q.length < 2) return;
    iniciarBusca(async () => {
      try { const r = await buscarItens(q); setResultado({ ...r, texto: q }); setVersao(null); }
      catch { setResultado({ itens: [], aviso: "Não consegui buscar agora.", texto: q }); }
    });
  };

  // Campo 3: código(s) direto → entra na cotação.
  const [textoCodigos, setTextoCodigos] = useState("");
  const [avisoCodigos, setAvisoCodigos] = useState("");
  const [lendoCodigos, iniciarCodigos] = useTransition();
  const porCodigos = () => {
    if (!textoCodigos.trim()) return;
    iniciarCodigos(async () => {
      try {
        const r = await itensPorCodigo(textoCodigos);
        setItens((l) => r.itens.reduce(incluir, l));
        const partes = [];
        if (r.itens.length) partes.push(`${r.itens.length} item(ns) na cotação.`);
        if (r.naoAchados?.length) partes.push(`Não achei: ${r.naoAchados.join(", ")}.`);
        if (r.aviso) partes.push(r.aviso);
        setAvisoCodigos(partes.join(" "));
        if (!r.naoAchados?.length) setTextoCodigos("");
        else setTextoCodigos(r.naoAchados.join("\n"));
      } catch { setAvisoCodigos("Não consegui ler os códigos agora."); }
    });
  };

  const naLista = useMemo(() => new Set(itens.map((i) => i.chave)), [itens]);
  const controle: ControleVista = {
    escolhidas: naLista,
    aviso: avisoVista,
    alternar: (p: PecaTela, v) => {
      const k = chavePeca(p);
      if (naLista.has(k)) { setItens((l) => l.filter((i) => i.chave !== k)); return; }
      const base = precosVista?.[k];
      const item: ItemCotacao = base
        ? { ...base, posicao: p.posicao, nome: p.substitutoNome || p.nome || base.nome }
        : {
          chave: k, codigo: p.substitutoFormatado ?? p.codigoFormatado, nome: p.substitutoNome || p.nome,
          marca: marcaDaCotacao(v.fabricante), tipo: "Peça", origem: `${v.modelo} ${v.tensao.replace(/V$/, " V")}`,
          posicao: p.posicao, quantidade: 1, precoBling: null, saldoBling: null, custo: null, origemCusto: null, saldoMakita: null,
        };
      setItens((l) => [...l, item]);
    },
    precoCelula: (p: PecaTela) => {
      if (!precosVista) return <span className="suave pequeno">…</span>;
      const i = precosVista[chavePeca(p)];
      if (!i) return <span className="suave pequeno">sem preço</span>;
      const t = precoTabela(i);
      return (
        <span>
          {t.valor === null ? <span className="suave pequeno">sem preço</span> : <>{dinheiro(t.valor)} <span className={`selo-preco ${t.selo}`}>{SELO_TEXTO[t.selo]}</span></>}
          <span className="ref-preco"> · <EstoqueLivre codigo={i.codigo} saldo={i.saldoBling} rotulo="loja" />{i.marca === "Makita" ? ` · Makita ${saldo(i.saldoMakita)}` : ""} <PecaInventariada codigo={i.codigo} /></span>
        </span>
      );
    },
    dica: (p: PecaTela) => {
      const i = precosVista?.[chavePeca(p)];
      if (!i) return precosVista ? "sem preço" : "lendo preço…";
      const t = precoTabela(i);
      return `${t.valor === null ? "sem preço" : `${dinheiro(t.valor)} (${SELO_TEXTO[t.selo]})`} · estoque loja ${textoEstoqueLivre(i.saldoBling, reservas[chaveCodigo(i.codigo)])}`;
    },
  };

  // Guardar no Fechamento: a cotação vira venda em andamento, com dia de voltar a falar, e sai deste navegador.
  const [guardando, setGuardando] = useState(""), ocupado = useRef(false);
  const guardar = async () => {
    if (ocupado.current) return;
    ocupado.current = true; setGuardando("Guardando…");
    const d = { cliente, vendedor, itens };
    const r = await (venda ? salvarVenda(venda.id, venda.versao, d) : novaVenda(d, codigo)).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }));
    if (!r.ok) { ocupado.current = false; return setGuardando(r.erro); }
    if (!venda) { carregou.current = false; localStorage.removeItem(GUARDA); }
    router.push(`/fechamento?venda=${r.venda.id}`);
  };

  const mudar = (chave: string, f: (i: ItemCotacao) => ItemCotacao) => setItens((l) => l.map((i) => (i.chave === chave ? f(i) : i)));
  const t = totais(itens);
  const [copiado, setCopiado] = useState("");
  const copiar = async () => {
    try { await navigator.clipboard.writeText(textoWhatsApp(itens, new Date(), cliente?.nome ?? null, reservas)); setCopiado("Copiado! Cole no WhatsApp."); }
    catch { setCopiado("Não consegui copiar."); }
    setTimeout(() => setCopiado(""), 3000);
  };

  return (
    <div className="tela-cotacao" data-teste="cotacao-rapida">
      <section className="cot-campos">
        <div className="cot-campo">
          <label htmlFor="cot-maquina"><strong>1 · Máquina</strong> <span className="suave pequeno">abre a vista explodida</span></label>
          <input id="cot-maquina" type="search" placeholder="GBH 2-24, GKS 190, HR2470…" value={textoMaq}
            onChange={(e) => { setTextoMaq(e.target.value); if (e.target.value.trim().length < 2) setMaquinas(null); }} autoComplete="off" />
          {maquinas && textoMaq.trim().length >= 2 && (
            <div className="cot-chips" data-teste="maquinas-biblioteca">
              {maquinas.length === 0 && <span className="suave pequeno">Nenhuma máquina na biblioteca com esse nome.</span>}
              {maquinas.map((m) => (
                <button key={m.id} type="button" className={`secundario${versao?.id === m.id ? " ativo" : ""}`} onClick={() => abrirVista(m)}>
                  {m.rotulo}{m.etiqueta === "mais_antiga" ? " · antiga" : ""}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="cot-campo">
          <label htmlFor="cot-busca"><strong>2 · Máquinas e acessórios</strong> <span className="suave pequeno">Bling e planilha Makita</span></label>
          <div className="cot-linha">
            <input id="cot-busca" type="search" placeholder="disco diamantado, HR2470, broca SDS…" value={textoBusca}
              onChange={(e) => setTextoBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscar(); } }} />
            <button type="button" onClick={buscar} disabled={buscando || textoBusca.trim().length < 2}>{buscando ? "…" : "Buscar"}</button>
          </div>
          {!blingLigado && <span className="aviso-texto pequeno">Bling não configurado: só a planilha Makita.</span>}
        </div>
        <div className="cot-campo">
          <label htmlFor="cot-codigos"><strong>3 · Código(s)</strong> <span className="suave pequeno">um por linha; quantidade no fim (opcional)</span></label>
          <div className="cot-linha">
            <textarea id="cot-codigos" rows={2} placeholder={"1617000525\n194992-4 2"} value={textoCodigos} onChange={(e) => setTextoCodigos(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); porCodigos(); } }} />
            <button type="button" onClick={porCodigos} disabled={lendoCodigos || !textoCodigos.trim()}>{lendoCodigos ? "…" : "Pôr na cotação"}</button>
          </div>
          {avisoCodigos && <span className="pequeno suave" data-teste="aviso-codigos">{avisoCodigos}</span>}
        </div>
      </section>

      <div className="cot-corpo">
        <section className="cot-meio">
          {versao && (
            <>
              <div className="cot-titulo-vista">
                <strong>{versao.rotulo}</strong>
                <button type="button" className="secundario" onClick={() => setVersao(null)}>✕ Fechar vista</button>
              </div>
              <VistaExplodida key={versao.id} versaoId={versao.id} controle={controle} />
            </>
          )}
          {!versao && resultado && (
            <Resultados resultado={resultado} naLista={naLista} por={(i) => setItens((l) => incluir(l, i))} />
          )}
          {!versao && !resultado && (
            <p className="suave cot-vazio">Escolha uma máquina (campo 1) para abrir a vista explodida, busque máquinas e acessórios (campo 2) ou digite códigos (campo 3).</p>
          )}
        </section>

        <aside className="cot-lista" data-teste="lista-cotacao">
          <div className="cot-lista-cabeca">
            <strong>🧾 Cotação</strong>
            <span className="suave pequeno">{itens.length} item(ns)</span>
            {!venda && itens.length > 0 && (
              <button type="button" className="secundario mini" onClick={() => { if (window.confirm("Começar uma cotação nova? A lista atual sai da tela.")) { setItens([]); setCliente(null); setPedido(null); setCodigo(novoCodigoCotacao(new Date())); } }}>
                Nova
              </button>
            )}
          </div>
          {venda && <div className="cot-botoes"><button type="button" onClick={guardar} data-teste="voltar-venda">Salvar e voltar ao Fechamento</button>{guardando && <span className="pequeno" role="status">{guardando}</span>}</div>}
          <BlocoCliente cliente={cliente} setCliente={(c) => { setCliente(c); setPedido(null); }} />
          {itens.length === 0 && <p className="suave pequeno">Vazia. Toque numa peça da vista, em “Pôr” na busca ou digite códigos.</p>}
          {itens.map((i) => <LinhaItem key={i.chave} item={i} mudar={(f) => mudar(i.chave, f)} tirar={() => setItens((l) => l.filter((x) => x.chave !== i.chave))} />)}
          {itens.length > 0 && (
            <div className="cot-total">
              <div className="cot-total-linha"><span>Total</span><strong data-teste="total-cotacao">{dinheiro(t.total)}</strong></div>
              <div className="cot-total-linha pequeno"><span>Margem do pedido</span><span>{pct(t.margem)}{t.margem !== null && ` · lucro ${dinheiro(t.lucro)}`}</span></div>
              {t.totalComCusto < t.total && t.margem !== null && <p className="suave pequeno">Margem só dos itens com custo conhecido ({dinheiro(t.totalComCusto)}).</p>}
              {t.estimados > 0 && <p className="aviso-texto pequeno">{t.estimados} preço(s) estimado(s): confirmar antes de fechar.</p>}
              {t.semPreco > 0 && <p className="aviso-texto pequeno">{t.semPreco} item(ns) sem preço, fora do total.</p>}
              <div className="cot-botoes">
                <button type="button" onClick={copiar}>Copiar para WhatsApp</button>
                {copiado && <span className="pequeno ok-texto">{copiado}</span>}
                {!venda && !pedido && <button type="button" className="secundario" onClick={guardar} disabled={!codigo} data-teste="guardar-venda">Guardar no Fechamento</button>}
                {!venda && guardando && <span className="pequeno" role="status">{guardando}</span>}
              </div>
              {!venda && <Fechamento itens={itens} cliente={cliente} codigo={codigo} vendedor={vendedor} setVendedor={setVendedor} pedido={pedido} setPedido={setPedido} total={t.total} />}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Localização no estoque (Marcus, 22/12): lida no Bling quando o item entra na lista. */
export function useLocais(itens: ItemCotacao[], setItens: Dispatch<SetStateAction<ItemCotacao[]>>) {
  const pedindoLocal = useRef(new Set<number>());
  useEffect(() => {
    const ids = itens.filter((i) => i.idBling && i.localizacao === undefined && !pedindoLocal.current.has(i.idBling)).map((i) => i.idBling!);
    if (!ids.length) return;
    ids.forEach((id) => pedindoLocal.current.add(id));
    locaisNoEstoque(ids)
      .then((r) => setItens((l) => l.map((i) => (i.idBling && i.idBling in r.locais ? { ...i, localizacao: r.locais[i.idBling] } : i))))
      .catch(() => {})
      .finally(() => ids.forEach((id) => pedindoLocal.current.delete(id)));
  }, [itens, setItens]);
}

export function LinhaItem({ item: i, mudar, tirar }: { item: ItemCotacao; mudar: (f: (i: ItemCotacao) => ItemCotacao) => void; tirar: () => void }) {
  const p = precoItem(i);
  const m = margem(i.custo, p.valor);
  const alvo = margemAlvo(i);
  const baixa = m !== null && m < alvo - 0.5;
  const definir = (texto: string) => {
    const v = lerValor(texto);
    mudar((x) => ({ ...x, negociado: v }));
  };
  return (
    <div className="cot-item" data-teste="item-cotacao">
      <div className="cot-item-topo">
        <span className="cot-item-nome">
          <strong>{i.nome}</strong>
          <span className="suave pequeno"> {i.codigo}{i.codigoAntigo ? ` (era ${i.codigoAntigo})` : ""} · {i.marca} · {i.origem}{i.posicao ? ` · pos. ${i.posicao}` : ""}</span>
        </span>
        <button type="button" className="cot-tirar" onClick={tirar} aria-label={`Tirar ${i.nome}`} title="Tirar da cotação">✕</button>
      </div>
      <div className="cot-item-linha">
        <span className="cot-tipos" role="group" aria-label="Tipo (muda a regra de preço)">
          {TIPOS.map((tp: Tipo) => (
            <button key={tp} type="button" className={i.tipo === tp ? "on" : ""} onClick={() => mudar((x) => ({ ...x, tipo: tp }))}>{tp}</button>
          ))}
        </span>
        <span className="cot-qtd">
          <button type="button" className="mini" onClick={() => mudar((x) => ({ ...x, quantidade: Math.max(1, x.quantidade - 1) }))} aria-label="Menos">−</button>
          <input type="number" min={1} max={999} value={i.quantidade} aria-label="Quantidade"
            onChange={(e) => { const q = Math.round(Number(e.target.value)); if (q >= 1 && q <= 999) mudar((x) => ({ ...x, quantidade: q })); }} />
          <button type="button" className="mini" onClick={() => mudar((x) => ({ ...x, quantidade: Math.min(999, x.quantidade + 1) }))} aria-label="Mais">+</button>
        </span>
        <input key={`${i.chave}-${p.valor}`} className="cot-preco" type="text" inputMode="decimal" defaultValue={p.valor === null ? "" : p.valor.toFixed(2).replace(".", ",")}
          placeholder="preço" aria-label="Preço unitário" onBlur={(e) => definir(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        <span className={`selo-preco ${p.selo}`}>{SELO_TEXTO[p.selo]}</span>
      </div>
      <div className="cot-item-linha pequeno">
        <span className="suave">custo {dinheiro(i.custo)}{i.origemCusto === "site" ? " (site Bosch)" : i.origemCusto === "makita" ? " (Makita)" : ""}</span>
        <span className={baixa ? "aviso-texto" : "ok-texto"} title={`Regra: ${alvo}%`}>margem {pct(m)}</span>
        <span className="suave"><EstoqueLivre codigo={i.codigo} saldo={i.saldoBling} rotulo="loja" />{i.marca === "Makita" ? ` · Makita ${saldo(i.saldoMakita)}` : ""} <PecaInventariada codigo={i.codigo} /></span>
        {i.idBling ? (
          <span className={`cot-local${i.localizacao ? "" : " vazio"}`} title="Localização no estoque (cadastro do Bling)" data-teste="local-estoque">
            📍 {i.localizacao === undefined ? "…" : i.localizacao || "sem local"}
          </span>
        ) : null}
        <strong className="cot-item-total">{p.valor === null ? "–" : dinheiro(p.valor * i.quantidade)}</strong>
      </div>
      {p.selo === "negociado" && (
        <div className="pequeno suave">
          tabela {dinheiro(p.tabela)} <button type="button" className="link" onClick={() => mudar((x) => ({ ...x, negociado: null }))}>voltar à tabela</button>
        </div>
      )}
      {p.selo === "estimado" && p.conta && <div className="pequeno suave">{p.conta}</div>}
    </div>
  );
}

export function Resultados({ resultado, naLista, por }: { resultado: { itens: ItemCotacao[]; aviso?: string; texto: string }; naLista: Set<string>; por: (i: ItemCotacao) => void }) {
  return (
    <div data-teste="resultados-busca">
      <p className="pequeno suave">{resultado.itens.length} resultado(s) para “{resultado.texto}”. Makita primeiro.{resultado.aviso && <span className="aviso-texto"> {resultado.aviso}</span>}</p>
      <div className="cot-tabela">
        <table>
          <thead>
            <tr><th>Item</th><th>Tipo</th><th className="num">Preço</th><th className="num">Custo</th><th className="num">Margem</th><th className="num">Loja</th><th className="num">Makita</th><th /></tr>
          </thead>
          <tbody>
            {resultado.itens.map((i) => {
              const p = precoTabela(i);
              return (
                <tr key={i.chave}>
                  <td><strong>{i.nome}</strong><br /><span className="suave pequeno">{i.codigo} · {i.marca} · {i.origem}</span></td>
                  <td>{i.tipo}</td>
                  <td className="num nowrap">{p.valor === null ? <span className="suave">sem preço</span> : <>{dinheiro(p.valor)}<br /><span className={`selo-preco ${p.selo}`}>{SELO_TEXTO[p.selo]}</span></>}</td>
                  <td className="num nowrap">{dinheiro(i.custo)}</td>
                  <td className="num">{pct(margem(i.custo, p.valor))}</td>
                  <td className="num"><EstoqueLivre codigo={i.codigo} saldo={i.saldoBling} /><PecaInventariada codigo={i.codigo} /></td>
                  <td className="num">{i.marca === "Makita" ? saldo(i.saldoMakita) : "–"}</td>
                  <td>
                    <button type="button" className={naLista.has(i.chave) ? "secundario" : ""} onClick={() => por(i)}>{naLista.has(i.chave) ? "+1" : "Pôr"}</button>
                  </td>
                </tr>
              );
            })}
            {resultado.itens.length === 0 && <tr><td colSpan={8} className="suave">Nada encontrado.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Cliente da cotação: busca no Bling (nome, celular ou CPF/CNPJ) ou cadastro rápido nome + celular. */
export function BlocoCliente({ cliente, setCliente }: { cliente: ClienteCotacao | null; setCliente: (c: ClienteCotacao | null) => void }) {
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<ClienteCotacao[] | null>(null);
  const [aviso, setAviso] = useState("");
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState("");
  const [cel, setCel] = useState("");
  const [ocupado, iniciar] = useTransition();
  const procurar = () => iniciar(async () => {
    const r = await procurarClientes(termo);
    setAchados(r.clientes); setAviso(r.aviso ?? (r.clientes.length ? "" : "Nenhum cliente com isso no Bling."));
  });
  const cadastrar = () => iniciar(async () => {
    const r = await cadastrarCliente(nome, cel);
    setAviso(r.aviso ?? "");
    if (r.cliente) { setCliente(r.cliente); setNovo(false); setAchados(null); setNome(""); setCel(""); }
    else if (r.achados) { setAchados(r.achados); setNovo(false); }
  });
  if (cliente) {
    return (
      <div className="cot-cliente escolhido" data-teste="cliente-cotacao">
        <span>👤 <strong>{cliente.nome}</strong> <span className="suave pequeno">{cliente.celular || "sem celular"} · Bling {cliente.blingId}</span></span>
        <button type="button" className="link pequeno" onClick={() => setCliente(null)}>trocar</button>
        {aviso && <span className="pequeno suave">{aviso}</span>}
      </div>
    );
  }
  return (
    <div className="cot-cliente" data-teste="cliente-cotacao">
      {!novo ? (
        <div className="cot-linha">
          <input type="search" placeholder="Cliente: nome, celular ou CPF/CNPJ" value={termo} aria-label="Procurar cliente"
            onChange={(e) => setTermo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); procurar(); } }} />
          <button type="button" className="secundario" onClick={procurar} disabled={ocupado || termo.trim().length < 3}>{ocupado ? "…" : "Procurar"}</button>
        </div>
      ) : (
        <div className="cot-linha">
          <input type="text" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} aria-label="Nome do cliente" />
          <input type="tel" placeholder="Celular com DDD" value={cel} onChange={(e) => setCel(e.target.value)} aria-label="Celular" style={{ maxWidth: "9rem" }} />
          <button type="button" onClick={cadastrar} disabled={ocupado}>{ocupado ? "…" : "Cadastrar"}</button>
        </div>
      )}
      {achados && achados.length > 0 && (
        <div className="cot-chips">
          {achados.map((c) => <button key={c.blingId} type="button" className="secundario" onClick={() => { setCliente(c); setAchados(null); setAviso(""); }}>{c.nome} · {c.celular || "sem celular"}</button>)}
        </div>
      )}
      <span className="pequeno">
        {aviso && <span className="aviso-texto">{aviso} </span>}
        <button type="button" className="link" onClick={() => { setNovo(!novo); setAviso(""); }}>{novo ? "procurar cadastro" : "cadastro rápido (nome + celular)"}</button>
      </span>
    </div>
  );
}

/** Vendedor, pedido de venda no Bling e envio pelo Kommo: sempre com prévia e Confirmar. */
export function Fechamento({ itens, cliente, codigo, vendedor, setVendedor, pedido, setPedido, total, antes }: {
  itens: ItemCotacao[]; cliente: ClienteCotacao | null; codigo: string; vendedor: number | null; setVendedor: (v: number) => void;
  pedido: { id: number; numero: string } | null; setPedido: (p: { id: number; numero: string } | null) => void; total: number;
  /** Salva o que faltava antes de gravar o pedido; false = não salvou, e o pedido espera. */
  antes?: () => Promise<boolean>;
}) {
  const [previaP, setPreviaP] = useState<PreviaPedido | null>(null);
  const [erroP, setErroP] = useState("");
  const [previaK, setPreviaK] = useState<PreviaKommo | null>(null);
  const [resK, setResK] = useState<ResultadoKommo | null>(null);
  const [ocupado, iniciar] = useTransition();
  const locais = bloqueiosPedido(itens, cliente, vendedor);
  const abrirPrevia = () => iniciar(async () => { setErroP(""); setPreviaP(await previaPedido(itens, cliente, vendedor ?? 0)); });
  const confirmar = () => iniciar(async () => {
    if (antes && !(await antes())) return setErroP("A venda não foi salva. Resolva isso antes de gravar o pedido.");
    const r = await lancarPedido(itens, cliente, vendedor ?? 0, codigo);
    if (r.ok) { setPedido({ id: r.id, numero: r.numero }); setPreviaP(null); setErroP(r.jaExistia ? "Esta cotação já tinha virado pedido: mostrei o que existe (nada duplicado)." : ""); }
    else setErroP(r.erro);
  });
  const abrirKommo = () => iniciar(async () => { setResK(null); setPreviaK(await previaKommo(itens, cliente)); });
  const enviar = (reenviar: boolean) => iniciar(async () => {
    if (!previaK) return;
    const r = await enviarKommo(itens, cliente, codigo, previaK.quando, previaK.texto, reenviar);
    setResK(r);
    if (r.ok) setPreviaK(null);
  });
  return (
    <div className="cot-fechar" data-teste="fechamento">
      <div className="cot-botoes">
        <span className="pequeno">Vendedor:</span>
        <span className="cot-tipos">
          {VENDEDORES_BLING.map((v) => <button key={v.id} type="button" className={vendedor === v.id ? "on" : ""} onClick={() => setVendedor(v.id)}>{v.curto}</button>)}
        </span>
      </div>
      {pedido ? (
        <p className="ok-texto pequeno" data-teste="pedido-gravado">
          ✓ Pedido de venda nº {pedido.numero || pedido.id} no Bling (Em aberto).{" "}
          <a href={`https://www.bling.com.br/vendas.php#edit/${pedido.id}`} target="_blank" rel="noreferrer">Abrir no Bling</a>
        </p>
      ) : !previaP ? (
        <button type="button" onClick={abrirPrevia} disabled={ocupado || !codigo} title={locais.join(" ")}>Lançar pedido de venda…</button>
      ) : (
        <div className="cot-previa" data-teste="previa-pedido">
          <strong>Prévia do pedido de venda</strong>
          <span className="pequeno">Cliente: {previaP.cliente || "–"} · Vendedor: {previaP.vendedor || "–"}</span>
          <span className="pequeno">{previaP.linhas} item(ns) · total {dinheiro(total)} · situação Em aberto · obs. interna “COTAÇÃO RÁPIDA {codigo}”</span>
          {previaP.avisos.length > 0 && <ul className="aviso-texto pequeno" data-teste="aviso-sacola">{previaP.avisos.map((b) => <li key={b}>{b}</li>)}</ul>}
          {previaP.bloqueios.length > 0 && <ul className="aviso-texto pequeno">{previaP.bloqueios.map((b) => <li key={b}>{b}</li>)}</ul>}
          <div className="cot-botoes">
            <button type="button" onClick={confirmar} disabled={ocupado || previaP.bloqueios.length > 0}>{ocupado ? "Gravando…" : "Confirmar e gravar no Bling"}</button>
            <button type="button" className="secundario" onClick={() => setPreviaP(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {erroP && <p className="aviso-texto pequeno">{erroP}</p>}

      {!previaK ? (
        <button type="button" className="secundario" onClick={abrirKommo} disabled={ocupado || !codigo}>Enviar pelo Kommo…</button>
      ) : (
        <div className="cot-previa" data-teste="previa-kommo">
          <strong>Prévia do envio pelo Kommo</strong>
          <span className="pequeno">Para: {previaK.para || "–"} {previaK.celular && `· ${previaK.celular}`}</span>
          <pre className="cot-texto">{previaK.texto}</pre>
          {previaK.bloqueio && <p className="aviso-texto pequeno">{previaK.bloqueio}</p>}
          <div className="cot-botoes">
            <button type="button" onClick={() => enviar(false)} disabled={ocupado || Boolean(previaK.bloqueio)}>{ocupado ? "Enviando…" : "Enviar agora"}</button>
            {resK && !resK.ok && resK.passos.some((p) => p.detalhe.includes("Enviar de novo")) && (
              <button type="button" className="secundario" onClick={() => enviar(true)} disabled={ocupado}>Enviar de novo</button>
            )}
            <button type="button" className="secundario" onClick={() => setPreviaK(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {resK && (
        <div className="pequeno" data-teste="resultado-kommo">
          {resK.passos.map((p) => <div key={p.nome} className={p.ok ? "ok-texto" : "aviso-texto"}>{p.ok ? "✓" : "✕"} {p.nome}: {p.detalhe}</div>)}
          {resK.linkLead && <a href={resK.linkLead} target="_blank" rel="noreferrer">Abrir o lead no Kommo</a>}
        </div>
      )}
      <p className="suave pequeno">Nada é gravado nem enviado sem o seu Confirmar. Cotação {codigo || "…"}.</p>
    </div>
  );
}
