"use server";

import { hojeManaus } from "@/lib/atendimento";
import { relerSeAntiga, SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { lerCombinado } from "@/lib/cobranca-servidor";
import { orcamentoMudou, passosDoCombinado, type Combinado } from "@/lib/desconto";
import { conferirRecusa, momentoDa, type PedidoRecusa } from "@/lib/fechamento";
import { versoesParaVista } from "@/lib/ia-casos";
import { demolidorGrande, porteDaMaquina } from "@/lib/oficina";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { opcoesDeBusca } from "@/lib/oficina-setor";
import { listaExcecao } from "@/lib/orcamento-servidor";
import { diaManaus, ehManutencaoInviavel, lerPagamento, situacaoDoPainel, taxaAReceber } from "@/lib/painel";
import { proximoAberto } from "@/lib/painel-filtros";
import { cabecalhoDaOs } from "@/lib/revisao-ia-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial } from "@/lib/usuario";
import { lerResumo, type Resumo } from "../resumo/acoes";
import { decisaoLigada } from "@/lib/decisao";
import { fraseDoErro, impedeDesfazer, lerConfigDecisoes } from "@/lib/decisao-servidor";
import { lerFeriados } from "./feriados";

// Central de Fechamento. Nenhuma mensagem sai para o cliente daqui. Com a aprovação comercial ligada, a recusa vai ao
// Bling pela fila das OS; desligada, a tela mostra o que falta mudar lá. Só gestor e vendedor.
const valida = (id: number) => Number.isSafeInteger(id) && id > 0;

/** O que a recusa precisa saber da OS, lido na hora de gravar. */
async function lerParaRecusar(blingId: number) {
  const { data: os, error } = await clienteAdmin().from("os_bling")
    .select("numero, situacao_id, situacao_nome, contato_bling_id, observacoes_internas, total, totalServicos:bruto->totalServicos").eq("bling_id", blingId).maybeSingle();
  if (error || !os) return null;
  const obs = os.observacoes_internas as string | null, s = situacaoDoPainel(os.situacao_nome);
  const chave = ehManutencaoInviavel(obs) && ["negociacao", "recusadas"].includes(s.grupo) ? "inviavel" : s.chave;
  return {
    numero: String(os.numero), obs: obs ?? "", total: Number(os.total ?? 0), situacao: String(os.situacao_nome ?? ""), chave, contato: Number(os.contato_bling_id),
    encerrada: SITUACOES_FINAIS.includes(Number(os.situacao_id)), taxa: taxaAReceber(os.totalServicos as number | string | null, obs, lerPagamento(obs).pago),
  };
}
/** Recusa vale para quem está negociando e para a que já está recusada no Bling e ainda não foi remontada. */
const podeRecusar = (o: { chave: string; situacao: string; encerrada: boolean }) => !o.encerrada && (momentoDa(o) === "negociar" || o.chave === "nao_aprovada" || o.chave === "montar");

/** O que foi combinado e o que ainda falta pôr no Bling. `mudou`: o orçamento é outro, precisa refazer. */
export type CombinadoNaTela = { c: Combinado; mudou: boolean; passos: string[]; linhas?: string };
export type OsAberta =
  | { ok: true; resumo: Extract<Resumo, { tipo: "ok" }>; celular: string | null; kommo: string | null; semWhats: boolean; taxa: number; podeRecusar: boolean; vistas: { id: string; nome: string; etiqueta: string | null }[]; vistaCerta: boolean; aviso: string | null; combinado: CombinadoNaTela | null }
  | { ok: false; erro: string };
/** Tudo da OS para a mesa de fechamento. Relê do Bling (só leitura) se a cópia tem mais de 1 minuto. */
export async function abrirOs(blingId: number): Promise<OsAberta> {
  await exigirComercial();
  if (!valida(blingId)) return { ok: false, erro: "OS inválida." };
  const relida = await relerSeAntiga(blingId, 60);
  const [resumo, cab, o, excecao, c] = await Promise.all([lerResumo(blingId), cabecalhoDaOs(blingId), lerParaRecusar(blingId), listaExcecao(), lerCombinado(blingId).catch(() => "erro" as const)]);
  if (resumo.tipo !== "ok") return { ok: false, erro: resumo.mensagem };
  if (!o || c === "erro") return { ok: false, erro: "Não consegui ler a OS agora. Tente de novo." };
  // A mesma conta do orçamento: a soma dos itens, ou o total se ele for maior.
  const cheio = Math.max(o.total, resumo.itens.reduce((s, i) => s + i.quantidade * i.valor_unitario * (1 - i.desconto / 100), 0));
  const vista = await versoesParaVista(resumo.maquina).catch(() => ({ versoes: [], certa: false }));
  return {
    ok: true, resumo, celular: resumo.cliente.celular ?? cab.celular, kommo: cab.kommo, semWhats: excecao.has(o.contato), taxa: o.taxa, podeRecusar: podeRecusar(o),
    vistas: vista.versoes, vistaCerta: vista.certa, aviso: relida.erro ? `${relida.erro} Mostrando a última cópia.` : null,
    combinado: c && { c, mudou: orcamentoMudou(c, cheio), ...passosDoCombinado(c, o.total, o.obs) },
  };
}

export type DiaDeSaida = { iso: string; ocupacao: number | null; cheio: boolean };
/** Dias em que a oficina consegue remontar antes (a mesma conta da agenda). null = sem a agenda: a tela oferece os dias de loja. */
export async function diasDeSaida(blingId: number): Promise<DiaDeSaida[] | null> {
  await exigirComercial();
  if (!valida(blingId)) return null;
  try {
    const { of, q } = await quadroDaOficina();
    if (of.semSql || of.erro) return null;
    const { data } = await clienteAdmin().from("os_bling").select("equipamento").eq("bling_id", blingId).maybeSingle();
    const maquina = String(data?.equipamento ?? "").split(/\r?\n/)[0];
    return opcoesDeBusca(q, { id: blingId, porte: porteDaMaquina(maquina), demolidor: demolidorGrande(maquina) }, 8).map((d) => ({ iso: d.iso, ocupacao: d.depois, cheio: d.cheio }));
  } catch (e) {
    console.error("[fechamento] dias da oficina:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type RespostaRecusa = { ok: true; id: number; /** Vai sozinha ao Bling. */ naFila: boolean } | { ok: false; erro: string };
export async function recusar(blingId: number, p: PedidoRecusa): Promise<RespostaRecusa> {
  const usuario = await exigirComercial();
  if (!valida(blingId)) return { ok: false, erro: "OS inválida." };
  const admin = clienteAdmin(), hoje = hojeManaus();
  const [o, lista, cfg] = await Promise.all([lerParaRecusar(blingId), lerFeriados().catch(() => null), lerConfigDecisoes(admin).catch(() => "erro" as const)]);
  if (!o || !lista || cfg === "erro") return { ok: false, erro: "Não consegui ler a OS agora. Tente de novo." };
  if (!podeRecusar(o)) return { ok: false, erro: `A OS está em "${o.situacao}". Atualize a tela.` };
  const feriados = new Set(lista);
  const c = conferirRecusa(p ?? ({} as PedidoRecusa), o.taxa, hoje, feriados);
  if (!c.ok) return c;
  const r = c.recusa, negociando = momentoDa(o) === "negociar", naFila = Boolean(cfg && decisaoLigada(cfg, o.numero));
  // Aprovação já gravada de uma OS que voltou para a negociação no Bling: a recusa fica no lugar dela.
  const antiga = cfg ? (await admin.from("fechamento_aprovacoes").select("id").eq("bling_id", blingId).eq("envio", "feito").is("desfeito_em", null).maybeSingle()).data : null;
  const { data: id, error } = await admin.rpc("fechamento_recusar", {
    p_usuario: usuario.id,
    p: {
      bling_id: blingId, numero: o.numero, motivo: r.motivo, detalhe: r.detalhe, destino: r.destino, dia: r.dia, taxa: r.taxa, motoboy: r.motoboy, isenta: r.isenta, porque_isentou: r.porqueIsentou, pagamento: r.pagamento, fila_bling: naFila, substitui: antiga?.id ?? null,
      // O mesmo registro do Painel: quem negociava passa a "não vai consertar"; a já recusada sai da recuperação.
      ...(negociando ? { fila: "ap", resultado: "nao_vai", motivo_contato: r.motivo, volta: proximoAberto(hoje, feriados) } : { fila: "re", resultado: "nao_quer" }),
    },
  });
  if (error || id == null) {
    if (error?.code === "23505") return { ok: false, erro: "Esta recusa já está registrada. Atualize a tela." };
    const frase = fraseDoErro(error?.message ?? "");
    if (frase) return { ok: false, erro: frase };
    console.error("[fechamento] recusar:", error?.message);
    return { ok: false, erro: "Não consegui salvar. Tente de novo." };
  }
  return { ok: true, id: Number(id), naFila };
}

/** Quem registrou desfaz no mesmo dia; o gestor, em qualquer dia. A linha fica guardada como desfeita. */
export async function desfazerRecusa(id: number): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirComercial();
  if (!valida(id)) return { ok: false, erro: "Registro inválido." };
  const admin = clienteAdmin();
  const { data, error } = await admin.from("fechamento_recusas").select("*").eq("id", id).maybeSingle();
  if (error || !data) return { ok: false, erro: "Não consegui desfazer. Tente de novo." };
  if (data.desfeito_em) return { ok: true };
  if (usuario.perfil !== "gestor") {
    if (data.feito_por !== usuario.id) return { ok: false, erro: "Só quem registrou ou o gestor desfaz." };
    if (diaManaus(data.feito_em) !== hojeManaus()) return { ok: false, erro: "Depois do dia do registro, só o gestor desfaz." };
  }
  const impede = await impedeDesfazer(Number(data.bling_id), data.envio ?? "mao").catch(() => "Não consegui ler a OS no Bling agora. Tente de novo.");
  if (impede) return { ok: false, erro: impede };
  const { error: e2 } = await admin.rpc("fechamento_desfazer_recusa", { p_id: id, p_usuario: usuario.id });
  return e2 ? { ok: false, erro: fraseDoErro(e2.message) ?? "Não consegui desfazer. Tente de novo." } : { ok: true };
}
