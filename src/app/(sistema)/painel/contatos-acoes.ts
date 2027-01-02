"use server";

import { hojeManaus } from "@/lib/atendimento";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { decisaoLigada } from "@/lib/decisao";
import { lerConfigDecisoes } from "@/lib/decisao-servidor";
import { roboId } from "@/lib/chavinha-aviso";
import { diaManaus, ehManutencaoInviavel, situacaoDoPainel } from "@/lib/painel";
import { conferirContato, DECISOES, type Contato, type Pedido } from "@/lib/painel-contatos";
import { assuntoDe } from "@/lib/painel-filtros";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial } from "@/lib/usuario";
import { paraTela, type LinhaContato } from "./contatos";

// Registrar e desfazer o contato com o cliente. Grava só na nossa tabela: nada vai ao Bling e
// nenhuma mensagem sai para o cliente. Só gestor e vendedor.
export type RespostaContato = { ok: true; contato: Contato; aviso?: string } | { ok: false; erro: string };

export async function registrarContato(p: Pedido & { blingId: number }): Promise<RespostaContato> {
  const usuario = await exigirComercial();
  const blingId = Number(p?.blingId);
  if (!Number.isSafeInteger(blingId) || blingId <= 0) return { ok: false, erro: "OS inválida." };
  const admin = clienteAdmin();
  const [{ data: os, error }, { data: param }] = await Promise.all([
    admin.from("os_bling").select("numero, situacao_id, situacao_nome, observacoes_internas").eq("bling_id", blingId).maybeSingle(),
    admin.from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle(),
  ]);
  if (error || !os) return { ok: false, erro: "Não consegui ler a OS agora. Tente de novo." };
  // A situação pode ter mudado no Bling com a tela aberta: a resposta tem de servir para a de agora.
  const s = situacaoDoPainel(os.situacao_nome);
  const chave = ehManutencaoInviavel(os.observacoes_internas) && ["negociacao", "recusadas"].includes(s.grupo) ? "inviavel" : s.chave;
  if (SITUACOES_FINAIS.includes(Number(os.situacao_id)) || assuntoDe({ chave, situacao: os.situacao_nome }) !== p.fila) return { ok: false, erro: `A OS mudou para "${os.situacao_nome}". Atualize a tela.` };
  const feriados = new Set(Array.isArray(param?.valor) ? (param.valor as unknown[]).map(String) : []);
  const c = conferirContato(p, hojeManaus(), feriados);
  if (!c.ok) return c;
  if (DECISOES.includes(p.resultado)) {
    const cfg = await lerConfigDecisoes(admin).catch(() => "erro" as const);
    if (cfg === "erro") return { ok: false, erro: "Não consegui salvar. Tente de novo." };
    if (cfg && decisaoLigada(cfg, os.numero)) return { ok: false, erro: "Aprovação e recusa agora são feitas só na Central de Fechamento." };
  }

  const { data, error: e2 } = await admin.from("painel_contatos")
    .insert({ bling_id: blingId, numero: os.numero, fila: p.fila, resultado: p.resultado, dia: c.dia, motivo: c.motivo, obs: c.obs, volta_em: c.volta, feito_por: usuario.id, ...(c.objecoes.length ? { objecoes: c.objecoes } : {}) })
    .select("*").single();
  if (e2 || !data) { console.error("[painel] registrar contato:", e2?.message); return { ok: false, erro: "Não consegui salvar. Tente de novo." }; }
  const aviso = p.resultado === "nao_espera" || p.resultado === "gestor" ? await avisarGestor(String(os.numero), usuario, p.resultado, c.obs) : undefined;
  return { ok: true, contato: paraTela(data as LinhaContato, new Map([[usuario.id, usuario.nome]])), aviso };
}

/** "Não aceita esperar" e "Preciso do gestor": o gestor recebe na Chavinha (aviso interno). O registro já está salvo, então só conta o que houve. */
async function avisarGestor(numero: string, quem: { id: string; nome: string; perfil: string }, resultado: string, obs: string | null): Promise<string> {
  if (quem.perfil === "gestor") return "";
  try {
    const admin = clienteAdmin();
    const { data, error } = await admin.from("usuarios").select("id").eq("ativo", true).eq("perfil", "gestor");
    if (error || !data?.length) throw new Error(error?.message ?? "nenhum gestor ativo");
    // O pedido de ajuda vai em nome de quem pediu: a resposta do gestor volta para a pessoa, e não para o sistema.
    const pedido = resultado === "gestor", autor = pedido ? quem.id : await roboId(admin);
    const texto = pedido ? `OS ${numero}: preciso de você. ${obs}` : `OS ${numero}: o cliente não aceita esperar a nova data (registrado por ${quem.nome}).${obs ? ` ${obs}` : ""}`;
    for (const g of data) {
      const { error: e } = await admin.rpc("chavinha_aviso_sistema", {
        p_robo: autor, p_para: g.id, p_texto: texto.slice(0, 1000), p_nivel: "normal", p_os: numero, p_tela: "/painel",
      });
      if (e) throw new Error(e.message);
    }
    return "Marcus avisado na Chavinha.";
  } catch (e) {
    console.error("[painel] aviso ao gestor:", numero, e instanceof Error ? e.message : e);
    return "Não consegui avisar o Marcus: fale com ele.";
  }
}

/** Desfaz um registro do mesmo dia: cada um o seu; o gestor, qualquer um. A linha fica guardada como desfeita. */
export async function desfazerContato(id: number): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirComercial();
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, erro: "Registro inválido." };
  const admin = clienteAdmin();
  const { data, error } = await admin.from("painel_contatos").select("feito_por, feito_em, desfeito_em").eq("id", id).maybeSingle();
  if (error || !data) return { ok: false, erro: "Não consegui desfazer. Tente de novo." };
  if (data.desfeito_em) return { ok: true };
  if (data.feito_por !== usuario.id && usuario.perfil !== "gestor") return { ok: false, erro: "Só quem registrou ou o gestor desfaz." };
  if (diaManaus(data.feito_em) !== hojeManaus()) return { ok: false, erro: "Só dá para desfazer no mesmo dia. Registre um contato novo." };
  const { error: e2 } = await admin.from("painel_contatos").update({ desfeito_em: new Date().toISOString(), desfeito_por: usuario.id }).eq("id", id).is("desfeito_em", null);
  return e2 ? { ok: false, erro: "Não consegui desfazer. Tente de novo." } : { ok: true };
}
