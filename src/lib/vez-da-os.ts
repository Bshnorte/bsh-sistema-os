import "server-only";
import { randomUUID } from "node:crypto";
import { clienteAdmin } from "@/lib/supabase/admin";
import { ErroBling } from "@/lib/bling";

// A vez de gravar numa OS (gestor, 01/01/2027: "fila persistente e exclusiva de gravação por OS", e "a Revisão IA e
// todos os demais recursos que alteram a OS também deverão utilizar a mesma fila"). Como o PUT do Bling troca a OS
// inteira, ler, mudar e gravar é uma coisa só: dois ao mesmo tempo apagariam um ao outro (teste 3, OS 95146).

const faltaSql = (e: { code?: string } | null) => Boolean(e) && ["42883", "42P01", "PGRST202", "PGRST205"].includes(e!.code ?? "");
/** A vez dura mais do que qualquer função do servidor (120 s): quem morreu no meio nunca grava depois de perdê-la. */
const SEGUNDOS = 180;

export async function comVez<T>(blingId: number, fn: () => Promise<T>): Promise<T> {
  const admin = clienteAdmin(), dono = `acao:${randomUUID()}`;
  for (let i = 0; ; i++) {
    const { data, error } = await admin.rpc("os_trava_pegar", { p_bling: blingId, p_dono: dono, p_segundos: SEGUNDOS });
    // Antes de o SQL 20270111010000 ser rodado, tudo segue como era.
    if (faltaSql(error)) return fn();
    if (error) throw new ErroBling("BANCO", "Não consegui pegar a vez desta OS. Nada foi gravado. Tente de novo.");
    if (data) break;
    if (i >= 14) throw new ErroBling("OCUPADA", "Esta OS está sendo gravada por outra parte do sistema. Nada foi gravado. Tente de novo em instantes.");
    await new Promise((r) => setTimeout(r, 1500));
  }
  try { return await fn(); } finally { await admin.rpc("os_trava_soltar", { p_bling: blingId, p_dono: dono }); }
}
