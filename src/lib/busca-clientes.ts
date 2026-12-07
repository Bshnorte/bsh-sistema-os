import "server-only";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarContatosBling, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";

export type ClienteAchado = { id: string; codigo: string; nome: string; celular: string; documento: string | null };
export type MaquinaAchada = {
  id: string;
  codigo: string;
  marca: string;
  modelo: string;
  numero_serie: string | null;
  clientes: { id: string; nome: string } | null;
};
export type ResultadoBusca = {
  clientes: ClienteAchado[];
  maquinas: MaquinaAchada[];
  doBling: ContatoBling[];
  soNoBling: ContatoBling[];
  erroBling: string;
};

/** Busca única: clientes da base nova, máquinas pela série e contatos do Bling (só leitura). */
export async function buscarClientesEMaquinas(busca: string): Promise<ResultadoBusca> {
  const r: ResultadoBusca = { clientes: [], maquinas: [], doBling: [], soNoBling: [], erroBling: "" };
  if (busca.length < 2) return r;
  const supabase = await clienteDaSessao();
  const serie = busca.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const [rc, rm] = await Promise.all([
    supabase.rpc("buscar_clientes", { p_termo: busca }),
    serie.length >= 3
      ? supabase
          .from("maquinas")
          .select("id, codigo, marca, modelo, numero_serie, clientes(id, nome)")
          .or(`serie_normalizada.eq.${serie},codigo.eq.${busca.toUpperCase().replace(/[^A-Z0-9-]/g, "")}`)
          .limit(20)
      : Promise.resolve({ data: [] }),
  ]);
  r.clientes = (rc.data ?? []) as ClienteAchado[];
  r.maquinas = (rm.data ?? []) as unknown as MaquinaAchada[];

  // CA-04: procura também no Bling (só leitura).
  if (busca.length >= 3) {
    try {
      r.doBling = await buscarContatosBling(busca);
      let ligados = new Set<number>();
      if (r.doBling.length) {
        const { data } = await supabase
          .from("clientes")
          .select("bling_contato_id")
          .in("bling_contato_id", r.doBling.map((c) => c.bling_id));
        ligados = new Set((data ?? []).map((l) => Number(l.bling_contato_id)));
      }
      r.soNoBling = r.doBling.filter((c) => !ligados.has(c.bling_id));
    } catch (e) {
      r.erroBling = mensagemErroBling(e);
    }
  }
  return r;
}
