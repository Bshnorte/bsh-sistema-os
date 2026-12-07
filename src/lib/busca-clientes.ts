import "server-only";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarContatosBling, buscarOsBlingPorNumero, mensagemErroBling, type ContatoBling } from "@/lib/bling-leitura";

export type ClienteAchado = { id: string; codigo: string; nome: string; celular: string; documento: string | null };
export type MaquinaAchada = {
  id: string;
  codigo: string;
  marca: string;
  modelo: string;
  numero_serie: string | null;
  clientes: { id: string; nome: string } | null;
};
/** OS achada pelo número: do sistema (código ATD ou nº do Bling já gravado) ou só no Bling. */
export type OsAchada = {
  chave: string;
  rotulo: string;
  situacao: string;
  clienteNome: string;
  /** Atendimento do sistema: abre direto. */
  ordemId: string | null;
  /** Cliente já na base nova (OS do Bling de cliente ligado). */
  clienteId: string | null;
  /** Contato do Bling ainda não trazido. */
  contatoBlingId: number | null;
};
/** Máquinas que entraram com a mesma nota fiscal / remessa. */
export type EntradaDaNota = {
  ordemId: string;
  codigo: string;
  situacao: string;
  notaFiscal: string;
  clienteNome: string;
  maquina: string;
};
export type ResultadoBusca = {
  remessa: EntradaDaNota[];
  os: OsAchada[];
  clientes: ClienteAchado[];
  maquinas: MaquinaAchada[];
  doBling: ContatoBling[];
  soNoBling: ContatoBling[];
  erroBling: string;
};

/** Busca única: clientes da base nova, máquinas pela série e contatos do Bling (só leitura). */
export async function buscarClientesEMaquinas(busca: string): Promise<ResultadoBusca> {
  const r: ResultadoBusca = { remessa: [], os: [], clientes: [], maquinas: [], doBling: [], soNoBling: [], erroBling: "" };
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
  await buscarOs(busca, r);
  await buscarNotaFiscal(busca, r);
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

/**
 * Número de OS: "ATD-000123" (código do sistema) ou só dígitos curtos
 * ("1250", "OS 1250"), que não se confundem com celular nem CPF.
 */
async function buscarOs(busca: string, r: ResultadoBusca) {
  const t = busca.trim().toUpperCase();
  const atd = t.match(/^ATD[\s-]*(\d{1,6})$/);
  const num = t.replace(/^(OS|O\.S\.?)\s*(N[ºO°.]?\s*)?/, "").trim();
  const ehNumero = /^\d{1,7}$/.test(num);
  if (!atd && !ehNumero) return;
  const supabase = await clienteDaSessao();
  const numero = ehNumero ? num.replace(/^0+/, "") || "0" : "";
  const filtro = atd ? `codigo.eq.ATD-${atd[1].padStart(6, "0")}` : `bling_numero.eq.${numero},codigo.eq.ATD-${numero.padStart(6, "0")}`;
  const { data: locais } = await supabase
    .from("ordens_servico")
    .select("id, codigo, situacao, bling_numero, clientes(nome)")
    .or(filtro)
    .limit(5);
  for (const o of (locais ?? []) as unknown as { id: string; codigo: string; situacao: string; bling_numero: string | null; clientes: { nome: string } | null }[]) {
    r.os.push({
      chave: o.id, rotulo: o.bling_numero ? `OS ${o.bling_numero} · ${o.codigo}` : o.codigo, situacao: o.situacao,
      clienteNome: o.clientes?.nome ?? "", ordemId: o.id, clienteId: null, contatoBlingId: null,
    });
  }
  if (!ehNumero) return;
  // OS do Bling (só leitura): primeiro as já lidas, senão pergunta ao Bling.
  const { data: lidas } = await supabase.from("os_bling").select("bling_id, numero, situacao_nome, contato_bling_id").eq("numero", numero).limit(3);
  let doBling = ((lidas ?? []) as { bling_id: number; numero: string; situacao_nome: string | null; contato_bling_id: number | null }[]).map((o) => ({
    bling_id: Number(o.bling_id), numero: o.numero, situacao: o.situacao_nome ?? "", contatoId: o.contato_bling_id === null ? null : Number(o.contato_bling_id), nome: "",
  }));
  if (!doBling.length) {
    try {
      doBling = (await buscarOsBlingPorNumero(numero)).map((o) => ({
        bling_id: o.bling_id, numero: o.numero, situacao: o.situacao, contatoId: o.contato?.bling_id ?? null, nome: o.contato?.nome ?? "",
      }));
    } catch (e) {
      r.erroBling = mensagemErroBling(e);
    }
  }
  const ids = doBling.map((o) => o.contatoId).filter((x): x is number => x !== null);
  const { data: ligados } = ids.length
    ? await supabase.from("clientes").select("id, nome, bling_contato_id").in("bling_contato_id", ids)
    : { data: [] };
  const porContato = new Map(((ligados ?? []) as { id: string; nome: string; bling_contato_id: number }[]).map((c) => [Number(c.bling_contato_id), c]));
  for (const o of doBling) {
    if (r.os.some((x) => x.rotulo.startsWith(`OS ${o.numero} `))) continue;
    const local = o.contatoId !== null ? porContato.get(o.contatoId) : undefined;
    r.os.push({
      chave: `bling-${o.bling_id}`, rotulo: `OS ${o.numero} (Bling)`, situacao: o.situacao, clienteNome: local?.nome ?? o.nome,
      ordemId: null, clienteId: local?.id ?? null, contatoBlingId: local ? null : o.contatoId,
    });
  }
}

/** Nº da NF / remessa: lista todas as máquinas que entraram com essa nota. */
async function buscarNotaFiscal(busca: string, r: ResultadoBusca) {
  const nf = busca.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (nf.length < 3) return;
  const supabase = await clienteDaSessao();
  const { data } = await supabase
    .from("ordens_servico")
    .select("id, codigo, situacao, nota_fiscal, clientes(nome), maquinas(marca, modelo, numero_serie)")
    .eq("nota_fiscal_normalizada", nf)
    .neq("situacao", "descartado")
    .order("criado_em")
    .limit(200);
  type Linha = { id: string; codigo: string; situacao: string; nota_fiscal: string; clientes: { nome: string } | null;
    maquinas: { marca: string; modelo: string; numero_serie: string | null } | null };
  r.remessa = ((data ?? []) as unknown as Linha[]).map((o) => ({
    ordemId: o.id, codigo: o.codigo, situacao: o.situacao, notaFiscal: o.nota_fiscal, clienteNome: o.clientes?.nome ?? "",
    maquina: o.maquinas ? `${o.maquinas.marca} ${o.maquinas.modelo}${o.maquinas.numero_serie ? ` · série ${o.maquinas.numero_serie}` : ""}` : "",
  }));
}
