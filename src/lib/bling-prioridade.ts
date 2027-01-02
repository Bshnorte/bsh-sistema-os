import "server-only";
import { clienteAdmin } from "@/lib/bling";

// Salvar a OS vem primeiro (gestor, 01/01/2027). O limite do Bling (3 pedidos/s) é dividido entre as telas,
// as leituras automáticas e o Make. Quem abre a prévia ou grava uma OS marca a vez em `salvar_prioridade`;
// as leituras automáticas olham a marca antes de cada pedido e esperam. Sem o SQL 20270114010000, ou com o
// banco fora, ninguém espera: tudo segue como antes.

/** A marca vence sozinha: se o servidor cair no meio de uma gravação, as leituras voltam. */
const VALE_MS = 45_000;
/** Máximo que uma leitura espera antes de seguir, para nunca parar de vez. */
const ESPERA_MAX_MS = 20_000;
const PAUSA_MS = 1000;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Roda `fn` com prioridade sobre as leituras automáticas. */
export async function salvarPrimeiro<T>(fn: () => Promise<T>): Promise<T> {
  const ate = new Date(Date.now() + VALE_MS).toISOString();
  const marcar = async (valor: string | null) => {
    try {
      const q = clienteAdmin().from("salvar_prioridade").update({ ate: valor }).eq("id", 1);
      // Ao terminar só tira a própria marca: outra pessoa pode ter começado a salvar depois.
      await (valor === null ? q.eq("ate", ate) : q);
    } catch { /* a prioridade nunca atrapalha a gravação */ }
  };
  await marcar(ate);
  try { return await fn(); } finally { await marcar(null); }
}

/** Espera enquanto alguém estiver salvando uma OS (até ESPERA_MAX_MS). */
export async function esperarQuemSalva(): Promise<void> {
  const limite = Date.now() + ESPERA_MAX_MS;
  while (Date.now() < limite) {
    try {
      const { data, error } = await clienteAdmin().from("salvar_prioridade").select("ate").eq("id", 1).maybeSingle();
      if (error || !data?.ate || Date.parse(data.ate as string) <= Date.now()) return;
    } catch { return; }
    await dormir(PAUSA_MS);
  }
}

/** Pausa das leituras automáticas entre um pedido e outro: ~1 por segundo, e só depois de quem está salvando. */
export async function pausaDaRotina(): Promise<void> {
  await dormir(PAUSA_MS);
  await esperarQuemSalva();
}
