"use client";

import { useState } from "react";
import type { Intencao, LinhaEfeito, Resumo } from "@/lib/programacao";
import { decidirPedido, mudar, verPedido, type Janela as Dados, type RMudar } from "./programacao/acoes";
import { Janela, type useAcao } from "./ui";

// Janela do efeito (gestor, 26/12/2026): nenhuma mudança com prejuízo vale antes de a pessoa ver quem perde.

type Acao = ReturnType<typeof useAcao>;
export const Cadeado = () => <svg className="of-cad" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5 7V5a3 3 0 0 1 6 0v2" /></svg>;

function Linhas({ l, tom = "" }: { l: LinhaEfeito[]; tom?: "" | "r" | "a" }) {
  return <ul className={`of-ef ${tom}`}>{l.map((x) => <li key={`${x.id}${x.para}`}><b>{x.n}</b><span>{x.maq}<small>{x.sub}</small></span><span className="p">{x.de && <s>{x.de}</s>}<b>{x.para}</b></span></li>)}</ul>;
}
const Numero = ({ t, a, d, tom }: { t: string; a: number; d: number; tom: string }) => <div className={tom}><small>{t}</small><b>{d}</b><small>{a === d ? "igual a antes" : `antes ${a}`}</small></div>;
/** Três números e, embaixo, só o que piorou. */
export function CorpoEfeito({ r }: { r: Resumo }) {
  return (
    <>
      {r.propria && <Linhas l={[r.propria]} />}
      <div className="of-kps" data-teste="efeito-numeros">
        <Numero t="Clientes que vão esperar" a={r.esp[0]} d={r.esp[1]} tom={r.espera.length ? "r" : ""} /><Numero t="Metas das 17h perdidas" a={r.meta[0]} d={r.meta[1]} tom={r.folga.length ? "a" : ""} />
        <div><small>Serviços que mudam de horário</small><b>{r.mudam}</b><small>{r.mudam ? "o sistema já ajusta" : "nada muda"}</small></div>
      </div>
      {r.espera.length > 0 && <><p className="of-r">{r.espera.length === 1 ? "Este cliente vai esperar" : "Estes clientes vão esperar"}</p><Linhas l={r.espera} tom="r" /></>}
      {r.folga.length > 0 && <><p className="of-am">{r.folga.length === 1 ? "Perde" : "Perdem"} a meta das 17h, mas o cliente não espera</p><Linhas l={r.folga} tom="a" /></>}
      {r.pior.length > 0 && <><p>Já iam esperar e pioram</p><Linhas l={r.pior} /></>}
      {r.suspensos.length > 0 && <p><Cadeado /> O cadeado da OS {r.suspensos.join(", ")} deixa de caber. O sistema encaixou em outro horário e deixou nas pendências para conferir.</p>}
      {r.outras.length > 0 && <details><summary>{r.outras.length === 1 ? "1 outro serviço muda" : `${r.outras.length} outros serviços mudam`} de horário, sem prejuízo</summary><Linhas l={r.outras} /></details>}
    </>
  );
}

/** Faz a mudança, ou abre a janela do efeito quando alguém perde. */
export function useMudar(acao: Acao) {
  const [aberto, setAberto] = useState<{ i: Intencao | null; d: Dados; pedido: number | null; depois?: () => void } | null>(null);
  const [voltas, setVoltas] = useState<Intencao[]>([]);
  const receber = (r: RMudar, i: Intencao | null, pedido: number | null, depois?: () => void) => {
    if (r.janela) return setAberto({ i, d: r.janela, pedido, depois });
    setAberto(null);
    const v = r.desfazer;
    if (v) setVoltas((l) => (i?.tipo === "volta" ? l.slice(0, -1) : [...l.slice(-19), v]));
    depois?.();
  };
  const pedir = (i: Intencao, depois?: () => void) => acao.rodar(() => mudar(i, "conferir"), (r) => receber(r, i, null, depois));
  /** Quando a tela já mostrou o efeito (falta). */
  const valer = (i: Intencao, vistos: number[], depois?: () => void) => acao.rodar(() => mudar(i, "valer", vistos), (r) => receber(r, i, null, depois));
  const abrirPedido = (id: number) => acao.rodar(() => verPedido(id), (r) => receber(r, null, id));
  const fechar = () => setAberto(null);
  let janela: React.ReactNode = null;
  if (aberto) {
    const { d, i, pedido, depois } = aberto, { melhor } = d;
    const sim = () => (pedido != null ? acao.rodar(() => decidirPedido(pedido, "sim", d.vistos), (r) => receber(r, null, pedido)) : acao.rodar(() => mudar(i!, "valer", d.vistos), (r) => receber(r, i, null, depois)));
    const usar = () => (pedido != null ? acao.rodar(() => decidirPedido(pedido, "outro", [], melhor!.i), (r) => receber(r, null, pedido)) : acao.rodar(() => mudar(melhor!.i, "valer"), (r) => receber(r, melhor!.i, null, depois)));
    janela = (
      <Janela titulo={d.titulo} fechar={fechar}>
        <div data-teste="efeito">
          {d.aviso && <p><b>{d.aviso}</b></p>}
          <CorpoEfeito r={d.resumo} />
          {d.pede ? <p><b>Com cliente esperando, quem decide é o Marcus.</b></p> : d.resumo.folga.length > 0 && !d.resumo.espera.length && <p className="of-s">Pode confirmar. Fica registrado na OS.</p>}
          <div className="of-acoes of-pe">
            {melhor && <button type="button" className="of-b p" disabled={acao.ocupado} onClick={usar} data-teste="melhor">{melhor.texto}</button>}
            <button type="button" className={`of-b${melhor ? "" : " p"}`} disabled={acao.ocupado} onClick={sim} data-teste="confirmar">{pedido != null ? "Autorizar" : d.pede ? "Pedir ao Marcus" : d.resumo.espera.length ? "Confirmar mesmo assim" : "Confirmar"}</button>
            {pedido != null ? <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => decidirPedido(pedido, "nao"), fechar)} data-teste="nao-autorizar">Não autorizar</button> : <button type="button" className="of-b" onClick={fechar}>Cancelar</button>}
          </div>
        </div>
      </Janela>
    );
  }
  const ultima = voltas.at(-1);
  return { pedir, valer, abrirPedido, janela, desfazer: ultima ? () => pedir(ultima) : null };
}
