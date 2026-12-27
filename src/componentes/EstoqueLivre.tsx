"use client";

import { useEffect, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { chaveCodigo } from "@/lib/makita";
import { numero } from "@/lib/oficina";
import { livre, nomeReserva, type Reserva, type Reservas, textoLivre } from "@/lib/reservas";
import { lerReservas } from "@/lib/reservas-acoes";

// Uma leitura só das sacolas para a tela inteira, refeita quando passa de um minuto e a pessoa volta ou busca de novo.
type Leitura = { mapa: Reservas; falhou: boolean };
const VAZIA: Leitura = { mapa: {}, falhou: false }, VALE = 60_000;
let atual = VAZIA, lidaEm = 0;
const ouvintes = new Set<() => void>();

function reler() {
  if (document.hidden || Date.now() - lidaEm < VALE) return;
  lidaEm = Date.now();
  void lerReservas().catch(() => null).then((m) => {
    atual = m ? { mapa: m, falhou: false } : { ...atual, falhou: true };
    ouvintes.forEach((f) => f());
  });
}
function assinar(f: () => void) {
  if (!ouvintes.size) document.addEventListener("visibilitychange", reler);
  ouvintes.add(f);
  return () => { ouvintes.delete(f); if (!ouvintes.size) document.removeEventListener("visibilitychange", reler); };
}

export function useReservas(): Leitura {
  const r = useSyncExternalStore(assinar, () => atual, () => VAZIA);
  useEffect(reler, []);
  return r;
}

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Saldo, quanto está livre e em qual sacola está o resto. Tocar na sacola mostra a OS. */
export default function EstoqueLivre({ codigo, saldo, rotulo = "", vazio = "–" }: { codigo: string; saldo: number | null; rotulo?: string; vazio?: string }) {
  const { mapa, falhou } = useReservas();
  const [aberta, setAberta] = useState<Reserva | null>(null);
  const l = mapa[chaveCodigo(codigo)] ?? [];
  const inicio = `${rotulo}${rotulo && " "}${saldo == null ? vazio : numero(saldo)}`;
  if (!l.length) return <span title={falhou ? "Não consegui ler as sacolas agora" : undefined}>{inicio}{falhou && saldo ? " (sacolas não lidas)" : ""}</span>;
  const q = livre(saldo ?? 0, l);
  // A linha da tabela também tem toque: o da sacola não pode escolher a peça.
  const parar = (e: SyntheticEvent) => e.stopPropagation();
  const a = aberta && l.find((r) => r.n === aberta.n && r.sacola === aberta.sacola);
  return (
    <span className="est-livre" data-teste="estoque-livre" onClick={parar} onKeyDown={parar}>
      <span className="est-n">{inicio}</span>
      {saldo != null && l.some((r) => r.conta) && <b className={q > 0 ? "tem" : "nao"}>{textoLivre(q)}</b>}
      {l.map((r) => (
        <button key={`${r.n}|${r.sacola}`} type="button" className="est-sacola" aria-expanded={a === r} onClick={() => setAberta(a === r ? null : r)}>{nomeReserva(r)}</button>
      ))}
      {a && (
        <span className="est-detalhe">
          <b>{a.sacola == null ? "Na oficina" : `Sacola ${a.sacola}`}, OS {a.n}</b><br />
          {a.maq}. {a.saida ? `Sai ${dia(a.saida)}.` : "Sem data de saída."}
          {a.conta && a.origem.startsWith("Compra") && !a.entrada && <><br />{a.origem}. Se a entrada ainda não foi lançada no Bling, o livre é maior.</>}
          {!a.conta && <><br />{a.entrada === "nota" ? `${a.origem}. Esperando a nota, ainda não entrou no saldo.` : a.entrada === "falta" ? `${a.origem}. Falta a entrada no Bling, ainda não está no saldo.` : a.origem.startsWith("Hunter") ? `Veio de outra máquina (${a.origem}), não entra no saldo.` : "O Bling já deu baixa, não entra no saldo."}</>}
        </span>
      )}
    </span>
  );
}
