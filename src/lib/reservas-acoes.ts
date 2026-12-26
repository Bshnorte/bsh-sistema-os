"use server";

import { usuarioAtual } from "@/lib/usuario";
import type { Reservas } from "@/lib/reservas";
import { carregarReservas } from "@/lib/reservas-servidor";

/** As sacolas de agora, para as telas de busca. null = não deu para ler. Só leitura. */
export async function lerReservas(): Promise<Reservas | null> {
  await usuarioAtual();
  try {
    return await carregarReservas();
  } catch (e) {
    console.error("reservas", e instanceof Error ? e.message : e);
    return null;
  }
}
