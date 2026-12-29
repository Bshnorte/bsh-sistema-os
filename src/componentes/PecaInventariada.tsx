"use client";

import { useEffect, useSyncExternalStore } from "react";
import { textoInventariada, type PecaNoInventario } from "@/lib/inventario";
import { chaveCodigo } from "@/lib/makita";

// Junta os códigos que a tela mostra num pedido só, de até 100. Sem inventário oficial (ou sem o SQL), não aparece nada.
const VALE = 120_000, POR_PEDIDO = 100;
const lidas = new Map<string, { p: PecaNoInventario | null; em: number }>(), pedir = new Set<string>(), ouvintes = new Set<() => void>();
let relogio: ReturnType<typeof setTimeout> | undefined;

async function buscar() {
  relogio = undefined;
  const todas = [...pedir];
  pedir.clear();
  for (let i = 0; i < todas.length; i += POR_PEDIDO) {
    const l = todas.slice(i, i + POR_PEDIDO);
    const r = await fetch(`/api/inventario-pecas?c=${l.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) })
      .then((x) => (x.ok && (x.headers.get("content-type") ?? "").includes("json") ? (x.json() as Promise<Record<string, PecaNoInventario>>) : null)).catch(() => null);
    // Falhou: fica como estava e só tenta de novo depois do prazo, para não insistir.
    for (const c of l) lidas.set(c, { p: r ? r[c] ?? null : lidas.get(c)?.p ?? null, em: Date.now() });
    ouvintes.forEach((f) => f());
  }
}
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

/** "✓ Inventariada em 29/12: LOC 42 (4)". Só informação do BSHFlow: nada disso vai ao cadastro do Bling. */
export default function PecaInventariada({ codigo }: { codigo: string }) {
  const c = chaveCodigo(codigo), p = useSyncExternalStore(assinar, () => lidas.get(c)?.p ?? null, () => null);
  useEffect(() => {
    if (!c || Date.now() - (lidas.get(c)?.em ?? 0) < VALE) return;
    pedir.add(c);
    relogio ??= setTimeout(() => void buscar(), 60);
  }, [c]);
  if (!p) return null;
  const t = textoInventariada(p);
  return <small className={`pc-inv ${t.sit}`} data-teste="peca-inventariada">{t.texto}</small>;
}
