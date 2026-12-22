"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { VistaExplodida, type ControleVista } from "@/componentes/BibliotecaTecnica";
import { chavePeca } from "@/componentes/ListaRapida";
import type { PecaTela } from "@/app/(sistema)/biblioteca/acoes";
import {
  TIPOS, dinheiro, incluir, lerValor, margem, margemAlvo, precoItem, precoTabela, textoWhatsApp, totais,
  type ItemCotacao, type Tipo,
} from "@/lib/cotacao";
import { buscarItens, dadosDaVista, itensPorCodigo, locaisNoEstoque, maquinasNaBiblioteca, type MaquinaBiblioteca } from "./acoes";

// Cotação rápida (modelo v7 aprovado por Marcus em 21/12/2026). Uma tela só:
// três campos em cima (máquina → vista explodida; busca de máquinas e
// acessórios no Bling e na planilha Makita; códigos direto), resultado ou
// vista no meio e a lista da cotação à direita, com quantidade e preço
// editáveis e a margem de cada item e do pedido. Só consulta.

const GUARDA = "bshCotacaoRapida";
const SELO_TEXTO = { bling: "Bling", estimado: "estimado", negociado: "negociado", sem: "sem preço" } as const;
const pct = (v: number | null) => (v === null ? "–" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`);
const saldo = (v: number | null) => (v === null ? "–" : v.toLocaleString("pt-BR"));

export default function Cotacao({ blingLigado }: { blingLigado: boolean }) {
  const [itens, setItens] = useState<ItemCotacao[]>([]);
  const [cliente, setCliente] = useState("");
  const carregou = useRef(false);
  // A cotação sobrevive a recarregar a página (fica só neste navegador).
  useEffect(() => {
    // Lida depois da 1ª pintura (o servidor não tem a guarda do navegador).
    const t = setTimeout(() => {
      try {
        const g = JSON.parse(localStorage.getItem(GUARDA) ?? "null");
        if (g && Array.isArray(g.itens)) { setItens(g.itens); setCliente(String(g.cliente ?? "")); }
      } catch { /* guarda estragada: começa vazia */ }
      carregou.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (carregou.current) localStorage.setItem(GUARDA, JSON.stringify({ itens, cliente }));
  }, [itens, cliente]);

  // Localização no estoque (Marcus, 22/12): lida no Bling quando o item entra na lista.
  const pedindoLocal = useRef(new Set<number>());
  useEffect(() => {
    const ids = itens.filter((i) => i.idBling && i.localizacao === undefined && !pedindoLocal.current.has(i.idBling)).map((i) => i.idBling!);
    if (!ids.length) return;
    ids.forEach((id) => pedindoLocal.current.add(id));
    locaisNoEstoque(ids)
      .then((r) => setItens((l) => l.map((i) => (i.idBling && i.idBling in r.locais ? { ...i, localizacao: r.locais[i.idBling] } : i))))
      .catch(() => {})
      .finally(() => ids.forEach((id) => pedindoLocal.current.delete(id)));
  }, [itens]);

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
          marca: v.fabricante === "Makita" ? "Makita" : "Bosch", tipo: "Peça", origem: `${v.modelo} ${v.tensao.replace(/V$/, " V")}`,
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
          <span className="ref-preco"> · loja {saldo(i.saldoBling)}{i.marca === "Makita" ? ` · Makita ${saldo(i.saldoMakita)}` : ""}</span>
        </span>
      );
    },
    dica: (p: PecaTela) => {
      const i = precosVista?.[chavePeca(p)];
      if (!i) return precosVista ? "sem preço" : "lendo preço…";
      const t = precoTabela(i);
      return `${t.valor === null ? "sem preço" : `${dinheiro(t.valor)} (${SELO_TEXTO[t.selo]})`} · estoque loja ${saldo(i.saldoBling)}`;
    },
  };

  const mudar = (chave: string, f: (i: ItemCotacao) => ItemCotacao) => setItens((l) => l.map((i) => (i.chave === chave ? f(i) : i)));
  const t = totais(itens);
  const [copiado, setCopiado] = useState("");
  const copiar = async () => {
    try { await navigator.clipboard.writeText(textoWhatsApp(itens, new Date(), cliente.trim() || null)); setCopiado("Copiado! Cole no WhatsApp."); }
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
            {itens.length > 0 && (
              <button type="button" className="secundario mini" onClick={() => { if (window.confirm("Começar uma cotação nova? A lista atual sai da tela.")) { setItens([]); setCliente(""); } }}>
                Nova
              </button>
            )}
          </div>
          <input type="text" placeholder="Cliente (opcional, só para o texto)" value={cliente} onChange={(e) => setCliente(e.target.value)} aria-label="Cliente" />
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
              </div>
              <p className="suave pequeno">Só consulta: nada é gravado no Bling. Lançar como pedido de venda vem no próximo pedaço.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function LinhaItem({ item: i, mudar, tirar }: { item: ItemCotacao; mudar: (f: (i: ItemCotacao) => ItemCotacao) => void; tirar: () => void }) {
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
        <span className="suave">loja {saldo(i.saldoBling)}{i.marca === "Makita" ? ` · Makita ${saldo(i.saldoMakita)}` : ""}</span>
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

function Resultados({ resultado, naLista, por }: { resultado: { itens: ItemCotacao[]; aviso?: string; texto: string }; naLista: Set<string>; por: (i: ItemCotacao) => void }) {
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
                  <td className="num">{saldo(i.saldoBling)}</td>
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
