import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chavePeca } from "@/lib/hunter";

// Reserva da peça do Hunter (gestor, 28/12/2026): a peça escolhida na Lista de compra fica guardada para aquela OS
// até chegar à sacola. A reserva É o item da compra em andamento com `hunter_os`: tirou o item ou desistiu, ela solta sozinha.

export type ReservaHunter = { item: number; doadora: number; codigo: string; os: number | null; n: string };

const EM_ANDAMENTO = ["cotando", "marcus", "comprada"];

/** Peças já prometidas destas máquinas. Falha ao ler é erro: não dá para oferecer a mesma peça duas vezes. */
export async function reservasDoHunter(doadoras: number[]): Promise<ReservaHunter[]> {
  const admin = clienteAdmin(), ids = [...new Set(doadoras)], linhas: { id: number; bling_id: number | null; codigo: string; codigo_usado: string | null; hunter_os: number }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("compras_itens").select("id, bling_id, codigo, codigo_usado, hunter_os").in("hunter_os", ids.slice(i, i + 200)).in("situacao", EM_ANDAMENTO).order("id").limit(1000);
    if (error) throw new Error(`Não consegui ler as reservas do Hunter: ${error.message}`);
    linhas.push(...(data ?? []));
  }
  const destinos = [...new Set(linhas.map((l) => l.bling_id).filter((x): x is number => x != null))];
  const { data: nums, error } = destinos.length ? await admin.from("os_bling").select("bling_id, numero").in("bling_id", destinos) : { data: [], error: null };
  if (error) throw new Error(`Não consegui ler as OS das reservas: ${error.message}`);
  const n = new Map((nums ?? []).map((x) => [Number(x.bling_id), String(x.numero)]));
  return linhas.map((l) => ({ item: Number(l.id), doadora: Number(l.hunter_os), codigo: String(l.codigo_usado || l.codigo).trim(), os: l.bling_id == null ? null : Number(l.bling_id), n: n.get(Number(l.bling_id)) ?? "?" }));
}

/** Por que esta peça da doadora não pode ir para a OS, ou null se está livre. */
export async function presaNoHunter(doadora: number, codigo: string, os: number | null): Promise<string | null> {
  const k = chavePeca(codigo);
  const [reservas, { data: usadas, error }] = await Promise.all([
    reservasDoHunter([doadora]), clienteAdmin().from("hunter_pecas_usadas").select("codigo").eq("os_bling_id", doadora),
  ]);
  if (error) throw new Error(error.message);
  const outra = reservas.find((r) => chavePeca(r.codigo) === k && r.os !== os);
  if (outra) return `Esta peça já está reservada para a OS ${outra.n}.`;
  return usadas?.some((u) => chavePeca(u.codigo) === k) ? "Esta peça já foi tirada da máquina." : null;
}
