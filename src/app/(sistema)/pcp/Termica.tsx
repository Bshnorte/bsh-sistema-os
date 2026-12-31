"use client";

import { useEffect, useState } from "react";
import type { PapelTermica, TipoPapel } from "@/lib/picking-termica";
import { acompanharTermica, imprimirNaTermica, testarRetirada, testarTermica, type Impressao } from "./termica-acoes";

const VOLTAS = 15;

/** Manda para a térmica do PCP e acompanha até o PrintNode entregar. */
export function useTermica() {
  const [r, setR] = useState<Impressao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [voltas, setVoltas] = useState(0);
  useEffect(() => {
    if (!r?.trabalho || r.estado !== "na_fila" || voltas >= VOLTAS) return;
    let vivo = true;
    const t = setTimeout(async () => {
      const novo = await acompanharTermica(r.trabalho as number).catch(() => null);
      if (!vivo) return;
      if (novo) setR(novo);
      setVoltas((v) => v + 1);
    }, 2000);
    return () => { vivo = false; clearTimeout(t); };
  }, [r, voltas]);
  const rodar = async (fn: () => Promise<Impressao>) => {
    setOcupado(true); setVoltas(0); setR({ trabalho: null, estado: "enviando", texto: "Enviando para a térmica…" });
    try { setR(await fn()); }
    catch { setR({ trabalho: null, estado: "falhou", texto: "Não consegui falar com o sistema. Tente de novo." }); }
    finally { setOcupado(false); }
  };
  const cor = r?.estado === "impressa" ? "of-o" : r?.estado === "falhou" || r?.estado === "sem_conexao" ? "of-r" : "of-s";
  const esgotou = r?.estado === "na_fila" && voltas >= VOLTAS;
  return {
    ocupado,
    imprimir: (d: PapelTermica, tipo: TipoPapel) => rodar(() => imprimirNaTermica(d, tipo)),
    testar: (dez = false) => rodar(() => testarTermica(dez)),
    testarRetirada: () => rodar(testarRetirada),
    aviso: r && <p className={cor} role="status" data-teste="estado-termica" data-estado={r.estado}>{esgotou ? "Ainda na fila: confira se a térmica está ligada e com papel. Se não sair em 10 minutos, o pedido vence sozinho." : r.texto}</p>,
  };
}

export function TestePicking() {
  const t = useTermica();
  return (
    <>
      <p className="pequeno">Imprime um picking de exemplo na térmica do PCP. Não mexe em nenhuma OS.</p>
      <p className="acoes"><button type="button" disabled={t.ocupado} onClick={() => t.testar()} data-teste="testar-termica">Imprimir teste</button> <button type="button" className="secundario" disabled={t.ocupado} onClick={() => t.testar(true)} data-teste="testar-termica-10">Imprimir teste com 10 peças</button> <button type="button" className="secundario" disabled={t.ocupado} onClick={t.testarRetirada} data-teste="testar-retirada">Imprimir teste da retirada</button></p>
      {t.aviso}
    </>
  );
}
