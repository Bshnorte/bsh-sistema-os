"use server";

import { exigirGestor } from "@/lib/usuario";
import { ErroBling } from "@/lib/bling";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { kommoConfigurado } from "@/lib/kommo-api";
import { CONTATO_KOMMO_ENSAIO, pedidoKommo } from "@/lib/kommo-envio";
import { enviarBoasVindasPeloKommo, enviarOrcamentoPeloKommo, mensagensQueSairam, type Passo } from "@/lib/kommo-envio-nucleo";
import { linkLeadKommo } from "@/lib/kommo";
import { reimprimirEtiqueta } from "../etiqueta/acoes";
import { lerOsDoEnsaio } from "./dados";

export type EstadoEnsaio = {
  passos: Passo[];
  leadId?: number | null;
  linkLead?: string;
  /** Segundos (Unix) de quando o salesbot foi pedido: para conferir o que saiu depois. */
  desde?: number;
  saidas?: string;
  /** Quantas mensagens devem sair (boas-vindas = 2, orçamento = 1). */
  esperado?: number;
};

/** "Rodar ensaio": etiqueta (se marcada) + lead + texto + salesbot. Só o gestor, só TESTE BSH. */
export async function rodarEnsaio(_antes: EstadoEnsaio, form: FormData): Promise<EstadoEnsaio> {
  await exigirGestor();
  const passos: Passo[] = [];
  if (!kommoConfigurado()) return { passos: [{ nome: "Kommo", ok: false, detalhe: "KOMMO_TOKEN não configurado neste endereço do sistema." }] };

  let os;
  try {
    os = await lerOsDoEnsaio(String(form.get("numero") ?? ""));
  } catch (e) {
    return { passos: [{ nome: "OS no Bling", ok: false, detalhe: e instanceof ErroBling ? mensagemErroBling(e) : e instanceof Error ? e.message : "erro inesperado" }] };
  }
  if (os.bloqueios.length) return { passos: [{ nome: "OS no Bling", ok: false, detalhe: os.bloqueios.join(" ") }] };
  passos.push({ nome: "OS no Bling", ok: true, detalhe: `OS ${os.numero} (${os.situacao}), cliente ${os.cliente}, serviço R$ ${os.valorServico.toFixed(2)}.` });

  if (form.get("etiqueta") === "1") {
    try {
      const r = await reimprimirEtiqueta(os.blingId);
      passos.push({ nome: "Etiqueta na Argox", ok: r.estado === "na_fila" || r.estado === "impressa", detalhe: `${r.texto}${r.detalhe ? ` ${r.detalhe}` : ""}` });
    } catch (e) {
      passos.push({ nome: "Etiqueta na Argox", ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    }
  } else {
    passos.push({ nome: "Etiqueta na Argox", ok: true, detalhe: "Não pedida neste ensaio." });
  }

  const desde = Math.floor(Date.now() / 1000) - 5;
  try {
    const r = await enviarBoasVindasPeloKommo(pedidoKommo, {
      numero: os.numero, contatoKommoId: CONTATO_KOMMO_ENSAIO, mensagem: os.mensagem, combinado: os.combinado, reenviar: form.get("reenviar") === "1",
    });
    passos.push(...r.passos);
    return { passos, leadId: r.leadId, linkLead: r.leadId ? linkLeadKommo(r.leadId) : undefined, desde: r.ok ? desde : undefined };
  } catch (e) {
    passos.push({ nome: "Kommo", ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    return { passos };
  }
}

/** "Conferir o que saiu": conta as mensagens que o Kommo registrou como enviadas pelo chat. */
export async function conferirSaida(leadId: number, desde: number, esperado = 2): Promise<string> {
  await exigirGestor();
  if (!Number.isSafeInteger(leadId) || !Number.isSafeInteger(desde)) return "Dados inválidos.";
  try {
    const n = await mensagensQueSairam(pedidoKommo, leadId, CONTATO_KOMMO_ENSAIO, desde);
    if (n === 0) return "O Kommo ainda não registrou mensagem saindo. Espere 1 minuto e confira de novo (ou veja no lead).";
    return `O Kommo registrou ${n} mensagem(ns) saindo pelo chat (esperado: ${esperado === 1 ? "1, o orçamento" : "2, boas-vindas e Combinado"}). Confira no seu celular se chegaram.`;
  } catch (e) {
    return e instanceof Error ? e.message : "erro inesperado";
  }
}

/** "Rodar ensaio do orçamento": grava o orçamento no lead e leva para Orçamento enviado. Só o gestor, só TESTE BSH.
 *  Não mexe na situação da OS no Bling (fica em Orçada) e não imprime nada. */
export async function rodarEnsaioOrcamento(_antes: EstadoEnsaio, form: FormData): Promise<EstadoEnsaio> {
  await exigirGestor();
  if (!kommoConfigurado()) return { passos: [{ nome: "Kommo", ok: false, detalhe: "KOMMO_TOKEN não configurado neste endereço do sistema." }] };
  let os;
  try {
    os = await lerOsDoEnsaio(String(form.get("numero") ?? ""));
  } catch (e) {
    return { passos: [{ nome: "OS no Bling", ok: false, detalhe: e instanceof ErroBling ? mensagemErroBling(e) : e instanceof Error ? e.message : "erro inesperado" }] };
  }
  if (os.orcamento.bloqueios.length) return { passos: [{ nome: "OS no Bling", ok: false, detalhe: os.orcamento.bloqueios.join(" ") }] };
  const passos: Passo[] = [{ nome: "OS no Bling", ok: true, detalhe: `OS ${os.numero} (${os.situacao}), cliente ${os.cliente}, total R$ ${os.orcamento.total.toFixed(2)}.` }];
  const desde = Math.floor(Date.now() / 1000) - 5;
  try {
    const r = await enviarOrcamentoPeloKommo(pedidoKommo, { numero: os.numero, contatoKommoId: CONTATO_KOMMO_ENSAIO, mensagem: os.orcamento.mensagem, reenviar: form.get("reenviar") === "1" });
    passos.push(...r.passos);
    return { passos, leadId: r.leadId, linkLead: r.leadId ? linkLeadKommo(r.leadId) : undefined, desde: r.ok ? desde : undefined, esperado: 1 };
  } catch (e) {
    passos.push({ nome: "Kommo", ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    return { passos };
  }
}
