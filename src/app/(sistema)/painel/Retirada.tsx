"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { diaManaus } from "@/lib/painel";
import { atrasada, COMO_ENCERRAR, DIAS_DA_RETIRADA, MAX_LOTE, MAX_MOTIVO, MOTIVOS_CANCELAR, reaisDaRetirada, tempoDaRetirada, textoDoSaldo, textoDoTotal, type Saldo } from "@/lib/retirada";
import { Janela } from "./Contatos";
import type { OsPainel } from "./dados";
import type { Retirada } from "./retiradas";
import { acompanharRetiradas, cancelarRetirada, pedirRetirada, reimprimirRetirada, retiradasValendo, type RespostaRetirada } from "./retiradas-acoes";

// Retirada no próprio Painel (gestor, 31/12/2026): botão, seleção do mesmo cliente, papel na térmica, reimprimir e cancelar.
const DUVIDA: Saldo = { valor: null, motivo: "não consegui calcular" };
export const saldoDa = (o: OsPainel): Saldo => o.retirar?.saldo ?? DUVIDA;
/** Quem é o dono da máquina: o cadastro ou o contato do Bling, nunca o nome. */
const donoDa = (o: OsPainel) => o.cliente_id ?? (o.retirar?.contato ? `b${o.retirar.contato}` : `os${o.bling_id}`);
const VOLTAS = 15, SEM_CONEXAO = "Sem conexão: não sei se deu certo. Atualize a tela antes de tentar de novo.";
const naFila = (r: Retirada) => r.papel?.estado === "na_fila";

/** O relógio da tela, de 15 em 15 s. 0 = ainda no servidor: sem tempo, para a primeira tela sair igual nos dois. */
const PASSO_RELOGIO = 15_000, CONFERIR_A_CADA = 5 * 60_000;
const ouvirRelogio = (avisar: () => void) => { const t = setInterval(avisar, 5000); return () => clearInterval(t); };
const useAgora = () => useSyncExternalStore(ouvirRelogio, () => Math.floor(Date.now() / PASSO_RELOGIO) * PASSO_RELOGIO, () => 0);

export function useRetirada(lista: OsPainel[], iniciais: Retirada[] | null, avisar: (t: string) => void) {
  const [retiradas, setRetiradas] = useState(iniciais ?? []);
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [ocupadas, setOcupadas] = useState<number[]>([]);
  const [cancelandoId, setCancelandoId] = useState<string | null>(null);
  const [voltas, setVoltas] = useState(0);
  const porOs = useMemo(() => new Map(retiradas.map((r) => [r.bling_id, r])), [retiradas]);
  const mexeu = useRef(0);
  const juntar = useCallback((l: Retirada[]) => { mexeu.current++; setRetiradas((a) => [...a.filter((r) => !l.some((n) => n.bling_id === r.bling_id)), ...l]); }, []);

  // Tela aberta o dia todo: de 5 em 5 minutos vê o que os outros pediram, cancelaram ou finalizaram.
  const ligada = iniciais != null;
  useEffect(() => {
    if (!ligada) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const antes = mexeu.current, l = await retiradasValendo().catch(() => null);
      if (!l || mexeu.current !== antes) return; // alguém clicou aqui no meio: fica para a próxima
      const corte = Date.now() - DIAS_DA_RETIRADA * 86400000;
      setRetiradas((a) => [...a.filter((r) => Date.parse(r.quando) < corte && !l.some((n) => n.bling_id === r.bling_id)), ...l]);
    }, CONFERIR_A_CADA);
    return () => clearInterval(t);
  }, [ligada]);

  // Acompanha os papéis que ainda não saíram; depois de um tempo para, e a linha segue mostrando o estado.
  const esperando = retiradas.filter(naFila).map((r) => r.id).sort().join();
  useEffect(() => {
    if (!esperando || voltas >= VOLTAS) return;
    let vivo = true;
    const t = setTimeout(async () => {
      const l = await acompanharRetiradas(esperando.split(",").slice(0, 100)).catch(() => []);
      if (!vivo) return;
      if (l.length) juntar(l);
      setVoltas((v) => v + 1);
    }, 2000);
    return () => { vivo = false; clearTimeout(t); };
  }, [esperando, voltas, juntar]);

  const rodar = useCallback(async (ids: number[], fn: () => Promise<RespostaRetirada>) => {
    mexeu.current++; setOcupadas((a) => [...a, ...ids]); setVoltas(0);
    try {
      const r = await fn();
      if (r.retiradas) juntar(r.retiradas);
      const saem = r.ok ? ids : (r.retiradas ?? []).map((n) => n.bling_id);
      setMarcadas((m) => m.filter((i) => !saem.includes(i)));
      if (!r.ok) avisar(r.erro); else if (r.aviso) avisar(r.aviso);
    } catch { avisar(SEM_CONEXAO); }
    finally { setOcupadas((a) => a.filter((i) => !ids.includes(i))); }
  }, [juntar, avisar]);
  const pedir = useCallback((ids: number[]) => void rodar(ids, () => pedirRetirada(ids)), [rodar]);
  const reimprimir = useCallback((r: Retirada) => void rodar([r.bling_id], () => reimprimirRetirada(r.id)), [rodar]);
  const marcar = useCallback((id: number) => setMarcadas((m) => (m.includes(id) ? m.filter((i) => i !== id) : [...m, id])), []);
  const cancelou = (r: Retirada) => { mexeu.current++; setRetiradas((a) => a.filter((x) => x.id !== r.id)); setCancelandoId(null); avisar(`OS ${r.numero}: retirada cancelada. Jogue o papel fora.`); };

  const escolhidas = marcadas.map((i) => lista.find((o) => o.bling_id === i)).filter((o): o is OsPainel => Boolean(o?.retirar) && !porOs.has(o!.bling_id));
  return {
    ligada, porOs, pendentes: retiradas.filter((r) => !r.saiu).sort((a, b) => a.quando.localeCompare(b.quando)), ocupadas, escolhidas, dono: escolhidas.length ? donoDa(escolhidas[0]) : "", cheio: escolhidas.length >= MAX_LOTE,
    pedir, reimprimir, marcar, limpar: () => setMarcadas([]), cancelar: setCancelandoId, cancelou, cancelando: retiradas.find((r) => r.id === cancelandoId), parou: voltas >= VOLTAS,
  };
}
export type ControleRetirada = ReturnType<typeof useRetirada>;

type PropsLinha = Pick<ControleRetirada, "pedir" | "reimprimir" | "marcar" | "cancelar"> & {
  o: OsPainel; hoje: string; retirada?: Retirada; marcada: boolean; ocupada: boolean; /** Já há máquina de outro cliente marcada, ou o lote encheu. */ barrada: string; parou: boolean;
};
const horaDo = (r: Retirada, hoje: string) => {
  const d = new Date(r.quando), z = { timeZone: "America/Manaus" } as const;
  return `${diaManaus(r.quando) === hoje ? "" : `${d.toLocaleDateString("pt-BR", { ...z, day: "2-digit", month: "2-digit" })} às `}${d.toLocaleTimeString("pt-BR", { ...z, hour: "2-digit", minute: "2-digit" })}`;
};
const textoDoValor = (r: Retirada) => (r.parcial != null ? `${reaisDaRetirada(r.parcial)} e armazenagem a conferir` : r.saldo == null ? "Conferir valor" : r.saldo === 0 ? "Sem saldo em aberto" : `${textoDoSaldo(r.saldo)} em aberto`);
/** "Em retirada" e, depois de 10 minutos, o vermelho com o tempo. Só o rótulo redesenha com o relógio. */
function TempoDaRetirada({ r }: { r: Retirada }) {
  const agora = useAgora();
  if (r.saiu) return <strong data-teste="saiu">Finalizada no Bling</strong>;
  if (!agora) return <strong>Em retirada</strong>;
  return atrasada(r.quando, agora) ? <strong className="pn-pulsa" title={COMO_ENCERRAR} data-teste="retirada-atrasada">Falta encerrar, há {tempoDaRetirada(r.quando, agora)}</strong> : <strong>Em retirada há {tempoDaRetirada(r.quando, agora)}</strong>;
}
function Botoes({ r, ocupada, reimprimir, cancelar }: Pick<ControleRetirada, "reimprimir" | "cancelar"> & { r: Retirada; ocupada: boolean }) {
  return (
    <div className="pn-rb">
      <button type="button" disabled={ocupada} onClick={() => reimprimir(r)} data-teste="reimprimir" aria-label={`Reimprimir o papel da OS ${r.numero}`}>Reimprimir</button>
      <button type="button" className="pn-canc" disabled={ocupada} onClick={() => cancelar(r.id)} data-teste="cancelar-retirada" aria-label={`Cancelar a retirada da OS ${r.numero}`}>Cancelar</button>
    </div>
  );
}

/** No alto do Painel, sempre à vista com qualquer busca ou filtro: quantas retiradas faltam encerrar. O clique mostra quais. */
export function PendentesRetirada({ c, hoje }: { c: ControleRetirada; hoje: string }) {
  const agora = useAgora(), [aberta, setAberta] = useState(false), l = c.pendentes, tarde = agora ? l.filter((r) => atrasada(r.quando, agora)).length : 0;
  return <>
    {l.length > 0 && <button type="button" className={`pn-gb${tarde ? " pn-pulsa" : ""}`} onClick={() => setAberta(true)} data-teste="pendentes-retirada">{tarde ? `${tarde} ${tarde === 1 ? "retirada" : "retiradas"} sem encerrar` : `${l.length} em retirada`}</button>}
    {aberta && !c.cancelando && <Janela titulo="Retiradas sem encerrar" sobre={`${l.length} ${l.length === 1 ? "máquina" : "máquinas"}, a mais antiga primeiro`} onFechar={() => setAberta(false)}>
      <p className="pn-nota">{l.length ? COMO_ENCERRAR : "Nenhuma retirada aberta."}</p>
      <ul className="pn-hist">{l.map((r) => (
        <li key={r.id} className="pn-rt" data-teste="pendente" data-os={r.numero}>
          <TempoDaRetirada r={r} />
          <div>OS {r.numero} · {r.maquina}</div>
          <small>{r.cliente} · {horaDo(r, hoje)}, {r.atendente} · {textoDoValor(r)}</small>
          <Botoes r={r} ocupada={c.ocupadas.includes(r.bling_id)} reimprimir={c.reimprimir} cancelar={c.cancelar} />
        </li>))}</ul>
    </Janela>}
  </>;
}

/** Dentro de "Próxima ação": o botão Retirar ou, com o pedido feito, o andamento. */
export function LinhaRetirada({ o, hoje, retirada: r, marcada, ocupada, barrada, parou, pedir, reimprimir, marcar, cancelar }: PropsLinha) {
  if (r) {
    const [cor, texto] = estadoDoPapel(r, parou);
    return (
      <div className="pn-rt" data-teste="em-retirada">
        <TempoDaRetirada r={r} />
        <small>{horaDo(r, hoje)}, {r.atendente}</small>
        <small title={r.conferir ? `Conferir: ${r.conferir}` : "Saldo consultado no pedido"} data-teste="saldo-retirada">{textoDoValor(r)}</small>
        <small className={cor} role="status" title={r.papel?.detalhe ?? undefined} data-teste="papel-retirada" data-estado={r.papel?.estado ?? "nenhum"}>{ocupada ? "Mandando para a térmica…" : texto}</small>
        <Botoes r={r} ocupada={ocupada} reimprimir={reimprimir} cancelar={cancelar} />
      </div>
    );
  }
  if (!o.retirar) return null;
  const s = saldoDa(o);
  return (
    <div className="pn-rb">
      <button type="button" className="pn-ret" disabled={ocupada} onClick={() => pedir([o.bling_id])} data-teste="retirar" aria-label={`Retirar a máquina da OS ${o.numero}`}
        title={`Registra a retirada e imprime o papel. ${s.valor == null ? `${s.linhas ? textoDoTotal([s]) : "Valor a conferir"}: ${s.motivo}` : textoDoTotal([s])}`}>{ocupada ? "Retirando…" : "Retirar"}</button>
      <label className="pn-junto" title={barrada || "Marque para retirar junto com outras máquinas do mesmo cliente"}>
        <input type="checkbox" checked={marcada} disabled={ocupada || (!marcada && barrada !== "")} onChange={() => marcar(o.bling_id)} data-teste="marcar-retirada" aria-label={`Juntar a OS ${o.numero} na retirada`} /> juntar
      </label>
    </div>
  );
}
function estadoDoPapel(r: Retirada, parou: boolean): [string, string] {
  switch (r.papel?.estado) {
    case "impressa": return ["", r.papel.vezes > 1 ? `Papel impresso (${r.papel.vezes} vezes)` : "Papel impresso"];
    case "na_fila": return parou ? ["pn-verm", "Papel ainda na fila: confira a térmica"] : ["", "Papel indo para a térmica…"];
    case "sem_conexao": return ["pn-verm", "Papel não saiu: térmica sem conexão"];
    case "falhou": return ["pn-verm", "Papel não saiu"];
    default: return ["pn-verm", "Não sei se o papel saiu"];
  }
}

export const porQueBarrada = (o: OsPainel, c: Pick<ControleRetirada, "dono" | "cheio">): string => (!c.dono || !o.retirar ? "" : donoDa(o) !== c.dono ? "Só máquinas do mesmo cliente saem juntas" : c.cheio ? `Até ${MAX_LOTE} máquinas de uma vez` : "");

/** Com máquina marcada: quantas são, quanto há em aberto e o botão que pede todas. */
export function BarraRetirada({ c, alta }: { c: ControleRetirada; /** Há um aviso embaixo. */ alta: boolean }) {
  const l = c.escolhidas;
  if (!l.length) return null;
  const ocupada = l.some((o) => c.ocupadas.includes(o.bling_id)), varias = l.length > 1;
  return (
    <div className={`pn-aviso pn-lote${alta ? " pn-alta" : ""}`} role="region" aria-label="Retirada de várias máquinas" data-teste="barra-retirada">
      <span><strong>{l.length} {varias ? "máquinas" : "máquina"} · {textoDoTotal(l.map(saldoDa))}</strong><small>{l[0].cliente_id ? l[0].cliente : l[0].clienteBling ?? ""} · OS {l.map((o) => o.numero).join(", ")}{varias ? "" : ". Marque as outras deste cliente."}</small></span>
      <button type="button" disabled={ocupada} onClick={() => c.pedir(l.map((o) => o.bling_id))} data-teste="retirar-lote">{ocupada ? "Retirando…" : varias ? `Retirar ${l.length} máquinas` : "Retirar"}</button>
      <button type="button" className="pn-lim" disabled={ocupada} onClick={c.limpar} data-teste="limpar-retirada">Desmarcar</button>
    </div>
  );
}

/** Cancelar pede o motivo: um toque nos comuns, ou escrito. */
export function CancelarRetirada({ r, onFechar, cancelou }: { r: Retirada; onFechar: () => void; cancelou: (r: Retirada) => void }) {
  const [motivo, setMotivo] = useState(""), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const cancelar = async (m: string) => {
    setSalvando(true); setErro("");
    const x = await cancelarRetirada(r.id, m).catch(() => ({ ok: false, erro: SEM_CONEXAO }));
    if (x.ok) return cancelou(r);
    setErro(x.erro ?? "Não consegui cancelar."); setSalvando(false);
  };
  return (
    <Janela titulo="Por que cancelar a retirada?" sobre={`OS ${r.numero} · pedida por ${r.atendente}`} onFechar={onFechar}>
      <p className="pn-nota">A OS continua na mesma situação no Bling e pode ser retirada de novo.</p>
      <div className="pn-ops" role="group" aria-label="Motivo">{MOTIVOS_CANCELAR.map((m) => <button type="button" key={m} disabled={salvando} onClick={() => cancelar(m)} data-teste="motivo-cancelar"><strong>{m}</strong></button>)}</div>
      <form className="pn-l pn-outro" onSubmit={(e) => { e.preventDefault(); void cancelar(motivo); }}>
        <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={MAX_MOTIVO} placeholder="Outro motivo" aria-label="Outro motivo" data-teste="outro-motivo" />
        <button type="submit" disabled={salvando || motivo.trim().length < 3}>Cancelar retirada</button>
      </form>
      {erro && <p className="mensagem erro pequeno" role="alert">{erro}</p>}
    </Janela>
  );
}
