"use client";

import { useEffect, useRef, useState } from "react";
import { corDaMargem, lerReais, margemQueSobra, resumoDoCombinado, textoDoCombinado, type Brinde } from "@/lib/desconto";
import type { MesaDeDesconto } from "@/lib/desconto-servidor";
import { Janela } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import type { CombinadoNaTela } from "./acoes";
import { Mandar } from "./Conversa";
import { abrirDesconto, porBrinde, salvarCombinado, tirarBrinde, tirarCombinado } from "./desconto-acoes";
import { FaltaNoBling, reais } from "./Partes";

const PORCENTOS = [5, 10, 15, 20];
const SEM_CONEXAO = { ok: false as const, erro: "Sem conexão. Tente de novo." };

/** Desconto ou brinde, com a cor da margem que sobra. Nada trava (gestor, 28/12). */
export function Desconto({ o, gestor, salvou, onFechar }: { o: OsPainel; gestor: boolean; salvou: () => void; onFechar: () => void }) {
  const [m, setM] = useState<MesaDeDesconto | null>(null), [vez, setVez] = useState(0);
  const [desconto, setDesconto] = useState<number | null>(null), [brinde, setBrinde] = useState<Brinde | null>(null), [digitado, setDigitado] = useState("");
  const [margemVisivel, setMargemVisivel] = useState(true), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false), ocupado = useRef(false);
  useEffect(() => {
    let vale = true;
    abrirDesconto(o.bling_id).catch((): MesaDeDesconto => SEM_CONEXAO).then((r) => { if (vale) setM(r); });
    return () => { vale = false; };
  }, [o.bling_id, vez]);
  if (!m?.ok) return <Janela titulo="Desconto ou brinde" sobre={`OS ${o.numero} · ${o.cliente}`} onFechar={onFechar}>{m ? <p className="pn-verm" role="alert">{m.erro}</p> : <p role="status">Lendo a OS e o custo das peças…</p>}</Janela>;
  // Antes de escolher, mostra como a OS está no Bling.
  const d = brinde ? 0 : desconto ?? m.desconto, paga = Math.round((m.cheio - d) * 100) / 100, demais = !(paga > 0);
  const margem = m.custo == null || demais ? null : margemQueSobra(paga, m.custo + (brinde?.custo ?? 0));
  const salvar = async () => {
    if (ocupado.current) return;
    ocupado.current = true; setSalvando(true); setErro("");
    const r = await salvarCombinado(o.bling_id, { cheio: m.cheio, ...(brinde ? { brinde: brinde.id } : { desconto: d }) }).catch(() => SEM_CONEXAO);
    ocupado.current = false; setSalvando(false);
    if (r.ok) salvou(); else setErro(r.erro);
  };
  const escolher = (v: number, texto = "") => { setDesconto(v); setBrinde(null); setDigitado(texto); setErro(""); };
  return (
    <Janela titulo="Desconto ou brinde" sobre={`OS ${o.numero} · ${o.cliente}`} onFechar={onFechar}>
      <h3>Desconto sobre {reais(m.cheio)}</h3>
      <div className="pn-l fc-op" role="group" aria-label="Desconto">
        {PORCENTOS.map((p) => { const v = Math.round(m.cheio * p) / 100, on = !brinde && !digitado && desconto === v; return <button type="button" key={p} className={on ? "on" : ""} aria-pressed={on} onClick={() => escolher(v)} data-pct={p}>{p}%<small>{reais(v)}</small></button>; })}
        <label>Outro, em R$ <input type="text" inputMode="decimal" value={digitado} onChange={(e) => escolher(lerReais(e.target.value) ?? 0, e.target.value)} data-teste="outro-desconto" /></label>
      </div>
      <h3>Ou um brinde, sem desconto</h3>
      <div className="pn-l fc-op" role="group" aria-label="Brinde">
        {m.brindes.map((b) => <button type="button" key={b.id} className={brinde?.id === b.id ? "on" : ""} aria-pressed={brinde?.id === b.id} onClick={() => { setBrinde(b); setDesconto(null); setDigitado(""); setErro(""); }} data-teste="brinde">{b.nome}<small>vale {reais(b.venda)}{margemVisivel ? `, custa ${reais(b.custo)}` : ""}</small></button>)}
        {!m.brindes.length && <p>{gestor ? "A lista está vazia. Coloque o primeiro abaixo." : "O gestor ainda não colocou nenhum brinde."}</p>}
      </div>
      {gestor && <ListaDeBrindes brindes={m.brindes} mudou={() => { setBrinde(null); setVez((v) => v + 1); }} />}
      <div className="fc-sobra">
        <p className="fc-pix" data-teste="cliente-paga"><strong>{reais(Math.max(paga, 0))}</strong>{brinde ? ` e leva ${brinde.nome}` : ""}</p>
        {margemVisivel && margem != null && <p className={`fc-margem ${corDaMargem(margem)}`} data-teste="margem">Margem {margem.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}%</p>}
        <button type="button" className="fc-link" onClick={() => setMargemVisivel((v) => !v)} data-teste="esconder-margem">{margemVisivel ? "Esconder a margem" : "Mostrar a margem"}</button>
      </div>
      {margemVisivel && m.semCusto.length > 0 && <p className="fc-nota" data-teste="sem-custo">Não dá para calcular a margem. Sem custo no cadastro: {m.semCusto.join(", ")}.</p>}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small>Fica registrado no sistema. No Bling você muda em seguida.</small><button type="button" className="fc-b ok" disabled={salvando || demais || (!brinde && !desconto)} onClick={salvar} data-teste="salvar-combinado">{salvando ? "Salvando…" : brinde ? "Combinar o brinde" : "Combinar o desconto"}</button></div>
    </Janela>
  );
}

function ListaDeBrindes({ brindes, mudou }: { brindes: Brinde[]; mudou: () => void }) {
  const [b, setB] = useState({ nome: "", custo: "", venda: "" }), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const agir = async (acao: () => Promise<{ ok: true } | { ok: false; erro: string }>) => {
    setSalvando(true); setErro("");
    const r = await acao().catch(() => SEM_CONEXAO);
    setSalvando(false);
    if (!r.ok) return setErro(r.erro);
    setB({ nome: "", custo: "", venda: "" }); mudou();
  };
  return (
    <details className="fc-mais fc-brindes" data-teste="lista-brindes">
      <summary>Mudar a lista de brindes</summary>
      <ul>{brindes.map((x) => <li key={x.id}>{x.nome} <button type="button" className="fc-link" disabled={salvando} onClick={() => agir(() => tirarBrinde(x.id))} data-teste="tirar-brinde">Tirar</button></li>)}</ul>
      <form onSubmit={(e) => { e.preventDefault(); void agir(() => porBrinde({ nome: b.nome, custo: lerReais(b.custo), venda: lerReais(b.venda) })); }}>
        {([["nome", "Brinde"], ["custo", "Custo para a loja, R$"], ["venda", "Preço de venda, R$"]] as const).map(([k, t]) => <label key={k}>{t}<input type="text" inputMode={k === "nome" ? "text" : "decimal"} className="fc-campo" name={k} value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value })} autoComplete="off" /></label>)}
        <button type="submit" className="fc-b" disabled={salvando}>Colocar na lista</button>
      </form>
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
    </details>
  );
}

/** O que está combinado na OS, com o que falta pôr no Bling. Sem margem: esta parte o cliente pode ver. */
export function OCombinado({ o, x, mudou }: { o: OsPainel; x: CombinadoNaTela; mudou: () => void }) {
  const [erro, setErro] = useState(""), [tirando, setTirando] = useState(false);
  const [agora] = useState(() => Date.now()), texto = textoDoCombinado({ numero: o.numero, maquina: o.maquina, combinado: x.c, agora });
  const tirar = async () => { setTirando(true); setErro(""); const r = await tirarCombinado(x.c.id).catch(() => SEM_CONEXAO); setTirando(false); if (r.ok) mudou(); else setErro(r.erro); };
  return (
    <div data-teste="combinado">
      <p className="fc-nota"><strong>Combinado: {resumoDoCombinado(x.c)}</strong> <button type="button" className="fc-link" disabled={tirando} onClick={tirar} data-teste="tirar-combinado">Tirar</button></p>
      {x.mudou ? <p className="fc-nota pn-verm" role="alert">O orçamento mudou no Bling depois disso. Combine de novo.</p> : (
        <>
          <div className="pn-l fc-cobrar"><Mandar rotulo="Mandar o combinado" previa={{ textos: [texto] }} preparar={async () => ({ texto })} /></div>
          {x.passos.length > 0 && <FaltaNoBling titulo="Falta pôr no Bling" blingId={o.bling_id} passos={x.passos} linhas={x.linhas} />}
        </>
      )}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
    </div>
  );
}
