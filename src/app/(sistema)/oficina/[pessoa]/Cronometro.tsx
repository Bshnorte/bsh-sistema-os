"use client";

import { useEffect, useState } from "react";
import type { Relogio } from "@/lib/relogio-orcamento";

/** Uma ligação que caiu não pode obrigar o técnico a tocar de novo. Só para ações que repetidas dão o mesmo resultado. */
export async function insistir<T>(f: () => Promise<T>): Promise<T> { try { return await f(); } catch { await new Promise((r) => setTimeout(r, 1000)); return f(); } }

export const tempo = (s: number) => { const t = Math.max(0, Math.floor(s)), d = (v: number) => String(v).padStart(2, "0"); return `${Math.floor(t / 3600)}:${d(Math.floor(t / 60) % 60)}:${d(t % 60)}`; };
/** Tempo trabalhado na OS. Anda só enquanto o cronômetro está ligado. */
export function Cronometro({ relogio }: { relogio: Relogio | null }) {
  const [agora, setAgora] = useState<number | null>(null), desde = relogio?.desde ?? null;
  useEffect(() => { if (!desde) return; const ver = () => setAgora(Date.now()), a = setTimeout(ver, 0), t = setInterval(ver, 1000); return () => { clearTimeout(a); clearInterval(t); }; }, [desde]);
  return <>{tempo((relogio?.segundos ?? 0) + (desde && agora ? (agora - Date.parse(desde)) / 1000 : 0))}</>;
}
