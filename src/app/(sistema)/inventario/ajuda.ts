"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConferenciaFolha, Contagem, SacolaConferida } from "@/lib/inventario";

export type Resposta = { ok?: boolean; erro?: string; codigo?: string; repetida?: boolean; atual?: Contagem; status?: string; zeros?: number; id?: number; fim?: true; pagina?: number | null; texto?: string; faltam?: number; sacolas?: SacolaConferida[]; dia?: string } & Pick<ConferenciaFolha, "gravou" | "problemas" | "linhas">;

const TEMPO = 20_000;
async function pedir<T>(url: string, init?: RequestInit, tempo = TEMPO): Promise<T> {
  const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(tempo) });
  // Login vencido cai na tela de login, que não é JSON.
  if (!(r.headers.get("content-type") ?? "").includes("json")) throw new Error("sem resposta");
  const j = (await r.json()) as T & { erro?: string };
  if (r.status === 503 && !j.erro) throw new Error("fora do ar");
  return j;
}
export async function ler<T>(params: Record<string, string | number | null | undefined>): Promise<T> {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
  const j = await pedir<T & { erro?: string }>(`/inventario/dados?${q}`);
  if (j && typeof j === "object" && "erro" in j && j.erro) throw new Error(j.erro);
  return j;
}
export const mandar = (corpo: Record<string, unknown>, tempo?: number) =>
  pedir<Resposta>("/inventario/dados", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }, tempo);
export const novaOperacao = () => crypto.randomUUID();
export const SEM_REDE = "Sem resposta do sistema. Confira a internet e tente de novo.";

/** Manda com o MESMO id até ter resposta: se a resposta se perdeu, o banco reconhece e não grava duas vezes. */
export async function mandarSeguro(corpo: Record<string, unknown>, vezes = 3): Promise<Resposta> {
  const op = novaOperacao();
  for (let i = 1; ; i++) {
    try { return await mandar({ ...corpo, op }); } catch (e) { if (i >= vezes) throw e; await new Promise((r) => setTimeout(r, 1200 * i)); }
  }
}

// ───────────── fila de gravação das contagens ─────────────
// Cada quantidade vai para o banco assim que é digitada. Se a internet cair, fica na fila (na memória desta aba) e
// tenta de novo sozinha; a tela diz quantas ainda não foram salvas.

export type Fila = Map<string, { qtd: number | null; estado: "salvando" | "sem-rede" }>;
type Trabalho = { pos: number; produto: number; qtd: number | null; versao: number; op: string; proxima?: { qtd: number | null } };
export const chaveFila = (pos: number, produto: number) => `${pos}|${produto}`;

export function useGravador(aoGravar: (pos: number, produto: number, c: Contagem) => void, aoErro: (texto: string) => void) {
  const [fila, setFila] = useState<Fila>(new Map());
  const trabalhos = useRef(new Map<string, Trabalho>());
  const volta = useRef({ aoGravar, aoErro });
  useEffect(() => { volta.current = { aoGravar, aoErro }; });
  const mostrar = useCallback((k: string, v: { qtd: number | null; estado: "salvando" | "sem-rede" } | null) => setFila((f) => { const n = new Map(f); if (v) n.set(k, v); else n.delete(k); return n; }), []);

  const rodar = useCallback(async (k: string) => {
    const t = trabalhos.current.get(k)!;
    for (;;) {
      let r: Resposta;
      try {
        r = await mandar({ acao: "contar", op: t.op, pos: t.pos, produto: t.produto, qtd: t.qtd, versao: t.versao });
        if (r.erro && !r.codigo) throw new Error(r.erro);
      } catch {
        mostrar(k, { qtd: t.proxima ? t.proxima.qtd : t.qtd, estado: "sem-rede" });
        await new Promise((x) => setTimeout(x, 4000));
        continue;
      }
      if (r.atual) volta.current.aoGravar(t.pos, t.produto, r.atual);
      if (!r.erro && t.proxima) { t.qtd = t.proxima.qtd; t.proxima = undefined; t.versao = r.atual?.versao ?? 0; t.op = novaOperacao(); continue; }
      trabalhos.current.delete(k); mostrar(k, null);
      if (r.erro) volta.current.aoErro(r.erro);
      return;
    }
  }, [mostrar]);

  const gravar = useCallback((pos: number, produto: number, qtd: number | null, versao: number) => {
    const k = chaveFila(pos, produto), t = trabalhos.current.get(k);
    mostrar(k, { qtd, estado: "salvando" });
    if (t) { t.proxima = { qtd }; return; }
    trabalhos.current.set(k, { pos, produto, qtd, versao, op: novaOperacao() });
    void rodar(k);
  }, [mostrar, rodar]);

  useEffect(() => {
    if (!fila.size) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [fila.size]);
  return { fila, gravar };
}

export const dataHora = (t: string | null | undefined): string => (t ? new Date(t).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
