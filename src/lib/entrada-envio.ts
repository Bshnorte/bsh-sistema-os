import "server-only";
import { blingGet } from "@/lib/bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { kommoConfigurado } from "@/lib/kommo-api";
import { contatoParaEnvio, pedidoKommo } from "@/lib/kommo-envio";
import { avisarFalhaNaChavinha } from "@/lib/chavinha-aviso";
import { enviarBoasVindasPeloKommo, entregaDesde, luzEntrega } from "@/lib/kommo-envio-nucleo";
import { pessoaDeContato, semWhatsappPorExcecao, temMarcaBshFlow } from "@/lib/os-para-bling";
import { naListaDeExcecao } from "@/lib/orcamento-servidor";
import { pareceGarantia, saudacaoOrcamento, textoBoasVindas, textoBoasVindasGarantia, textoCombinado } from "@/lib/mensagens-cliente";
import { acompanharEtiqueta, reimprimirEtiqueta } from "@/app/(sistema)/etiqueta/acoes";
import { completarOs, importarUmaOs } from "@/lib/bling-importacao";

// Pedaço 1 do BSH Flow sem o Make (modelo "Confirmar e gravar com luzes", aprovado por Marcus
// em 21/12/2026): depois de gravar e CONFERIR a OS no Bling, o próprio sistema imprime a etiqueta
// e manda as boas-vindas pelo Kommo, e guarda as 4 luzes em envios_os.
//
// VIRADA (testes de 21 a 23/12/2026): vale para todos os clientes. Toda OS gravada pelo sistema
// leva a marca BSH FLOW nas obs internas e o Make pula. OS sem a marca (aberta direto no Bling ou
// gravada antes da virada) continua no botão do Make, que fica de reserva.
// Empresa da lista de exceção: só a etiqueta, a não ser que a OS tenha pessoa de contato.

export type Luz = "cinza" | "amarela" | "verde" | "vermelha";
export type EnvioOs = {
  id: string; ordem_id: string | null; bling_id: number; numero: string; cliente: string | null; formato: string | null;
  kommo_contato_id: number | null; lead_id: number | null;
  luz_bling: Luz; detalhe_bling: string | null; luz_etiqueta: Luz; detalhe_etiqueta: string | null; etiqueta_id: string | null;
  luz_mensagem: Luz; detalhe_mensagem: string | null; luz_entrega: Luz; detalhe_entrega: string | null;
  enviado_em: string | null; envios: number; avisado_a_mao_por: string | null; avisado_a_mao_em: string | null; criado_em: string;
};
const CAMPOS = "id, ordem_id, bling_id, numero, cliente, formato, kommo_contato_id, lead_id, luz_bling, detalhe_bling, luz_etiqueta, detalhe_etiqueta, etiqueta_id, luz_mensagem, detalhe_mensagem, luz_entrega, detalhe_entrega, enviado_em, envios, avisado_a_mao_por, avisado_a_mao_em, criado_em";

type ItemApi = { valorTotal?: number; valorUnitario?: number };
type OsApi = {
  id: number; numero?: string | number; contato?: { id?: number; nome?: string };
  equipamento?: string; descricaoProblema?: string; observacoes?: string; observacoesInternas?: string; observacoesServico?: string;
  servicos?: ItemApi[]; totalServicos?: number;
};

export type OsParaMensagem = {
  numero: string; cliente: string;
  /** A OS é do sistema (marca BSH FLOW): o Make não envia, então falha = vermelho + Chavinha. */
  pelosistema: boolean;
  /** Para onde vai e por quê (pessoa de contato, contato novo...). */
  destino: string; formato: "normal" | "garantia"; mensagem: string; combinado: string;
  /** Contato do Kommo para onde vai (null = não envia pelo sistema). */
  kommoContatoId: number | null;
  /** Por que não envia (sem serviço, sem celular...): luz vermelha e Chavinha. */
  motivo: string | null;
  /** Não é para enviar (lista de exceção): luz cinza, sem alarme. */
  semWhatsapp: string | null;
};

const corta = (t: string | null | undefined) => (t ? t.slice(0, 500) : t ?? null);
const hora = (d = new Date()) => d.toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });

/** Lê a OS do Bling e decide o texto e para quem vai. */
export async function lerOsParaMensagem(blingId: number): Promise<OsParaMensagem> {
  const os = (await blingGet<{ data?: OsApi }>(`/ordens/servico/${blingId}`)).data;
  if (!os) throw new Error("O Bling não devolveu a OS.");
  const contatoId = Number(os.contato?.id ?? 0);
  const contato = contatoId ? (await blingGet<{ data?: { nome?: string; fantasia?: string; celular?: string; telefone?: string } }>(`/contatos/${contatoId}`)).data : undefined;
  const nome = String(contato?.nome ?? os.contato?.nome ?? "").trim();
  const saudacao = saudacaoOrcamento(nome, contato?.fantasia);
  const valorServico = Number(os.totalServicos ?? 0) || (os.servicos ?? []).reduce((s, i) => s + Number(i.valorTotal ?? i.valorUnitario ?? 0), 0);
  const garantia = pareceGarantia(os.equipamento, os.descricaoProblema, os.observacoes, os.observacoesServico, os.observacoesInternas);
  const dados = { numero: String(os.numero ?? ""), cliente: saudacao, equipamento: os.equipamento ?? "", problema: os.descricaoProblema ?? "" };
  const mensagem = garantia ? textoBoasVindasGarantia({ ...dados, valorServico }) : textoBoasVindas(dados);
  const combinado = garantia ? "" : textoCombinado(valorServico);

  const pelosistema = temMarcaBshFlow(os.observacoesInternas);
  // Pessoa de contato da OS (linha "WHATSAPP: 92999998743 (NOME)") vem antes do cadastro.
  const pessoa = pessoaDeContato(os.observacoesInternas);
  let semWhatsapp: string | null = null;
  let kommoContatoId: number | null = null;
  let motivo: string | null = null;
  let destino = "";
  if (!pelosistema) {
    motivo = "Esta OS não tem a marca BSH FLOW: a etiqueta e as boas-vindas dela saem pelo botão do Make.";
  } else if (semWhatsappPorExcecao(await naListaDeExcecao(contatoId), pessoa?.celular)) {
    semWhatsapp = "Empresa da lista de exceção: não recebe WhatsApp. Nada foi enviado.";
  } else if (!(valorServico > 0)) {
    motivo = "OS sem valor de serviço: a taxa sairia R$ 0,00. Avise o cliente à mão.";
  } else if (!String(os.descricaoProblema ?? "").trim()) {
    motivo = "OS sem problema relatado. Avise o cliente à mão.";
  } else {
    const celular = pessoa?.celular || contato?.celular || contato?.telefone || "";
    const c = await contatoParaEnvio(celular, pessoa?.nome || nome, { clientesReais: true });
    kommoContatoId = c.contatoId;
    motivo = c.motivo;
    const fone = celular.replace(/\D/g, "");
    destino = `${pessoa ? `pessoa de contato ${pessoa.nome || "sem nome"}` : `celular do cadastro de ${nome}`} ${fone || "(sem número)"}${c.detalhe ? `, ${c.detalhe}` : ""}`;
  }
  return { numero: dados.numero, cliente: nome, pelosistema, destino, formato: garantia ? "garantia" : "normal", mensagem, combinado, kommoContatoId, motivo, semWhatsapp };
}

async function atualizar(id: string, campos: Partial<Record<string, unknown>>) {
  const { error } = await clienteAdmin().from("envios_os").update({ ...campos, atualizado_em: new Date().toISOString() }).eq("id", id);
  if (error) console.error("envios_os", id, error.message);
}

/** Avisa na Chavinha e escreve no detalhe da luz quem foi avisado de verdade. */
async function avisarFalha(id: string, coluna: "detalhe_etiqueta" | "detalhe_mensagem" | "detalhe_entrega", detalhe: string | null, numero: string, texto: string) {
  const frase = await avisarFalhaNaChavinha(numero, texto);
  await atualizar(id, { [coluna]: `${(detalhe ?? "").slice(0, 380)} ${frase}`.trim().slice(0, 500) });
}

/** Etiqueta: usa a mesma reimpressão do botão Reimprimir (fica em etiquetas_impressas). */
/**
 * A etiqueta lê a cópia local do Bling (os_bling), que só pega OS novas na releitura de 5 min.
 * Logo depois de gravar, a OS ainda não está lá: copia ela agora (1 leitura no Bling).
 */
async function garantirNaCopia(blingId: number) {
  const admin = clienteAdmin();
  const { data } = await admin.from("os_bling").select("bling_id").eq("bling_id", blingId).maybeSingle();
  if (data) return;
  const id = await importarUmaOs(admin, { id: blingId });
  if (id) await completarOs(admin, [id]).catch((e) => console.error("completarOs", blingId, e instanceof Error ? e.message : e));
}

async function imprimir(id: string, blingId: number, numero: string) {
  let falha: string | null = null;
  try {
    await garantirNaCopia(blingId);
    const r = await reimprimirEtiqueta(blingId);
    const luz: Luz = r.estado === "impressa" ? "verde" : r.estado === "na_fila" || r.estado === "enviando" ? "amarela" : "vermelha";
    const detalhe = corta(`${r.texto}${r.detalhe ? ` ${r.detalhe}` : ""}`);
    await atualizar(id, { luz_etiqueta: luz, etiqueta_id: r.id, detalhe_etiqueta: detalhe });
    if (luz === "vermelha") falha = detalhe;
  } catch (e) {
    falha = corta(e instanceof Error ? e.message : "erro inesperado");
    await atualizar(id, { luz_etiqueta: "vermelha", detalhe_etiqueta: falha });
  }
  if (falha) await avisarFalha(id, "detalhe_etiqueta", falha, numero, `etiqueta não imprimiu (${falha})`);
}

/**
 * O Kommo roda 1 salesbot por conversa: um novo corta o anterior (o Combinado da OS 95020 se
 * perdeu assim em 14/12). Duas OS seguidas do mesmo contato esperam 15 s uma da outra.
 */
const ESPERA_MESMO_CONTATO_MS = 15_000;
async function esperarVezDoContato(id: string, contatoId: number) {
  const { data } = await clienteAdmin().from("envios_os").select("enviado_em").eq("kommo_contato_id", contatoId).neq("id", id)
    .gte("enviado_em", new Date(Date.now() - ESPERA_MESMO_CONTATO_MS).toISOString()).order("enviado_em", { ascending: false }).limit(1);
  const ultimo = (data as { enviado_em: string }[] | null)?.[0]?.enviado_em;
  const falta = ultimo ? Date.parse(ultimo) + ESPERA_MESMO_CONTATO_MS - Date.now() : 0;
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
}

async function enviarMensagem(id: string, os: OsParaMensagem, envios: number, reenviar: boolean): Promise<boolean> {
  await esperarVezDoContato(id, os.kommoContatoId!);
  const desde = new Date();
  try {
    const r = await enviarBoasVindasPeloKommo(pedidoKommo, { numero: os.numero, contatoKommoId: os.kommoContatoId!, mensagem: os.mensagem, combinado: os.combinado, reenviar });
    const ultimo = r.passos.at(-1);
    if (r.ok) {
      await atualizar(id, {
        lead_id: r.leadId, luz_mensagem: "verde", detalhe_mensagem: corta(`${os.formato === "garantia" ? "Boas-vindas de garantia" : "Boas-vindas + Combinado"} saiu pelo Kommo${os.destino ? ` (${os.destino})` : ""} · ${hora(desde)}`),
        luz_entrega: "amarela", detalhe_entrega: "Aguardando o WhatsApp confirmar.", enviado_em: desde.toISOString(), envios: envios + 1,
      });
      return true;
    }
    const texto = corta(`${ultimo?.nome}: ${ultimo?.detalhe}`);
    await atualizar(id, { lead_id: r.leadId, luz_mensagem: r.jaEnviada ? "verde" : "vermelha", detalhe_mensagem: texto });
    if (!r.jaEnviada) await avisarFalha(id, "detalhe_mensagem", texto, os.numero, `mensagem não saiu (${texto})`);
    return Boolean(r.jaEnviada);
  } catch (e) {
    const texto = corta(e instanceof Error ? e.message : "erro inesperado");
    await atualizar(id, { luz_mensagem: "vermelha", detalhe_mensagem: texto });
    await avisarFalha(id, "detalhe_mensagem", texto, os.numero, `mensagem não saiu (${texto})`);
    return false;
  }
}

export type ResultadoAviso = { envioId: string | null; texto: string };

/**
 * Depois de "Confirmar e gravar" com a gravação CONFERIDA: etiqueta + boas-vindas.
 * Nunca lança erro (a OS já está gravada); o que falhar fica na luz vermelha.
 */
export async function avisarEntrada(ordemId: string, blingId: number, numero: string, usuarioId: string): Promise<ResultadoAviso> {
  let os: OsParaMensagem;
  try {
    os = await lerOsParaMensagem(blingId);
  } catch (e) {
    const texto = `etiqueta e boas-vindas não saíram: não consegui preparar o envio (${e instanceof Error ? e.message : "erro"})`;
    return { envioId: null, texto: `Atenção: ${texto}. Use "Imprimir e avisar agora". ${await avisarFalhaNaChavinha(numero, texto)}` };
  }
  // OS sem a marca BSH FLOW: o Make cuida.
  if (!os.pelosistema) return { envioId: null, texto: os.motivo ?? "Use o botão do Make." };
  const semEnvio = os.semWhatsapp ? null : !kommoConfigurado() ? "KOMMO_TOKEN não configurado." : os.motivo || (!os.kommoContatoId ? "Sem contato no Kommo." : null);

  const admin = clienteAdmin();
  const { data: novo, error } = await admin.from("envios_os").insert({
    ordem_id: ordemId, bling_id: blingId, numero: os.numero || numero, cliente: os.cliente, formato: os.formato,
    kommo_contato_id: os.kommoContatoId, luz_bling: "verde", detalhe_bling: `Nº ${os.numero || numero} · conferida no Bling · ${hora()}`,
    luz_etiqueta: "amarela", luz_mensagem: os.semWhatsapp ? "cinza" : semEnvio ? "vermelha" : "amarela", detalhe_mensagem: os.semWhatsapp ? os.semWhatsapp : semEnvio ? corta(`Não enviada: ${semEnvio}`) : corta(os.destino ? `Enviando para ${os.destino}` : null),
    criado_por: usuarioId,
  }).select("id").single();
  // Já existe linha desta OS: nunca envia de novo sozinho (o Reenviar é manual).
  if (error || !novo) return { envioId: null, texto: /duplicate|unique/i.test(error?.message ?? "") ? "Esta OS já tinha envio registrado: nada foi enviado de novo." : 'Não consegui registrar o envio: nada saiu. Use "Imprimir e avisar agora".' };

  await imprimir(novo.id, blingId, os.numero || numero);
  if (os.semWhatsapp) return { envioId: novo.id, texto: `Etiqueta pedida. ${os.semWhatsapp}` };
  if (semEnvio) {
    await avisarFalha(novo.id, "detalhe_mensagem", `Não enviada: ${semEnvio}`, os.numero || numero, `boas-vindas não enviadas (${semEnvio})`);
    return { envioId: novo.id, texto: `Etiqueta pedida. Boas-vindas NÃO enviadas: ${semEnvio}` };
  }
  await enviarMensagem(novo.id, os, 0, false);
  return { envioId: novo.id, texto: "Etiqueta e boas-vindas pedidas pelo sistema: acompanhe as luzes." };
}

/** Gravada mas não conferida: nada sai, e o Make também pula. Avisa quem pode resolver. */
export function avisarNaoConferida(numero: string): Promise<string> {
  return avisarFalhaNaChavinha(numero, 'a gravação não pôde ser confirmada, então etiqueta e boas-vindas estão paradas. Resolva em "Gravações para conferir" e use "Imprimir e avisar agora"');
}

/**
 * "Imprimir e avisar agora": OS já gravada cujo envio não começou (gravação só conferida depois,
 * ou a tela caiu no meio). Só com a gravação conferida; avisarEntrada nunca envia duas vezes.
 */
export async function avisarDepois(ordemId: string, usuarioId: string): Promise<ResultadoAviso> {
  const { data, error } = await clienteAdmin().from("gravacoes_bling").select("bling_os_id, bling_numero, conferencia")
    .eq("ordem_id", ordemId).eq("acao", "criar").eq("situacao", "ok").order("id", { ascending: false }).limit(1).maybeSingle();
  if (error || !data?.bling_os_id) return { envioId: null, texto: "Não achei a gravação desta OS no Bling. Nada foi enviado." };
  if (data.conferencia !== "confirmada" && data.conferencia !== "aceita") {
    return { envioId: null, texto: 'A gravação desta OS ainda não foi conferida. O gestor resolve em Gravar no Bling, no quadro "Gravações para conferir"; depois aperte de novo. Nada foi enviado.' };
  }
  return avisarEntrada(ordemId, Number(data.bling_os_id), String(data.bling_numero ?? ""), usuarioId);
}

export async function lerEnvio(id: string): Promise<EnvioOs | null> {
  const { data } = await clienteAdmin().from("envios_os").select(CAMPOS).eq("id", id).maybeSingle();
  return (data as EnvioOs | null) ?? null;
}

/** Envio de uma OS pelo atendimento (o mais recente), para o Atendimento mostrar as luzes. */
export async function envioDaOrdem(ordemId: string): Promise<EnvioOs | null> {
  const { data } = await clienteAdmin().from("envios_os").select(CAMPOS).eq("ordem_id", ordemId).order("criado_em", { ascending: false }).limit(1).maybeSingle();
  return (data as EnvioOs | null) ?? null;
}

/** A tela chama de tempos em tempos: etiqueta (PrintNode) e entrega (WhatsApp). */
export async function conferirLuzes(id: string): Promise<EnvioOs | null> {
  const e = await lerEnvio(id);
  if (!e) return null;
  if (e.luz_etiqueta === "amarela" && e.etiqueta_id) {
    const r = await acompanharEtiqueta(e.etiqueta_id);
    const luz: Luz = r.estado === "impressa" ? "verde" : r.estado === "na_fila" || r.estado === "enviando" ? "amarela" : "vermelha";
    if (luz !== e.luz_etiqueta) {
      const detalhe = corta(luz === "verde" ? `Impressa na Argox · ${hora()}` : `${r.texto}${r.detalhe ? ` ${r.detalhe}` : ""}`);
      await atualizar(id, { luz_etiqueta: luz, detalhe_etiqueta: detalhe });
      if (luz === "vermelha") await avisarFalha(id, "detalhe_etiqueta", detalhe, e.numero, `etiqueta não imprimiu (${detalhe})`);
    }
  }
  if (e.luz_entrega === "amarela" && e.enviado_em && e.lead_id && e.kommo_contato_id) {
    try {
      const desde = Math.floor(Date.parse(e.enviado_em) / 1000) - 5;
      const r = await entregaDesde(pedidoKommo, e.kommo_contato_id, e.lead_id, desde);
      const esperadas = e.formato === "garantia" ? 1 : 2;
      const luz = luzEntrega(r, esperadas);
      await atualizar(id, { luz_entrega: luz, detalhe_entrega: corta(luz === "verde" ? `${r.detalhe} · ${hora()}` : r.detalhe) });
      if (luz === "vermelha") await avisarFalha(id, "detalhe_entrega", r.detalhe, e.numero, `o WhatsApp não entregou (${r.detalhe})`);
    } catch (err) {
      await atualizar(id, { detalhe_entrega: corta(`Não consegui conferir agora (${err instanceof Error ? err.message : "erro"}).`) });
    }
  }
  return lerEnvio(id);
}

/** Reenviar: só a mensagem (não reimprime, não regrava). Se já tinha saído, exige confirmação. */
export async function reenviarMensagem(id: string, confirmado: boolean): Promise<{ ok: boolean; texto: string }> {
  const e = await lerEnvio(id);
  if (!e) return { ok: false, texto: "Envio não encontrado." };
  if (e.luz_mensagem === "verde" && e.luz_entrega !== "vermelha" && !confirmado) return { ok: false, texto: "A mensagem já saiu para esta OS. Confirme se quer mandar de novo." };
  const os = await lerOsParaMensagem(e.bling_id);
  if (os.semWhatsapp) return { ok: false, texto: os.semWhatsapp };
  if (os.motivo || !os.kommoContatoId) return { ok: false, texto: os.motivo ?? "Sem contato no Kommo." };
  await atualizar(id, { kommo_contato_id: os.kommoContatoId, luz_mensagem: "amarela", luz_entrega: "cinza", detalhe_entrega: null });
  await enviarMensagem(id, os, e.envios, true);
  return { ok: true, texto: "Mensagem reenviada: acompanhe as luzes." };
}

export async function reimprimirDoEnvio(id: string): Promise<void> {
  const e = await lerEnvio(id);
  if (e) await imprimir(id, e.bling_id, e.numero);
}

export async function marcarAvisadoAMao(id: string, quem: string): Promise<void> {
  await atualizar(id, { avisado_a_mao_por: quem.slice(0, 80), avisado_a_mao_em: new Date().toISOString() });
}

/** Envios de hoje (Manaus), vermelhos primeiro. */
export async function enviosDeHoje(): Promise<EnvioOs[]> {
  const agora = new Date();
  const dia = agora.toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const { data } = await clienteAdmin().from("envios_os").select(CAMPOS).gte("criado_em", `${dia}T04:00:00Z`).order("criado_em", { ascending: false }).limit(100);
  const lista = (data as EnvioOs[] | null) ?? [];
  const temVermelha = (e: EnvioOs) => !e.avisado_a_mao_em && [e.luz_bling, e.luz_etiqueta, e.luz_mensagem, e.luz_entrega].includes("vermelha");
  return [...lista.filter(temVermelha), ...lista.filter((e) => !temVermelha(e))];
}
