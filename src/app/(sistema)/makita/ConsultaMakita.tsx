"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buscarMakita, conferirMakita, detalheNoBling, saldosNoBling, type LinhaConferida, type LinhaMakita } from "./acoes";
import type { DetalheBling, SaldoBling } from "@/lib/makita-bling";
import { modelosJuntos } from "@/lib/busca-maquina";
import { chaveCodigo, conteudoDoKit, dinheiro, diasDesde, lerListaColada, listaDaPlanilha, situacaoDaLinha, type LinhaLista, type Situacao } from "@/lib/makita";
import EstoqueLivre, { useReservas } from "@/componentes/EstoqueLivre";
import PecaInventariada from "@/componentes/PecaInventariada";
import { livre, textoReservas } from "@/lib/reservas";
import { lerPlanilha } from "@/lib/planilha-leitor";
import { baixarXlsx } from "@/lib/planilha-escrever";

const TIPO: Record<string, string> = { MAQ: "Máquina", ACE: "Acessório", PEC: "Peça" };
const MOSTRAR = 80;
const EXEMPLOS = ["DHP484", "rotor GA4530", "650710-5", "martelete", "carcaça", "esmerilhadeira 220V"];
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Manaus" });
const qtd = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

type Bling = Record<string, SaldoBling | null>;
type LinhaLote = LinhaLista & { item: LinhaConferida | null; bling: number | null; sit: { s: Situacao; texto: string } };

function rotuloAVista(d: number | null) {
  return d ? `à vista antecipado (${String(d).replace(".", ",")}% de desconto)` : "à vista antecipado";
}

export default function ConsultaMakita({ dataEstoque, blingLigado }: { dataEstoque: string | null; blingLigado: boolean }) {
  const [modo, setModo] = useState<"um" | "lote">("um");
  const [q, setQ] = useState("");
  const [fam, setFam] = useState("");
  const [soEst, setSoEst] = useState(false);
  const [soDiv, setSoDiv] = useState(false);
  const [linhas, setLinhas] = useState<LinhaMakita[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  const [outros, setOutros] = useState(0);
  const [mostrar, setMostrar] = useState(MOSTRAR);
  const [bling, setBling] = useState<Bling>({});
  const [blingErro, setBlingErro] = useState(blingLigado ? "" : "Bling não ligado neste ambiente.");
  const [sel, setSel] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<{ codigo: string; d?: DetalheBling | null; erro?: string } | null>(null);
  const [aviso, setAviso] = useState("");
  const seq = useRef(0);
  const lidos = useRef(new Set<string>());
  const entrada = useRef<HTMLInputElement>(null);

  const toast = useCallback((t: string) => {
    setAviso(t);
    window.setTimeout(() => setAviso((a) => (a === t ? "" : a)), 3200);
  }, []);

  // Saldo do Bling dos itens que aparecem (só os que ainda não foram lidos).
  const lerBling = useCallback(async (codigos: string[]) => {
    if (!blingLigado || codigos.length === 0) return;
    const r = await saldosNoBling(codigos);
    if (r.erro) { setBlingErro(r.erro); codigos.forEach((c) => lidos.current.delete(chaveCodigo(c))); return; }
    setBlingErro("");
    setBling((b) => ({ ...b, ...r.saldos }));
  }, [blingLigado]);

  // Busca (espera o atendente parar de digitar).
  useEffect(() => {
    const texto = q.trim();
    const meu = ++seq.current;
    if (texto.length < 2) return;
    const t = window.setTimeout(async () => {
      setBuscando(true);
      const r = await buscarMakita(texto, fam);
      if (meu !== seq.current) return;
      setBuscando(false);
      setMostrar(MOSTRAR);
      if (r.erro) { setErro(r.erro); setLinhas([]); return; }
      setErro("");
      const ls = r.linhas ?? [];
      setLinhas(ls);
      setOutros(0);
      if (!ls.length && fam) {
        const o = await buscarMakita(texto, "");
        if (meu === seq.current) setOutros(o.linhas?.length ? o.linhas[0].total : 0);
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [q, fam]);

  const saldoBl = useCallback((codigo: string): number | null | undefined => {
    const k = chaveCodigo(codigo);
    if (!(k in bling)) return undefined; // ainda não lido
    return bling[k] ? bling[k]!.saldo : null; // null = não cadastrado no Bling
  }, [bling]);
  const diverge = useCallback((l: { codigo: string; mk_saldo: number }) => {
    const b = saldoBl(l.codigo);
    return b !== undefined && (b ?? 0) !== l.mk_saldo;
  }, [saldoBl]);

  const { mapa: reservas } = useReservas();
  const livreBl = useCallback((codigo: string) => livre(saldoBl(codigo) ?? 0, reservas[chaveCodigo(codigo)]), [saldoBl, reservas]);

  const ativo = q.trim().length >= 2;
  const filtradas = useMemo(
    () => (ativo ? linhas : []).filter((l) => (!fam || l.fam === fam) && (!soEst || l.mk_saldo > 0 || livreBl(l.codigo) > 0) && (!soDiv || diverge(l))),
    [ativo, linhas, fam, soEst, soDiv, livreBl, diverge],
  );
  const visiveis = filtradas.slice(0, mostrar);

  const codigosVisiveis = visiveis.map((l) => l.codigo).join("|");
  useEffect(() => {
    const faltam = codigosVisiveis.split("|").filter((c) => c && !lidos.current.has(chaveCodigo(c)));
    if (!faltam.length) return;
    const t = window.setTimeout(() => {
      faltam.forEach((c) => lidos.current.add(chaveCodigo(c)));
      lerBling(faltam);
    }, 150);
    return () => window.clearTimeout(t);
  }, [codigosVisiveis, lerBling]);

  // Item escolhido: o 1º da lista, se o escolhido sumiu.
  const escolhido = sel && filtradas.some((l) => l.codigo === sel) ? sel : filtradas[0]?.codigo ?? null;

  useEffect(() => {
    if (!escolhido || !blingLigado) return;
    let vivo = true;
    const t = window.setTimeout(async () => {
      const r = await detalheNoBling(escolhido);
      if (vivo) setDetalhe({ codigo: escolhido, d: r.detalhe, erro: r.erro });
    }, 250);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [escolhido, blingLigado]);

  // Modelos buscados (para destacar em "Serve em").
  const modelos = useMemo(() => {
    const toks = modelosJuntos(q).split(/\s+/).map(chaveCodigo).filter((t) => t.length >= 4);
    const ms = new Set<string>();
    if (!toks.length) return ms;
    for (const l of ativo ? linhas : []) for (const m of l.aplicacao) if (toks.some((t) => chaveCodigo(m).startsWith(t))) ms.add(m);
    return ms;
  }, [q, linhas, ativo]);

  const Q = q.trim().toUpperCase();
  const titulo = fam === "MAQ" && Q ? `Configurações do ${Q}` : modelos.size > 0 && Q.length >= 4 ? `Itens do ${Q}` : "";
  const total = ativo && linhas.length ? linhas[0].total : 0;
  const nDiv = filtradas.filter(diverge).length;
  const item = filtradas.find((l) => l.codigo === escolhido) ?? null;

  function servem(l: LinhaMakita) {
    const hit = l.aplicacao.filter((m) => modelos.has(m));
    const resto = l.aplicacao.filter((m) => !modelos.has(m));
    const mostra = Math.max(4, hit.length);
    const lista = [...hit.map((m) => ({ m, h: true })), ...resto.slice(0, Math.max(0, 4 - hit.length)).map((m) => ({ m, h: false }))];
    const mais = l.aplicacao.length - mostra;
    return (
      <>
        {lista.map((x, i) => (
          <span key={x.m}>{i > 0 && ", "}{x.h ? <mark>{x.m}</mark> : x.m}</span>
        ))}
        {mais > 0 && ` +${mais}`}
      </>
    );
  }

  function linhasPlanilha() {
    return [
      ["Tipo", "Código", "Descrição", "Serve em", "Preço à vista antecipado", "Promoção à vista", "Saldo Bling", "Livre", "Sacolas", "Saldo Makita", "Local Makita", "Situação Makita"],
      ...filtradas.map((l) => {
        const b = saldoBl(l.codigo);
        return [TIPO[l.fam] ?? l.fam, l.codigo, l.descricao, l.aplicacao.join("/"), l.preco, l.preco_promo, b === undefined ? "" : b === null ? "não cadastrado" : b, b == null ? "" : livreBl(l.codigo), textoReservas(reservas[chaveCodigo(l.codigo)] ?? []), l.mk_saldo, l.mk_local, l.status];
      }),
    ];
  }
  function copiarLista() {
    const t = linhasPlanilha().map((l) => l.map((v) => (v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v))).join("\t")).join("\n");
    navigator.clipboard?.writeText(t).then(() => toast(`${filtradas.length} itens copiados. Cole no Excel.`), () => toast("Não deu para copiar aqui."));
  }
  function baixarLista() {
    const nome = (Q || "makita").replace(/[^A-Z0-9-]+/g, "_").slice(0, 40);
    baixarXlsx(linhasPlanilha(), `Makita_${nome}_${new Date().toISOString().slice(0, 10)}.xlsx`, Q || "Makita");
  }

  function irPara(texto: string, f = "") {
    setQ(texto);
    setFam(f);
    entrada.current?.scrollIntoView({ block: "nearest" });
  }

  const diasEst = dataEstoque ? diasDesde(dataEstoque) : null;

  return (
    <>
      <div className="mk-seg" role="tablist">
        <button type="button" role="tab" aria-selected={modo === "um"} className={modo === "um" ? "on" : ""} onClick={() => setModo("um")}>Buscar um item</button>
        <button type="button" role="tab" aria-selected={modo === "lote"} className={modo === "lote" ? "on" : ""} onClick={() => setModo("lote")} data-teste="modo-lote">Várias peças de uma vez</button>
      </div>

      <div hidden={modo !== "um"}>
        <section className="mk-busca">
          <div className="mk-campo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0b5cad" strokeWidth="2.5" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input
              ref={entrada}
              type="search"
              autoComplete="off"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Código, modelo, descrição ou part number (ex.: DHP484, rotor GA4530, 650710-5)"
              aria-label="Buscar"
              data-teste="busca-makita"
            />
          </div>
          {!q.trim() && (
            <div className="mk-linha">
              <span className="mk-lbl">Exemplos</span>
              {EXEMPLOS.map((s) => <button type="button" key={s} className="mk-chip sug" onClick={() => setQ(s)}>{s}</button>)}
            </div>
          )}
          <div className="mk-linha">
            <span className="mk-lbl">Mostrar</span>
            {[["", "Tudo"], ["MAQ", "Máquinas"], ["ACE", "Acessórios"], ["PEC", "Peças"]].map(([v, r]) => (
              <button type="button" key={v} className={`mk-chip${fam === v ? " on" : ""}`} aria-pressed={fam === v} onClick={() => setFam(v)} data-teste={`fam-${v || "tudo"}`}>{r}</button>
            ))}
            <span className="mk-sep" />
            <button type="button" className={`mk-chip${soEst ? " on" : ""}`} aria-pressed={soEst} onClick={() => setSoEst(!soEst)}>Só com estoque</button>
            <button type="button" className={`mk-chip${soDiv ? " on" : ""}`} aria-pressed={soDiv} onClick={() => setSoDiv(!soDiv)} disabled={!blingLigado}>Só divergências</button>
          </div>
        </section>

        <div className="mk-grid">
          <section className="mk-panel">
            {q.trim().length >= 2 && (
              <div className="mk-resumo" data-teste="resumo-makita">
                {titulo && <strong>{titulo} · </strong>}
                {buscando ? "Buscando…" : (
                  <>
                    <b>{filtradas.length}</b> ite{filtradas.length === 1 ? "m" : "ns"}
                    {total > linhas.length && ` (mostrando os ${linhas.length} mais parecidos de ${total})`}
                    {nDiv > 0 && <> · <span className="mk-warn">{nDiv} com saldo diferente</span></>}
                    {filtradas.length > 0 && (
                      <>
                        {" · "}<button type="button" className="mk-link" onClick={copiarLista}>Copiar lista</button>
                        {" · "}<button type="button" className="mk-link" onClick={baixarLista} data-teste="baixar-lista">Baixar planilha</button>
                      </>
                    )}
                  </>
                )}
                {blingErro && <div className="mk-nota-peq mk-warn">Bling: {blingErro}</div>}
              </div>
            )}
            {erro && <p className="mk-vazio" role="alert">{erro}</p>}
            <div className="mk-scroll">
              <table className="mk-tab">
                <thead>
                  <tr><th>Item</th><th className="r">À vista</th><th className="r bl">Bling</th><th className="r mk">Makita</th></tr>
                </thead>
                <tbody>
                  {q.trim().length < 2 && (
                    <tr><td colSpan={4} className="mk-vazio">Digite um código, modelo, descrição ou part number.</td></tr>
                  )}
                  {q.trim().length >= 2 && !buscando && !erro && filtradas.length === 0 && (
                    <tr><td colSpan={4} className="mk-vazio" data-teste="nada-encontrado">
                      {outros > 0 ? (
                        <>
                          {fam === "MAQ" && <>O {Q} não está na tabela de máquinas Makita (provavelmente fora de linha). </>}
                          Há <b>{outros}</b> outro{outros > 1 ? "s" : ""} ite{outros > 1 ? "ns" : "m"} para {Q}.
                          <br /><button type="button" className="mk-btn" style={{ marginTop: 10 }} onClick={() => setFam("")}>Ver peças e acessórios do {Q}</button>
                        </>
                      ) : linhas.length > 0 ? "Nenhum item com esse filtro." : "Nada encontrado. Tente só o modelo (ex.: DHP484) ou parte do código."}
                    </td></tr>
                  )}
                  {visiveis.map((l) => {
                    const b = saldoBl(l.codigo);
                    const div = diverge(l);
                    const kit = l.fam === "MAQ" ? conteudoDoKit(l.codigo, l.descricao) : null;
                    return (
                      <tr
                        key={l.codigo}
                        tabIndex={0}
                        className={`${div ? "div " : ""}${l.mk_saldo > 0 ? "" : "semmk "}${escolhido === l.codigo ? "sel" : ""}`}
                        onClick={() => setSel(l.codigo)}
                        onKeyDown={(e) => { if (e.key === "Enter") setSel(l.codigo); }}
                        data-teste="linha-makita"
                        data-codigo={l.codigo}
                      >
                        <td>
                          <span className={`mk-selo t-${l.fam}`}>{TIPO[l.fam] ?? "Item"}</span> <span className="mk-cod">{l.codigo}</span>
                          {l.status && l.status !== "Em linha" && <> <span className="mk-selo s-desc">{l.status}</span></>}
                          <div className="mk-desc">{l.descricao}</div>
                          {kit && <div className="mk-kit">{kit.texto}{kit.aConfirmar && <i>a confirmar</i>}</div>}
                          {l.fam !== "MAQ" && l.aplicacao.length > 0 && <div className="mk-apl">Serve em: {servem(l)}</div>}
                        </td>
                        <td className="r mk-money">
                          {l.preco !== null ? dinheiro(l.preco) : <span className="mk-q0">sem preço</span>}
                          {l.preco_promo !== null && <span className="mk-promo">promo {dinheiro(l.preco_promo)}</span>}
                        </td>
                        <td className="r">
                          {b === undefined ? <span className="mk-q0">…</span> : b === null ? <span className="mk-q0" title="Não cadastrado no Bling">—</span> : <span className={`mk-q${b ? "" : " mk-q0"}`}><EstoqueLivre codigo={l.codigo} saldo={b} /><PecaInventariada codigo={l.codigo} /></span>}
                        </td>
                        <td className="r">
                          <span className={`mk-q${l.mk_saldo ? "" : " mk-q0"}`}>{qtd(l.mk_saldo)}</span>
                          {l.mk_local && <span className="mk-loc">{l.mk_local}</span>}
                          {div && <><br /><span className="mk-dv">diferente</span></>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filtradas.length > mostrar && (
              <button type="button" className="mk-btn" style={{ marginTop: 10 }} onClick={() => setMostrar(mostrar + MOSTRAR)}>Mostrar mais {Math.min(MOSTRAR, filtradas.length - mostrar)}</button>
            )}
          </section>

          <aside className="mk-panel mk-det" aria-live="polite" data-teste="detalhe-makita">
            {!item ? (
              <div className="mk-vazio">Toque num item para ver preço, estoque nos dois lugares e onde mais a peça serve.</div>
            ) : (
              <Detalhe
                item={item}
                saldoLista={saldoBl(item.codigo)}
                detalhe={detalhe?.codigo === item.codigo ? detalhe : null}
                blingLigado={blingLigado}
                dataEstoque={dataEstoque}
                diasEst={diasEst}
                modelos={modelos}
                irPara={irPara}
                toast={toast}
              />
            )}
          </aside>
        </div>
      </div>

      {modo === "lote" && <Lote blingLigado={blingLigado} toast={toast} />}

      <p className="mk-nota">
        Preço = <b>à vista antecipado</b> da tabela Makita (com impostos): 4% de desconto em máquinas e acessórios; a tabela de peças só traz 2,5%.
        Saldo Bling = agora, direto do Bling. Saldo Makita = planilha{dataEstoque ? ` de ${dataCurta(dataEstoque)}` : ""}. Linha em vermelho leve = não tem na Makita.
      </p>
      {aviso && <div className="mk-toast" role="status">{aviso}</div>}
    </>
  );
}

function Detalhe({ item: x, saldoLista, detalhe, blingLigado, dataEstoque, diasEst, modelos, irPara, toast }: {
  item: LinhaMakita;
  saldoLista: number | null | undefined;
  detalhe: { d?: DetalheBling | null; erro?: string } | null;
  blingLigado: boolean;
  dataEstoque: string | null;
  diasEst: number | null;
  modelos: Set<string>;
  irPara: (t: string, f?: string) => void;
  toast: (t: string) => void;
}) {
  const kit = x.fam === "MAQ" ? conteudoDoKit(x.codigo, x.descricao) : null;
  const d = detalhe?.d;
  const bl = d ? d.saldo : d === null ? null : saldoLista;
  const lido = bl !== undefined;
  const div = lido && (bl ?? 0) !== x.mk_saldo;
  const aps = [...x.aplicacao].sort((a, b) => Number(modelos.has(b)) - Number(modelos.has(a)));
  return (
    <>
      <span className={`mk-selo t-${x.fam}`}>{TIPO[x.fam] ?? "Item"}</span>
      {x.status && x.status !== "Em linha" && <> <span className="mk-selo s-desc">{x.status}</span></>}
      <h2>{x.descricao || x.codigo}</h2>
      <div className="mk-cd">Código Makita {x.codigo}{x.grupo ? ` · ${x.grupo}` : ""}</div>
      {kit && (
        <div className="mk-kit grande"><b>Configuração:</b> {kit.texto}{kit.aConfirmar && <i>legenda do código, a confirmar</i>}</div>
      )}
      <div className="mk-preco">
        {x.preco !== null ? <b data-teste="preco-detalhe">{dinheiro(x.preco)}</b> : <b className="mk-q0">sem preço</b>}
        <span>{x.preco !== null ? `${rotuloAVista(x.desconto_avista)} · com impostos` : "item só na planilha de estoque"}</span>
      </div>
      {x.preco_promo !== null && (
        <div className="mk-promo-box">Em promoção Makita ({qtd(x.desc_promo ?? 0)}% promo): <b>{dinheiro(x.preco_promo)}</b> à vista</div>
      )}
      {x.preco !== null && (
        <div className="mk-fis">
          <span>IPI {qtd(x.ipi ?? 0)}%</span>
          <span>ST {x.st ? `${qtd(x.st)}%` : "não"}</span>
          {x.ncm && <span>NCM {x.ncm}</span>}
          <span>tabela {x.tabela === "pecas" ? "Peças" : "Máquinas e acessórios"}</span>
        </div>
      )}
      <div className="mk-est">
        <div className="mk-box" style={{ "--c": "var(--marca)" } as React.CSSProperties}>
          <h4>Saldo no Bling</h4>
          {!blingLigado ? (
            <div className="mk-o">Bling não ligado aqui.</div>
          ) : detalhe?.erro ? (
            <div className="mk-o mk-warn">{detalhe.erro}</div>
          ) : bl === undefined ? (
            <div className="mk-o">Lendo o Bling…</div>
          ) : bl === null ? (
            <><div className="mk-n mk-q0">—</div><div className="mk-o">Não cadastrado no Bling.</div></>
          ) : (
            <>
              <div className="mk-n" data-teste="saldo-bling"><EstoqueLivre codigo={x.codigo} saldo={bl} /></div>
              <PecaInventariada codigo={x.codigo} />
              <div className="mk-o">
                Local: <b>{d?.localizacao || (d ? "sem localização" : "…")}</b>
                {d && d.depositos.length > 1 && <>{d.depositos.map((dp) => <span key={dp.nome} className="mk-dep">{dp.nome}: <b>{qtd(dp.virtual)}</b></span>)}</>}
                {d && d.depositos.length === 1 && <> · {d.depositos[0].nome}</>}
                <br />Origem: Bling, agora
              </div>
            </>
          )}
        </div>
        <div className="mk-box" style={{ "--c": "var(--makita)" } as React.CSSProperties}>
          <h4>Saldo Makita</h4>
          <div className={`mk-n${x.mk_saldo ? "" : " mk-q0"}`} data-teste="saldo-makita">{qtd(x.mk_saldo)}</div>
          <div className="mk-o">
            Local: <b>{x.mk_local || "não consta"}</b>{x.mk_armazem && <> · armazém <b>{x.mk_armazem}</b></>}
            <br />Origem: planilha{dataEstoque ? ` de ${dataCurta(dataEstoque)}` : ""}{diasEst ? ` (${diasEst}d)` : ""}
          </div>
        </div>
      </div>
      {lido && (div ? (
        <div className="mk-alerta"><b>Saldo diferente:</b> Bling {qtd(bl ?? 0)}, planilha Makita {qtd(x.mk_saldo)} (diferença de {qtd(Math.abs((bl ?? 0) - x.mk_saldo))}). Confira nos dois locais antes de prometer ao cliente.</div>
      ) : (bl ?? 0) > 0 ? (
        <div className="mk-ok">Bling e planilha Makita batem.</div>
      ) : (
        <div className="mk-alerta">Sem estoque nos dois. Precisa pedir à Makita.</div>
      ))}
      {x.fam !== "MAQ" && aps.length > 0 && (
        <>
          <div className="mk-sec">Serve em {aps.length} modelo{aps.length > 1 ? "s" : ""} · toque para buscar</div>
          <div className="mk-aps">
            {aps.map((m) => <button type="button" key={m} className={`mk-ap${modelos.has(m) ? " hit" : ""}`} onClick={() => irPara(m)}>{m}</button>)}
          </div>
          {x.aplicacao.join("/").length >= 245 && <div className="mk-nota-peq">A Makita corta esta lista em 250 letras: pode servir em mais modelos.</div>}
        </>
      )}
      <div className="mk-acoes">
        <button type="button" className="mk-btn" onClick={() => navigator.clipboard?.writeText(x.codigo).then(() => toast(`Código ${x.codigo} copiado`), () => toast("Não deu para copiar aqui."))}>Copiar código</button>
        {x.fam === "MAQ" && x.modelo && <button type="button" className="mk-btn" onClick={() => irPara(x.modelo, "MAQ")}>Todas as configurações do {x.modelo}</button>}
        {x.fam === "MAQ" && x.modelo && <button type="button" className="mk-btn" onClick={() => irPara(x.modelo, "PEC")}>Peças do {x.modelo}</button>}
      </div>
    </>
  );
}

function Lote({ blingLigado, toast }: { blingLigado: boolean; toast: (t: string) => void }) {
  const [texto, setTexto] = useState("");
  const [res, setRes] = useState<LinhaLote[] | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [erro, setErro] = useState("");
  const [blingErro, setBlingErro] = useState("");
  const { mapa: reservas } = useReservas();

  async function conferir(lista?: LinhaLista[]) {
    const ls = (lista ?? lerListaColada(texto)).slice(0, 300);
    setErro("");
    if (!ls.length) { setRes([]); return; }
    setTrabalhando(true);
    const r = await conferirMakita(ls.map((l) => l.codigo));
    if (r.erro) { setErro(r.erro); setTrabalhando(false); return; }
    const porChave = new Map((r.linhas ?? []).map((x) => [x.chave, x]));
    let saldos: Record<string, SaldoBling | null> = {};
    let leuBling = false;
    if (blingLigado) {
      const achados = ls.filter((l) => porChave.has(chaveCodigo(l.codigo))).map((l) => porChave.get(chaveCodigo(l.codigo))!.codigo);
      const b = achados.length ? await saldosNoBling(achados) : { saldos: {} };
      if (b.erro) setBlingErro(b.erro); else { setBlingErro(""); leuBling = true; }
      saldos = b.saldos ?? {};
    }
    setRes(ls.map((l) => {
      const k = chaveCodigo(l.codigo);
      const item = porChave.get(k) ?? null;
      const sb = saldos[k];
      const bl = leuBling && k in saldos ? (sb ? sb.saldo : 0) : null;
      return { ...l, item, bling: bl, sit: situacaoDaLinha(Boolean(item), l.quantidade, bl, item?.mk_saldo ?? 0, bl === null ? null : livre(bl, reservas[k])) };
    }));
    setTrabalhando(false);
  }

  async function arquivo(f: File | undefined) {
    if (!f) return;
    setErro("");
    try {
      let lista: LinhaLista[];
      if (/\.(csv|txt)$/i.test(f.name)) lista = lerListaColada(await f.text());
      else lista = listaDaPlanilha(lerPlanilha(new Uint8Array(await f.arrayBuffer())));
      if (!lista.length) throw new Error("Não achei códigos no arquivo.");
      setTexto(lista.map((l) => `${l.codigo} ${l.quantidade}`).join("\n"));
      await conferir(lista);
      toast(`${lista.length} linha(s) lida(s) de "${f.name}".`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
    }
  }

  const ach = (res ?? []).filter((l) => l.item);
  const totalLista = ach.reduce((s, l) => s + (l.item!.preco ?? 0) * l.quantidade, 0);
  const n = (k: Situacao) => (res ?? []).filter((l) => l.sit.s === k).length;

  function tabela() {
    return [
      ["Código", "Descrição", "Qtd", "Preço à vista", "Total", "Saldo Bling", "Sacolas", "Saldo Makita", "Local Makita", "Situação"],
      ...(res ?? []).map((l) => [
        l.item?.codigo ?? l.codigo, l.item?.descricao ?? "", l.quantidade, l.item?.preco ?? null,
        l.item?.preco != null ? Math.round(l.item.preco * l.quantidade * 100) / 100 : null,
        l.bling, textoReservas(reservas[chaveCodigo(l.item?.codigo ?? l.codigo)] ?? []), l.item ? l.item.mk_saldo : null, l.item?.mk_local ?? "", l.sit.texto,
      ]),
    ];
  }
  function copiar() {
    const t = tabela().map((l) => l.map((v) => (v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v))).join("\t")).join("\n");
    navigator.clipboard?.writeText(t).then(() => toast("Resultado copiado. Cole no Excel ou no orçamento."), () => toast("Não deu para copiar aqui."));
  }

  return (
    <section className="mk-lote">
      <div className="mk-panel">
        <h3 className="mk-h3">Cole os códigos</h3>
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} aria-label="Lista de códigos" data-teste="lista-codigos" placeholder={"650710-5 2\n517648-6\nDHP484Z 1"} />
        <div className="mk-dica">Um código por linha. A quantidade é opcional, depois de um espaço (ex.: 650710-5 2). Também dá para colar direto do Excel. Até 300 linhas.</div>
        <div className="mk-linha">
          <button type="button" className="mk-btn pri" onClick={() => conferir()} disabled={trabalhando} data-teste="conferir-lista">{trabalhando ? "Conferindo…" : "Conferir lista"}</button>
          <label className="mk-btn">Enviar planilha<input type="file" accept=".xlsx,.xlsb,.csv,.txt" hidden onChange={(e) => { arquivo(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <button type="button" className="mk-btn" onClick={() => { setTexto(""); setRes(null); }}>Limpar</button>
        </div>
        {erro && <p className="mk-warn" role="alert">{erro}</p>}
      </div>
      <div className="mk-panel">
        {res === null ? (
          <div className="mk-vazio">Cole a lista ao lado (ou envie a planilha) e toque em Conferir lista.</div>
        ) : (
          <>
            <div className="mk-tot" data-teste="totais-lote">
              <div><small>Itens</small><b>{res.length}</b></div>
              <div><small>Total à vista</small><b>{dinheiro(totalLista)}</b></div>
              <div><small>Têm</small><b className="mk-okc">{n("tem")}</b></div>
              <div><small>Faltam</small><b className="mk-bad">{n("falta") + n("sem")}</b></div>
              <div><small>Saldo diferente</small><b className="mk-warn">{n("diferente")}</b></div>
              <div><small>Não encontrados</small><b>{n("nao")}</b></div>
            </div>
            {blingErro && <div className="mk-nota-peq mk-warn">Bling: {blingErro}</div>}
            <div className="mk-scroll">
              <table className="mk-tab">
                <thead><tr><th>Item</th><th className="r">Qtd</th><th className="r">À vista</th><th className="r">Total</th><th className="r bl">Bling</th><th className="r mk">Makita</th><th>Situação</th></tr></thead>
                <tbody>
                  {res.map((l, i) => l.item ? (
                    <tr key={i} className={`${l.sit.s === "diferente" ? "div " : ""}${l.item.mk_saldo ? "" : "semmk"}`} data-teste="linha-lote">
                      <td><span className="mk-cod">{l.item.codigo}</span><div className="mk-desc">{l.item.descricao}</div></td>
                      <td className="r mk-q">{l.quantidade}</td>
                      <td className="r mk-money">{l.item.preco !== null ? dinheiro(l.item.preco) : "—"}</td>
                      <td className="r mk-money">{l.item.preco !== null ? dinheiro(l.item.preco * l.quantidade) : "—"}</td>
                      <td className="r">{l.bling === null ? <span className="mk-q0">—</span> : <span className={`mk-q${l.bling ? "" : " mk-q0"}`}><EstoqueLivre codigo={l.item.codigo} saldo={l.bling} /><PecaInventariada codigo={l.item.codigo} /></span>}</td>
                      <td className="r"><span className={`mk-q${l.item.mk_saldo ? "" : " mk-q0"}`}>{qtd(l.item.mk_saldo)}</span>{l.item.mk_local && <span className="mk-loc">{l.item.mk_local}</span>}</td>
                      <td><span className={`mk-sit ${l.sit.s}`}>{l.sit.texto}</span></td>
                    </tr>
                  ) : (
                    <tr key={i} className="semmk" data-teste="linha-lote">
                      <td><span className="mk-cod">{l.codigo}</span><div className="mk-apl">Código não está nas tabelas Makita</div></td>
                      <td className="r">{l.quantidade}</td><td /><td /><td /><td />
                      <td><span className="mk-sit nao">Não encontrado</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mk-acoes">
              <button type="button" className="mk-btn" onClick={copiar}>Copiar resultado</button>
              <button type="button" className="mk-btn" onClick={() => baixarXlsx(tabela(), `Makita_lista_${new Date().toISOString().slice(0, 10)}.xlsx`, "Lista")}>Baixar planilha</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
