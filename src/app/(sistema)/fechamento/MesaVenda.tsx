"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { dinheiro, incluir, totais, type ItemCotacao } from "@/lib/cotacao";
import { atualizarItens, conferirPerda, conferirRetorno, MOTIVOS_PERDA, SEGURA, type Venda } from "@/lib/fechamento-vendas";
import { diasSugeridos } from "@/lib/painel-contatos";
import { diaBr, somarDias } from "@/lib/painel-filtros";
import { buscarItens, itensPorCodigo } from "../cotacao/acoes";
import { BlocoCliente, Fechamento as PedidoEEnvio, LinhaItem, Resultados, useLocais } from "../cotacao/Cotacao";
import { Janela } from "../painel/Contatos";
import { CabConversa, ComConversa, PainelConversa } from "./Conversa";
import { abrirVenda, combinarRetorno, novaVenda, perderVenda, reabrirVenda, salvarVenda, type RespostaVenda } from "./vendas-acoes";

type Achados = { itens: ItemCotacao[]; aviso?: string; texto: string };
/** Uma venda em andamento: produtos com margem, cliente, retorno combinado e o pedido no Bling pela prévia de sempre.
 *  Com `inicial.id` 0 ela ainda não existe no banco: nasce no primeiro produto ou cliente. */
export function MesaVenda({ inicial, hoje, feriados, mudou, fechar }: { inicial: Venda; hoje: string; feriados: ReadonlySet<string>; mudou: (v: Venda) => void; fechar: () => void }) {
  const router = useRouter();
  const [v, setV] = useState(inicial), [itens, setItens] = useState(inicial.itens), [cliente, setCliente] = useState(inicial.cliente), [vendedor, setVendedor] = useState(inicial.vendedor);
  const [estado, setEstado] = useState<"" | "salvando" | "salvo">(""), [erro, setErro] = useState(""), [janela, setJanela] = useState<"" | "retorno" | "perda">("");
  const [busca, setBusca] = useState(""), [achados, setAchados] = useState<Achados | null>(null), [buscando, setBuscando] = useState(false);
  const aberta = v.situacao === "aberta";
  useLocais(itens, setItens);

  // Salva sozinho, um pedido por vez: o próximo só sai com a versão que o anterior devolveu.
  const id = useRef(inicial.id), versao = useRef(inicial.versao), fila = useRef<Promise<boolean>>(Promise.resolve(true)), sujo = useRef(false), travou = useRef(false);
  const [conflito, setConflito] = useState(false);
  const atual = useRef({ cliente, vendedor, itens });
  useEffect(() => { atual.current = { cliente, vendedor, itens }; });
  const salvar = useCallback((): Promise<boolean> => {
    fila.current = fila.current.then(async () => {
      if (!sujo.current) return !travou.current;
      if (travou.current) return false;
      const d = atual.current;
      if (!id.current && !d.cliente && !d.itens.length) { sujo.current = false; return true; }
      sujo.current = false; setEstado("salvando");
      const r: RespostaVenda = await (id.current ? salvarVenda(id.current, versao.current, d) : novaVenda(d, inicial.codigo)).catch(() => ({ ok: false, erro: "Sem conexão. A venda ainda não foi salva." }));
      if (r.ok) { id.current = r.venda.id; versao.current = r.venda.versao; setV(r.venda); mudou(r.venda); setErro(""); setEstado(sujo.current ? "salvando" : "salvo"); return true; }
      travou.current = r.erro.includes("outra tela"); sujo.current = !travou.current; setConflito(travou.current); setErro(r.erro); setEstado("");
      return false;
    });
    return fila.current;
  }, [inicial.codigo, mudou]);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mexeu = useCallback(() => { sujo.current = true; clearTimeout(relogio.current); relogio.current = setTimeout(() => void salvar(), 700); }, [salvar]);
  // Trocar de venda ou sair da tela não perde o que faltava salvar.
  useEffect(() => () => { clearTimeout(relogio.current); if (sujo.current) void salvar(); }, [salvar]);
  useEffect(() => {
    const segurar = (e: BeforeUnloadEvent) => { if (sujo.current) e.preventDefault(); };
    window.addEventListener("beforeunload", segurar);
    return () => window.removeEventListener("beforeunload", segurar);
  }, []);
  const mudarItens = (f: (l: ItemCotacao[]) => ItemCotacao[]) => { setItens(f); mexeu(); };

  const procurar = async () => {
    const q = busca.trim();
    if (q.length < 2 || buscando) return;
    setBuscando(true);
    // Código inteiro (com número e sem espaço) entra direto; nome abre a lista para escolher.
    try {
      const direto = /^\S*\d\S*$/.test(q) && q.replace(/\W/g, "").length >= 6 ? await itensPorCodigo(q) : null;
      if (direto?.itens.length === 1) { mudarItens((l) => incluir(l, direto.itens[0])); setBusca(""); setAchados(null); }
      else setAchados({ ...(await buscarItens(q)), texto: q });
    } catch { setAchados({ itens: [], aviso: "Não consegui buscar agora.", texto: q }); }
    setBuscando(false);
  };
  const [atualizando, setAtualizando] = useState("");
  const atualizar = async () => {
    setAtualizando("Lendo…");
    const r = await itensPorCodigo(itens.map((i) => i.codigo).join("\n")).catch(() => null);
    if (r) mudarItens((l) => atualizarItens(l, r.itens));
    setAtualizando(r ? r.aviso ?? "Preço e estoque de agora." : "Não consegui ler agora.");
  };

  const t = totais(itens), feito = (r: Venda) => { setV(r); mudou(r); setJanela(""); };
  const reabrir = async () => { const r = await reabrirVenda(v.id).catch(() => null); if (r?.ok) feito(r.venda); else setErro(r?.erro ?? "Sem conexão. Tente de novo."); };
  return (
    <>
      <section className="pn-cx fc-os" aria-label="Venda" data-teste="mesa-venda" data-venda={v.id}>
        <header className="fc-cab">
          <div><h2>{cliente?.nome ?? "Nova venda"}</h2><p>{v.id ? `${v.codigo} · aberta por ${v.quem}, ${diaBr(v.criada, hoje)}` : "Fica guardada quando você puser um produto ou um cliente"}</p></div>
          <small role="status" data-teste="estado">{estado === "salvando" ? "Salvando…" : estado === "salvo" ? "Salvo" : ""}</small>
          <span className="selo">{aberta ? "Em negociação" : v.situacao === "fechada" ? "Virou pedido" : "Não vendeu"}</span>
        </header>
        {erro && <p className="fc-faixa vm" role="alert">{erro} {conflito ? <button type="button" className="fc-link" onClick={() => window.location.reload()}>Abrir de novo</button> : <button type="button" className="fc-link" onClick={() => void salvar()}>Tentar salvar</button>}</p>}
        {v.situacao === "perdida" && <p className="fc-faixa vm"><strong>Não vendeu:</strong> {v.motivoPerda}{v.detalhePerda ? `, ${v.detalhePerda}` : ""}. <button type="button" className="fc-link" onClick={reabrir} data-teste="reabrir">Reabrir</button></p>}
        {v.pedido && <p className="fc-faixa az" data-teste="virou-pedido"><strong>Pedido {v.pedido.numero || v.pedido.id} no Bling.</strong> <a href={`https://www.bling.com.br/vendas.php#edit/${v.pedido.id}`} target="_blank" rel="noreferrer">Abrir no Bling</a></p>}
        <div className="fc-miolo">
          <div className="fc-cliente-venda" data-teste="cliente-venda">{aberta ? <BlocoCliente cliente={cliente} setCliente={(c) => { setCliente(c); mexeu(); }} /> : <p>{cliente ? `${cliente.nome} ${cliente.celular}` : "Sem cliente"}</p>}</div>
          {aberta && (
            <form className="fc-buscar" onSubmit={(e) => { e.preventDefault(); void procurar(); }}>
              <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Produto: nome, modelo ou código" aria-label="Buscar produto" data-teste="produto" />
              <button type="submit" className="fc-b" disabled={buscando || busca.trim().length < 2} data-teste="buscar-produto">{buscando ? "Buscando…" : "Buscar"}</button>
              <button type="button" className="fc-b" onClick={async () => { if (await salvar()) router.push(id.current ? `/cotacao?venda=${id.current}` : "/cotacao"); }} data-teste="no-desenho">Escolher no desenho</button>
            </form>
          )}
          {achados && <div className="fc-achados"><button type="button" className="fc-link pn-dir" onClick={() => setAchados(null)}>Fechar a busca</button><Resultados resultado={achados} naLista={new Set(itens.map((i) => i.chave))} por={(i) => mudarItens((l) => incluir(l, i))} /></div>}
          {!itens.length && !achados && <p>Busque o primeiro produto.</p>}
          <fieldset className="fc-itens-venda" disabled={!aberta}>{itens.map((i) => <LinhaItem key={i.chave} item={i} mudar={(f) => mudarItens((l) => l.map((x) => (x.chave === i.chave ? f(x) : x)))} tirar={() => mudarItens((l) => l.filter((x) => x.chave !== i.chave))} />)}</fieldset>
          {itens.length > 0 && (
            <>
              <dl className="fc-total" data-teste="total-venda"><dt>Total</dt><dd>{dinheiro(t.total)}</dd>{t.margem != null && <><dt>Margem</dt><dd>{Math.round(t.margem)}%, {dinheiro(t.lucro)}</dd></>}</dl>
              {(t.estimados > 0 || t.semPreco > 0) && <p className="fc-nota">{t.estimados > 0 && `${t.estimados} com preço estimado: confirme antes de fechar. `}{t.semPreco > 0 && `${t.semPreco} sem preço, fora do total.`}</p>}
              {aberta && <p className="fc-nota">{v.atualizada !== hoje && `Última mudança ${diaBr(v.atualizada, hoje)}. `}<button type="button" className="fc-link" onClick={atualizar}>Atualizar preço e estoque</button> <span role="status">{atualizando}</span></p>}
            </>
          )}
          {aberta && itens.length > 0 && (
            <><h3>Fechar a venda</h3>
              <PedidoEEnvio itens={itens} cliente={cliente} codigo={v.codigo} vendedor={vendedor} setVendedor={(x) => { setVendedor(x); mexeu(); }} pedido={v.pedido} total={t.total} antes={salvar}
                setPedido={(p) => { if (p) void abrirVenda(id.current).then((r) => feito(r.ok ? r.venda : { ...v, situacao: "fechada", pedido: p }), () => feito({ ...v, situacao: "fechada", pedido: p })); }} /></>
          )}
          {v.contatos.length > 0 && <><h3>Retornos combinados</h3><ul className="pn-hist">{v.contatos.map((c, n) => <li key={c.id}><strong>{n ? "Combinado para" : "Volta"} {diaBr(c.volta, hoje)}</strong>{c.segura ? ` · ${c.segura}` : ""}{c.obs ? ` · ${c.obs}` : ""}<small>{c.quem}, {diaBr(c.quando, hoje)}</small></li>)}</ul></>}
        </div>
        <footer className="fc-pe">
          <button type="button" className="fc-b" onClick={fechar}>Voltar para a fila</button>
          {aberta && v.id > 0 && <>
            <button type="button" className="fc-b" onClick={() => setJanela("perda")} data-teste="perder">Não vai comprar</button>
            <button type="button" className="fc-b ok" onClick={() => setJanela("retorno")} data-teste="retorno">Combinar retorno</button>
          </>}
        </footer>
      </section>
      <aside className="fc-lado">
        <section className="pn-cx"><CabConversa fone={v.cliente?.celular} />
          {/* A conversa é a do cliente já salvo na venda: trocou o cliente, abre outra. */}
          {v.cliente ? <ComConversa key={`${v.cliente.blingId}-${v.cliente.celular}`} destino={{ venda: v.id }}><PainelConversa /></ComConversa> : <p>Escolha o cliente para abrir a conversa.</p>}
        </section>
      </aside>
      {janela === "retorno" && <Retorno v={v} hoje={hoje} feriados={feriados} salvou={feito} onFechar={() => setJanela("")} />}
      {janela === "perda" && <Perda v={v} antes={salvar} salvou={feito} onFechar={() => setJanela("")} />}
    </>
  );
}

function useEnvio(salvou: (v: Venda) => void) {
  const [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false), enviando = useRef(false);
  const enviar = async (acao: () => Promise<RespostaVenda>) => {
    if (enviando.current) return;
    enviando.current = true; setSalvando(true); setErro("");
    const r = await acao().catch((): RespostaVenda => ({ ok: false, erro: "Sem conexão: não sei se salvou. Atualize a tela antes de tentar de novo." }));
    if (r.ok) return salvou(r.venda);
    setErro(r.erro); enviando.current = false; setSalvando(false);
  };
  return { erro, setErro, salvando, enviar };
}

function Retorno({ v, hoje, feriados, salvou, onFechar }: { v: Venda; hoje: string; feriados: ReadonlySet<string>; salvou: (v: Venda) => void; onFechar: () => void }) {
  const dias = diasSugeridos("retorno", hoje, feriados), [dia, setDia] = useState(dias[0]), [segura, setSegura] = useState(""), [obs, setObs] = useState("");
  const { erro, setErro, salvando, enviar } = useEnvio(salvou);
  const gravar = () => { const p = { segura, dia, obs }, c = conferirRetorno(p, hoje, feriados); if (!c.ok) return setErro(c.erro); return enviar(() => combinarRetorno(v.id, p)); };
  return (
    <Janela titulo="Combinar retorno" sobre={v.cliente?.nome ?? v.codigo} onFechar={onFechar}>
      <h3>O que segura a venda?</h3>
      <div className="pn-l fc-op" role="group" aria-label="O que segura a venda">{SEGURA.map((s) => <button type="button" key={s} className={segura === s ? "on" : ""} aria-pressed={segura === s} onClick={() => setSegura(segura === s ? "" : s)} data-val={s}>{s}</button>)}</div>
      <h3>Falar de novo</h3>
      <div className="pn-l fc-op" role="group" aria-label="Dia">
        {dias.map((d) => <button type="button" key={d} className={dia === d ? "on" : ""} aria-pressed={dia === d} onClick={() => { setDia(d); setErro(""); }} data-val={d}>{diaBr(d, hoje)}</button>)}
        <label>Outro dia <input type="date" value={dias.includes(dia) ? "" : dia} min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => { setDia(e.target.value); setErro(""); }} data-teste="outro-dia" /></label>
      </div>
      <input type="text" className="fc-campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} placeholder="Observação, se precisar" aria-label="Observação" data-teste="obs-retorno" />
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small>A venda volta à sua fila nesse dia.</small><button type="button" className="fc-b ok" disabled={salvando} onClick={gravar} data-teste="confirmar-retorno">{salvando ? "Salvando…" : "Registrar"}</button></div>
    </Janela>
  );
}

function Perda({ v, antes, salvou, onFechar }: { v: Venda; antes: () => Promise<boolean>; salvou: (v: Venda) => void; onFechar: () => void }) {
  const [motivo, setMotivo] = useState(""), [detalhe, setDetalhe] = useState("");
  const { erro, setErro, salvando, enviar } = useEnvio(salvou);
  const gravar = () => { const c = conferirPerda(motivo, detalhe); if (!c.ok) return setErro(c.erro); return enviar(async () => { await antes(); return perderVenda(v.id, motivo, detalhe); }); };
  return (
    <Janela titulo="Não vai comprar" sobre={v.cliente?.nome ?? v.codigo} onFechar={onFechar}>
      <h3>Por quê?</h3>
      <div className="pn-l fc-op" role="group" aria-label="Motivo">{MOTIVOS_PERDA.map((m) => <button type="button" key={m} className={motivo === m ? "on" : ""} aria-pressed={motivo === m} onClick={() => { setMotivo(m); setErro(""); }} data-val={m}>{m}</button>)}</div>
      <input type="text" className="fc-campo" value={detalhe} onChange={(e) => setDetalhe(e.target.value)} maxLength={300} placeholder={motivo === "Outro" ? "Escreva o motivo" : "Detalhe: preço do concorrente, onde comprou"} aria-label="Detalhe" data-teste="detalhe-perda" />
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small>Sai da fila. Dá para reabrir.</small><button type="button" className="fc-b ok" disabled={salvando} onClick={gravar} data-teste="confirmar-perda">{salvando ? "Salvando…" : "Registrar"}</button></div>
    </Janela>
  );
}
