"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nomeGrupo, textoErro, textoQtd, type AjusteFeito, type Ajustes, type Painel } from "@/lib/inventario";
import { Janela } from "../pcp/ui";
import { dataHora, ler, mandar, SEM_REDE } from "./ajuda";
import type { Avisar } from "./Inventario";

const sinal = (n: number) => (n > 0 ? `+${textoQtd(n)}` : textoQtd(n));
const SIT: Record<AjusteFeito["sit"], string> = { feito: "", enviando: "sem confirmação: confira no Bling", incerto: "sem confirmação: confira no Bling", recusado: "o Bling recusou" };

/** Leva ao Bling a diferença dos códigos que o gestor marcar. Nada sai marcado, e nada é enviado sem confirmar. */
export function Ajuste({ painel, avisar }: { painel: Painel; avisar: Avisar }) {
  const sessao = painel.sessao.id;
  const [l, setL] = useState<Ajustes | null>(null), [erro, setErro] = useState(""), [grupo, setGrupo] = useState("");
  const [marcados, setMarcados] = useState<Set<number>>(new Set()), [confirmar, setConfirmar] = useState<"gravar" | AjusteFeito | null>(null);
  const [andando, setAndando] = useState<{ feitos: number; total: number } | null>(null), [pulados, setPulados] = useState<string[]>([]);
  const parar = useRef(false);
  const carregar = useCallback(async () => { try { setL(await ler<Ajustes>({ ver: "ajustes-bling", sessao })); setErro(""); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui ler."); } }, [sessao]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura ao abrir
  useEffect(() => { void carregar(); return () => { parar.current = true; }; }, [carregar]);
  useEffect(() => {
    if (!andando) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [andando]);
  if (!l) return <section className="of-cx">{erro ? <p className="of-r">{erro} <button type="button" className="of-ln" onClick={() => void carregar()}>Tentar de novo</button></p> : <p className="of-s">Lendo…</p>}</section>;

  const grupos = [...new Set(l.faltam.map((x) => x.g))], atual = grupos.includes(grupo) ? grupo : grupos[0], lista = l.faltam.filter((x) => x.g === atual);
  const vao = lista.filter((x) => marcados.has(x.produto)), soma = (f: (d: number) => boolean) => vao.filter((x) => f(x.dif)).reduce((s, x) => s + Math.abs(x.dif), 0);
  const marcar = (ids: number[], sim: boolean) => setMarcados((m) => { const s = new Set(m); for (const i of ids) if (sim) s.add(i); else s.delete(i); return s; });

  async function enviar(itens: { produto: number; sku: string; dif: number; desfaz?: number }[]) {
    setConfirmar(null); setPulados([]); parar.current = false; setAndando({ feitos: 0, total: itens.length });
    const fora: string[] = []; let certos = 0;
    // Um por vez, com folga: o limite do Bling é dividido com a loja.
    for (const [i, x] of itens.entries()) {
      if (parar.current) break;
      try {
        const r = await mandar({ acao: "ajustar", sessao, produto: x.produto, dif: x.dif, desfaz: x.desfaz ?? null }, 100_000);
        if (r.erro) { fora.push(`${x.sku}: ${r.codigo ? textoErro({ erro: r.codigo }) : r.erro}`); if (!r.codigo) break; } else certos++;
      } catch { fora.push(`${x.sku}: ${SEM_REDE} Confira a lista antes de repetir.`); break; }
      setAndando({ feitos: i + 1, total: itens.length }); setPulados([...fora]);
      await new Promise((r) => setTimeout(r, 700));
    }
    setAndando(null); setPulados(fora); setMarcados(new Set()); await carregar();
    avisar(`${certos} de ${itens.length} gravados no Bling.${fora.length ? ` ${fora.length} não foram.` : ""}`, fora.length > 0);
  }
  return (
    <>
      <section className="of-cx" data-teste="inv-ajuste">
        <h2>Levar ao Bling</h2>
        <p>Só aparece o código com todas as posições e sacolas dele já contadas. O sistema lê o saldo de novo antes de cada um e pula o que mudou depois da contagem. O saldo de antes fica guardado, e dá para desfazer.</p>
        {painel.sessao.ensaio && <p className="of-am">Este é um ensaio: nada pode ir ao Bling.</p>}
        {andando ? <p role="status" data-teste="aj-andando">Gravando {andando.feitos} de {andando.total}. Não feche esta página. <button type="button" className="of-b" onClick={() => { parar.current = true; }}>Parar</button></p> : !lista.length ? <p className="of-o" data-teste="aj-vazio">Nada para ajustar agora.</p> : (
          <>
            <div className="of-acoes">
              {grupos.length > 1 && <label>Lugar <select value={atual} onChange={(e) => { setGrupo(e.target.value); setMarcados(new Set()); }} data-teste="aj-grupo">{grupos.map((g) => <option key={g} value={g}>{nomeGrupo(g)}</option>)}</select></label>}
              <button type="button" className="of-b" onClick={() => marcar(lista.map((x) => x.produto), true)} data-teste="aj-todos">Marcar todos</button>
              <button type="button" className="of-b" onClick={() => marcar(lista.filter((x) => x.dif < 0).map((x) => x.produto), true)}>Marcar os que diminuem</button>
              <button type="button" className="of-b" onClick={() => setMarcados(new Set())}>Desmarcar</button>
            </div>
            <ul className="of-lista inv-aj">{lista.map((x) => (
              <li key={x.produto} data-teste="aj-item" data-sku={x.sku}><label className="inv-caixa"><input type="checkbox" checked={marcados.has(x.produto)} onChange={(e) => marcar([x.produto], e.target.checked)} /><span><b>{x.sku}</b> {x.nome}<small>{x.local || "sem localização"}. {x.onde ? `Achado em ${x.onde}` : "Não achada"}</small></span></label>
                <span>{textoQtd(x.saldo)} para <b>{textoQtd(x.saldo + x.dif)}</b> <small>({sinal(x.dif)})</small></span></li>))}</ul>
            <div className="of-acoes"><button type="button" className="of-b p" disabled={!vao.length || painel.sessao.ensaio} onClick={() => setConfirmar("gravar")} data-teste="aj-gravar">Gravar {vao.length} no Bling</button></div>
          </>
        )}
        {pulados.length > 0 && <div data-teste="aj-pulados"><p className="of-am">Não foram gravados:</p><ul>{pulados.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      </section>
      {l.feitos.length > 0 && (
        <section className="of-cx" data-teste="aj-feitos">
          <h2>Já enviados</h2>
          <ul className="of-lista">{l.feitos.map((x) => (
            <li key={x.id}><span><b>{x.sku}</b> {x.nome}<small>{x.desfaz ? "Volta: " : ""}de {textoQtd(x.antes)} para {textoQtd(x.antes + x.dif)} ({sinal(x.dif)}), {x.por}, {dataHora(x.em)}{SIT[x.sit] && `. ${SIT[x.sit]}`}{x.sit === "recusado" && x.motivo ? `: ${x.motivo}` : ""}</small></span>
              {x.sit === "feito" && !x.desfaz && (x.desfeito ? <span className="of-s">Desfeito</span> : <button type="button" className="of-b" disabled={!!andando} onClick={() => setConfirmar(x)} data-teste="aj-desfazer">Desfazer</button>)}</li>))}</ul>
        </section>
      )}
      {confirmar && (
        <Janela titulo={confirmar === "gravar" ? "Gravar no Bling?" : `Desfazer ${confirmar.sku}?`} fechar={() => setConfirmar(null)}>
          {confirmar === "gravar" ? <p>{vao.length} códigos: {textoQtd(soma((d) => d < 0))} peças saem e {textoQtd(soma((d) => d > 0))} entram no saldo.</p> : <p>O saldo no Bling muda {sinal(-confirmar.dif)}.</p>}
          <div className="of-acoes"><button type="button" className="of-b" onClick={() => setConfirmar(null)}>Voltar</button><button type="button" className="of-b p" data-teste="aj-sim" onClick={() => void enviar(confirmar === "gravar" ? vao : [{ produto: confirmar.produto, sku: confirmar.sku, dif: -confirmar.dif, desfaz: confirmar.id }])}>{confirmar === "gravar" ? "Gravar" : "Desfazer"}</button></div>
        </Janela>
      )}
    </>
  );
}
