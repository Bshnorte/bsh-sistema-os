"use client";

import { useState } from "react";
import type { OQueMudou as Dados } from "@/lib/novidades-servidor";
import { entendiNovidades } from "./acoes";
import { useAcao } from "./ui";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" });

/** Vendas aprovadas, datas e peças mudadas no Bling desde o último "Entendi", com o que o sistema fez. */
export function OQueMudou({ lista, lidaEm }: Dados) {
  const { rodar, ocupado, balao } = useAcao(), [todas, setTodas] = useState(false);
  const lida = lidaEm ? `Bling lido às ${hora(lidaEm)}` : "";
  if (!lista.length) return <>{lida && <p className="of-lida">{lida}. Nada mudou desde a última vez.</p>}{balao}</>;
  const vistas = todas ? lista : lista.slice(0, 4), hoje = dia(new Date().toISOString());
  return (
    <section className="of-mudou" data-teste="o-que-mudou">
      <h2>O que mudou <span className="of-tg">{lista.length}</span>{lida && <small>{lida}</small>}
        <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => entendiNovidades(lista[0].em))}>Entendi</button></h2>
      <ul>{vistas.map((m) => <li key={m.chave}><span className="of-s" suppressHydrationWarning>{hora(m.em)}{dia(m.em) !== hoje && <><br />{dia(m.em)}</>}</span><span><span>{m.texto}</span>{m.efeito && <span className={`t${m.tom}`}>{m.efeito}</span>}</span></li>)}</ul>
      {lista.length > 4 && <button type="button" className="of-ln" onClick={() => setTodas(!todas)}>{todas ? "Mostrar só 4" : `Ver mais ${lista.length - 4}`}</button>}
      {balao}
    </section>
  );
}
