"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { etiquetaBase64, estadoDoTrabalho, TEXTO_ESTADO, type EstadoEtiqueta } from "@/lib/etiqueta";
import { argoxConectada, enviarEtiqueta, estadoNoPrintnode, printnodeConfigurado } from "@/lib/printnode";

// Reimprimir a etiqueta da OS na Argox. Só a etiqueta: não passa pelo Make e não reenvia
// boas-vindas ao cliente. Todo usuário ativo pode; cada pedido fica em etiquetas_impressas.

export type Reimpressao = { id: string | null; estado: EstadoEtiqueta; texto: string; detalhe?: string };

function resposta(id: string | null, estado: EstadoEtiqueta, detalhe?: string): Reimpressao {
  return { id, estado, texto: TEXTO_ESTADO[estado], detalhe };
}

export async function reimprimirEtiqueta(blingId: number): Promise<Reimpressao> {
  const usuario = await usuarioAtual();
  if (!Number.isSafeInteger(blingId)) return resposta(null, "falhou", "OS inválida.");
  if (!printnodeConfigurado()) return resposta(null, "falhou", "A chave do PrintNode não está configurada neste endereço do sistema.");
  const admin = clienteAdmin();

  const { data: os } = await admin
    .from("os_bling")
    .select("bling_id, numero, data, equipamento, cliente:bruto->contato->>nome")
    .eq("bling_id", blingId)
    .maybeSingle();
  if (!os) return resposta(null, "falhou", "Não achei esta OS na cópia do Bling.");

  // Clique duplo: se já há uma reimpressão desta OS em andamento nos últimos 20 s, mostra ela.
  const { data: recente } = await admin
    .from("etiquetas_impressas")
    .select("id, estado")
    .eq("bling_id", blingId)
    .in("estado", ["enviando", "na_fila"])
    .gte("criado_em", new Date(Date.now() - 20_000).toISOString())
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recente) return resposta(recente.id, recente.estado as EstadoEtiqueta, "Já pedida há pouco; acompanhando.");

  const { data: reg, error } = await admin
    .from("etiquetas_impressas")
    .insert({ bling_id: blingId, numero: String(os.numero), usuario_id: usuario.id, usuario_nome: usuario.nome })
    .select("id")
    .single();
  if (error || !reg) return resposta(null, "falhou", "Não consegui registrar o pedido no banco (o SQL das etiquetas já foi rodado no Supabase?).");

  const fechar = async (estado: EstadoEtiqueta, detalhe: string | null, trabalho?: number | null) => {
    await admin.from("etiquetas_impressas")
      .update({ estado, detalhe: detalhe?.slice(0, 500) ?? null, trabalho_id: trabalho ?? null, atualizado_em: new Date().toISOString() })
      .eq("id", reg.id);
    return resposta(reg.id, estado, detalhe ?? undefined);
  };

  const pc = await argoxConectada();
  if (pc.conectada === false) return fechar("sem_conexao", `Não enviei: ${pc.detalhe}. Ligue o computador da Argox (e a internet dele) e tente de novo.`);

  const envio = await enviarEtiqueta(`OS ${os.numero}`, etiquetaBase64({ numero: String(os.numero), data: os.data, cliente: os.cliente as string | null, equipamento: os.equipamento }));
  if (!envio.trabalho) return fechar("falhou", envio.erro);
  return fechar("na_fila", null, envio.trabalho);
}

/** A tela chama de tempos em tempos até a etiqueta sair ou falhar. */
export async function acompanharEtiqueta(id: string): Promise<Reimpressao> {
  await usuarioAtual();
  const admin = clienteAdmin();
  const { data: reg } = await admin.from("etiquetas_impressas").select("id, estado, trabalho_id, detalhe").eq("id", id).maybeSingle();
  if (!reg) return resposta(null, "falhou", "Pedido não encontrado.");
  if (reg.estado !== "na_fila" || !reg.trabalho_id) return resposta(reg.id, reg.estado as EstadoEtiqueta, reg.detalhe ?? undefined);
  const estado = estadoDoTrabalho(await estadoNoPrintnode(Number(reg.trabalho_id)));
  if (estado !== reg.estado) {
    const detalhe = estado === "falhou" ? "O PrintNode desistiu do trabalho (erro ou validade de 10 min vencida)." : null;
    await admin.from("etiquetas_impressas").update({ estado, detalhe, atualizado_em: new Date().toISOString() }).eq("id", reg.id);
    return resposta(reg.id, estado, detalhe ?? undefined);
  }
  return resposta(reg.id, estado);
}
