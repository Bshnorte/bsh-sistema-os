"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { TENSOES } from "@/lib/formatos";

export type DadosMaquina = {
  marca: string;
  modelo: string;
  modelo_a_conferir: boolean;
  tipo: string;
  sem_serie: boolean;
  numero_serie: string;
  tensao: string;
  /** Serviço do Bling escolhido no catálogo (preço de orçamento da máquina). */
  servico_bling_id: number | null;
  /** Código da máquina na plaqueta (opcional; liga à biblioteca técnica). */
  codigo_produto: string;
};

export type MaquinaResumo = {
  id: string;
  codigo: string;
  marca: string;
  modelo: string;
  numero_serie: string | null;
  cliente_id: string;
  cliente_nome?: string;
};

export type EstadoMaquina = {
  erro?: string;
  valores?: DadosMaquina;
  /** Série já registrada para OUTRO cliente: pede confirmação de troca de dono. */
  outroDono?: MaquinaResumo;
  /** Sem série: o cliente já tem máquina igual sem série. Pergunta se é a mesma. */
  possivelMesma?: MaquinaResumo[];
};

function normalizarSerie(s: string): string {
  return s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function lerMaquina(form: FormData): DadosMaquina {
  const marcaEscolhida = String(form.get("marca") ?? "");
  const marca = marcaEscolhida === "outra" ? String(form.get("marca_outra") ?? "") : marcaEscolhida;
  // Série é opcional: em branco = sem série legível (sem botão a marcar).
  const serieDigitada = String(form.get("numero_serie") ?? "").trim();
  const semSerie = normalizarSerie(serieDigitada) === "";
  return {
    marca: marca.trim().replace(/\s+/g, " "),
    modelo: String(form.get("modelo") ?? "").trim().replace(/\s+/g, " "),
    modelo_a_conferir: form.get("modelo_a_conferir") === "on",
    // Não é pedido na tela (gestor, 07/12): vem da tabela do Bling ou fica "Não informado".
    tipo: String(form.get("tipo") ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || "Não informado",
    sem_serie: semSerie,
    numero_serie: semSerie ? "" : serieDigitada,
    tensao: String(form.get("tensao") ?? ""),
    // Na tela de atendimento o campo da máquina tem outro nome (o do serviço da OS é "servico_bling_id").
    servico_bling_id: (() => {
      const t = String(form.get("maquina_servico_bling_id") ?? form.get("servico_bling_id") ?? "");
      return /^\d{1,15}$/.test(t) ? Number(t) : null;
    })(),
    codigo_produto: String(form.get("codigo_produto") ?? "").toUpperCase().replace(/\s+/g, " ").trim().slice(0, 40),
  };
}

/**
 * Coluna codigo_produto só existe depois do SQL da biblioteca técnica (15/12).
 * Antes disso, grava sem ela em vez de falhar o atendimento.
 */
function semColunaCodigo(e: { code?: string; message?: string } | null): boolean {
  return Boolean(e && (e.code === "42703" || e.code === "PGRST204" || /codigo_produto/.test(e.message ?? "")));
}

function validarMaquina(v: DadosMaquina): string | null {
  if (v.marca.length < 2) return "Informe a marca.";
  if (v.modelo.length < 1) return "Informe o modelo (se não souber, escreva o que estiver na máquina e marque \"a conferir\").";
  if (v.numero_serie.length > 80) return "Número de série muito longo.";
  if (!TENSOES.some((t) => t.valor === v.tensao)) return "Escolha a tensão.";
  return null;
}

/**
 * Depois de cadastrar: volta à tela de atendimento do cliente (a máquina fica
 * como atalho de um toque). Sem rascunho de OS (gestor, 08/12): a OS só é
 * gravada no botão "Abrir OS".
 */
async function seguir(form: FormData, clienteId: string, maquinaId: string, ok: string): Promise<never> {
  if (form.get("depois") === "atendimento" || form.get("voltar") === "atendimento")
    redirect(`/?cliente=${clienteId}&ok=${encodeURIComponent(`${ok} Toque nela em "Já trouxe antes" para abrir a OS.`)}`);
  redirect(`/clientes/${clienteId}?maquina=${maquinaId}&ok=${encodeURIComponent(ok)}#maquinas`);
}

/**
 * Grava uma máquina nova do cliente (ou reaproveita a mesma, ou troca o dono com
 * motivo) e devolve o id. Sem redirecionar: serve ao cadastro avulso e à tela de
 * atendimento (tudo num envio só).
 */
export async function gravarMaquinaNova(form: FormData, clienteId: string): Promise<{ id: string; ok: string } | EstadoMaquina> {
  await usuarioAtual();
  const valores = lerMaquina(form);
  const erro = validarMaquina(valores);
  if (erro) return { erro, valores };

  const supabase = await clienteDaSessao();

  if (!valores.sem_serie) {
    // REC-10: marca + série identificam a máquina.
    const { data: existente } = await supabase
      .from("maquinas")
      .select("id, codigo, marca, modelo, numero_serie, cliente_id, clientes(nome)")
      .eq("marca_normalizada", valores.marca.toLowerCase())
      .eq("serie_normalizada", normalizarSerie(valores.numero_serie))
      .maybeSingle();

    if (existente) {
      if (existente.cliente_id === clienteId) {
        // CA-06: máquina conhecida, sem criar outra.
        return { id: existente.id, ok: "Esta máquina já está registrada para este cliente: o atendimento usa a mesma." };
      }
      const dono = existente.clientes as unknown as { nome: string } | null;
      const motivo = String(form.get("motivo_troca") ?? "").trim();
      if (form.get("confirmou_troca") !== "sim") {
        return { valores, outroDono: { ...existente, cliente_nome: dono?.nome } };
      }
      if (motivo.length < 3) {
        return {
          erro: "Escreva o motivo da troca de dono.",
          valores,
          outroDono: { ...existente, cliente_nome: dono?.nome },
        };
      }
      // CA-07: troca de dono com motivo e evento.
      const { error } = await supabase.rpc("trocar_dono_maquina", {
        p_maquina: existente.id,
        p_novo_cliente: clienteId,
        p_motivo: motivo,
      });
      if (error) return { erro: "Não foi possível registrar a troca de dono.", valores, outroDono: existente };
      revalidatePath(`/clientes/${clienteId}`);
      return { id: existente.id, ok: "Troca de dono registrada." };
    }
  } else if (form.get("confirmou_outra") !== "sim") {
    // DAD-004: sem série, pergunta se é a mesma máquina já cadastrada.
    const { data: iguais } = await supabase
      .from("maquinas")
      .select("id, codigo, marca, modelo, numero_serie, cliente_id")
      .eq("cliente_id", clienteId)
      .eq("sem_serie", true)
      .eq("marca_normalizada", valores.marca.toLowerCase())
      .ilike("modelo", valores.modelo.replace(/[\\%_]/g, (c) => `\\${c}`));
    if (iguais && iguais.length > 0) {
      return { valores, possivelMesma: iguais };
    }
  }

  const linha: Record<string, unknown> = {
    cliente_id: clienteId,
    marca: valores.marca,
    modelo: valores.modelo,
    modelo_a_conferir: valores.modelo_a_conferir,
    tipo: valores.tipo,
    sem_serie: valores.sem_serie,
    numero_serie: valores.sem_serie ? null : valores.numero_serie,
    tensao: valores.tensao,
    servico_bling_id: valores.servico_bling_id,
  };
  let { data, error } = await supabase
    .from("maquinas")
    .insert(valores.codigo_produto ? { ...linha, codigo_produto: valores.codigo_produto } : linha)
    .select("id")
    .single();
  if (valores.codigo_produto && semColunaCodigo(error)) {
    ({ data, error } = await supabase.from("maquinas").insert(linha).select("id").single());
  }
  if (error || !data) {
    if (error?.code === "23505") return { erro: "Essa marca + série acabou de ser registrada. Busque de novo.", valores };
    return { erro: "Não foi possível cadastrar a máquina.", valores };
  }
  revalidatePath(`/clientes/${clienteId}`);
  return { id: data.id, ok: "Máquina cadastrada." };
}

export async function criarMaquina(_a: EstadoMaquina, form: FormData): Promise<EstadoMaquina> {
  const clienteId = String(form.get("cliente_id") ?? "");
  const r = await gravarMaquinaNova(form, clienteId);
  if (!("id" in r)) return r;
  return seguir(form, clienteId, r.id, r.ok);
}

export async function editarMaquina(_a: EstadoMaquina, form: FormData): Promise<EstadoMaquina> {
  const eu = await usuarioAtual();
  const id = String(form.get("id") ?? "");
  const valores = lerMaquina(form);
  const erro = validarMaquina(valores);
  if (erro) return { erro, valores };

  const supabase = await clienteDaSessao();
  const mudancas = {
    marca: valores.marca,
    modelo: valores.modelo,
    modelo_a_conferir: valores.modelo_a_conferir,
    tipo: valores.tipo,
    sem_serie: valores.sem_serie,
    numero_serie: valores.sem_serie ? null : valores.numero_serie,
    tensao: valores.tensao,
    servico_bling_id: valores.servico_bling_id,
    atualizado_por: eu.id,
  };
  let { error } = await supabase.from("maquinas").update({ ...mudancas, codigo_produto: valores.codigo_produto || null }).eq("id", id);
  if (semColunaCodigo(error)) ({ error } = await supabase.from("maquinas").update(mudancas).eq("id", id));
  if (error) {
    if (error.code === "23505") return { erro: "Já existe outra máquina com essa marca + série.", valores };
    return { erro: "Não foi possível salvar.", valores };
  }
  revalidatePath(`/maquinas/${id}`);
  redirect(`/maquinas/${id}?ok=${encodeURIComponent("Máquina atualizada.")}`);
}
