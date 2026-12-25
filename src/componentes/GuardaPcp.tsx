"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Ao trocar de tela pelo menu, o Next não monta o layout de novo: a conferência feita no servidor fica
 * com o endereço anterior. Aqui o perfil PCP nunca vê tela fora da lista, e a liberada é pedida de novo.
 */
export function GuardaPcp({ telas, liberada, inicio, children }: { telas: string[]; liberada: boolean; inicio: React.ReactNode; children: React.ReactNode }) {
  const caminho = usePathname(), router = useRouter();
  const pode = telas.some((t) => caminho === t || caminho.startsWith(`${t}/`));
  useEffect(() => { if (pode && !liberada) router.refresh(); }, [pode, liberada, caminho, router]);
  if (!pode) return inicio;
  return liberada ? children : <p className="suave">Abrindo…</p>;
}
