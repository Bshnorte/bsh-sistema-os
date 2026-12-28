"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { gravarClienteNovo, type EstadoCliente } from "../clientes/acoes";
import { gravarMaquinaNova, type EstadoMaquina } from "../maquinas/acoes";
import { ACESSORIOS, CATEGORIAS_FOTO, CONDICOES, DEFEITOS_RAPIDOS, lerValor, type Acessorio } from "@/lib/atendimento";
import { CARACTERISTICAS } from "@/lib/condicao-fisica";
import { TIPOS_NOTA, celularValido, soDigitos } from "@/lib/formatos";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";

/** Vendedor escolhido na entrada (um dos 4 do Bling) ou null = rodízio. */
function vendedorValidoId(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return VENDEDORES_BLING.some((x) => x.id === n) ? n : null;
}

const UUID = /^[0-9a-f-]{36}$/i;
const DATA = /^(19|20)\d{2}-\d{2}-\d{2}$/;

export type EstadoAtendimento = {
  erro?: string;
  ok?: string;
  /** Entrada nova gravada (cliente, máquina e rascunho): o navegador envia as fotos e segue. */
  criado?: { id: string; acao: string };
  cliente?: EstadoCliente;
  maquina?: EstadoMaquina;
  /** Cliente novo já gravado quando a máquina ainda tinha o que conferir. */
  clienteGravado?: { id: string; nome: string };
};

/** Começa um atendimento (OS em rascunho) para uma máquina. */
export async function iniciarAtendimento(form: FormData) {
  await usuarioAtual();
  const maquina = String(form.get("maquina_id") ?? "");
  const cliente = String(form.get("cliente_id") ?? "");
  const volta = form.get("voltar") === "atendimento" ? `/?cliente=${cliente}&` : `/clientes/${cliente}?`;
  if (!UUID.test(maquina)) redirect(`${volta}erro=${encodeURIComponent("Máquina inválida.")}`);
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("iniciar_atendimento", { p_maquina: maquina });
  if (error || !data) redirect(`${volta}erro=${encodeURIComponent("Não foi possível começar o atendimento.")}`);
  redirect(`/?os=${data}`);
}

function texto(form: FormData, campo: string, max: number): string | null {
  const v = String(form.get(campo) ?? "").trim();
  return v ? v.slice(0, max) : null;
}

function simNao(form: FormData, campo: string): boolean | null {
  const v = form.get(campo);
  return v === "sim" ? true : v === "nao" ? false : null;
}

function data(form: FormData, campo: string): string | null {
  const v = String(form.get(campo) ?? "");
  return DATA.test(v) ? v : null;
}

/**
 * Pessoa de contato escolhida na OS. "novo" = nome + telefone digitados na tela:
 * se o cliente já tem uma pessoa ativa com esse telefone, usa ela (a entrada nova
 * passa duas vezes por aqui); senão cadastra no cliente, para aparecer nas próximas OS.
 */
async function pessoaDaOs(
  supabase: Awaited<ReturnType<typeof clienteDaSessao>>,
  form: FormData,
  clienteId: string,
): Promise<{ id: string | null; telefone: string | null } | { erro: string }> {
  const escolha = String(form.get("contato_os") ?? "");
  if (UUID.test(escolha)) {
    const { data: pc } = await supabase.from("contatos_cliente").select("id, telefone")
      .eq("id", escolha).eq("cliente_id", clienteId).eq("ativo", true).maybeSingle();
    if (!pc) return { erro: "A pessoa escolhida não é contato deste cliente." };
    return { id: pc.id as string, telefone: (pc.telefone as string | null) ?? null };
  }
  if (escolha !== "novo") return { id: null, telefone: null };
  const nome = String(form.get("contato_novo_nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 150);
  let telefone = soDigitos(form.get("contato_novo_telefone"));
  if (/^55\d{10,11}$/.test(telefone)) telefone = telefone.slice(2);
  if (nome.length < 2) return { erro: "Quem está entregando: escreva o nome da pessoa." };
  if (!celularValido(telefone)) return { erro: "Quem está entregando: telefone com DDD, por exemplo (92) 99999-9999." };
  const { data: ja } = await supabase.from("contatos_cliente").select("id")
    .eq("cliente_id", clienteId).eq("telefone", telefone).eq("ativo", true).limit(1).maybeSingle();
  if (ja) return { id: ja.id as string, telefone };
  const { data: criado, error } = await supabase.from("contatos_cliente")
    .insert({ cliente_id: clienteId, nome, telefone, entrega_maquina: true, recebe_mensagens: true })
    .select("id").single();
  if (error || !criado) return { erro: "Não foi possível salvar a pessoa que está entregando." };
  return { id: criado.id as string, telefone };
}

/**
 * Um só formulário para a tela inteira: salva o rascunho e, conforme o
 * botão apertado, registra a ciência, dispensa a taxa, registra a
 * desistência ou abre a OS.
 */
export async function salvarAtendimento(_e: EstadoAtendimento, form: FormData): Promise<EstadoAtendimento> {
  const eu = await usuarioAtual();
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) return { erro: "Atendimento inválido." };
  const acao = String(form.get("acao") ?? "salvar");
  const supabase = await clienteDaSessao();
  const caminho = `/?os=${id}`;

  const { data: atual } = await supabase
    .from("ordens_servico")
    .select("situacao, cliente_id")
    .eq("id", id)
    .maybeSingle();
  if (!atual) return { erro: "Atendimento não encontrado." };
  if (atual.situacao !== "rascunho") return { erro: "Este atendimento já foi encerrado e não muda mais por aqui." };

  const valor = lerValor(form.get("valor_servico"));
  if (Number.isNaN(valor)) return { erro: "Valor do serviço inválido. Use só números, por exemplo 95,00." };

  const tipoForm = String(form.get("tipo_atendimento") ?? "normal");
  const tipo = ["normal", "retorno", "garantia_fabricante"].includes(tipoForm) ? tipoForm : "normal";
  // Data da nota digitada errada (ex.: ano 20255): avisa em vez de gravar vazia (Marcus, 16/12).
  const dataNotaTexto = String(form.get("garantia_data_compra") ?? "").trim();
  if (tipo === "garantia_fabricante" && dataNotaTexto && !data(form, "garantia_data_compra")) {
    return { erro: "A data da nota fiscal está errada: confira o ano (dd/mm/aaaa, 4 números no ano)." };
  }

  const acessorios: Acessorio[] = [];
  for (const a of ACESSORIOS) {
    if (form.get(`acc_${a.valor}`) === "on") {
      const item: Acessorio = { item: a.valor };
      if (a.quantidade) {
        const q = Number(form.get(`acc_${a.valor}_qtd`) ?? 1);
        item.qtd = Number.isInteger(q) && q > 0 && q < 100 ? q : 1;
      }
      acessorios.push(item);
    }
  }
  const outroAcc = texto(form, "acc_outro_texto", 200);
  if (form.get("acc_outro") === "on" && outroAcc) acessorios.push({ item: "outro", texto: outroAcc });
  const nenhum = form.get("acessorios_nenhum") === "on" && acessorios.length === 0;

  // Quem está entregando (Marcus, 21/12): pessoa já cadastrada no cliente ou
  // digitada na própria tela (nome + telefone), que fica salva no cliente.
  const pessoa = await pessoaDaOs(supabase, form, atual.cliente_id as string);
  if ("erro" in pessoa) return { erro: pessoa.erro };
  const contato = pessoa.id ?? "";
  // Mensagens (WhatsApp) desta OS: para a pessoa, se a caixa estiver marcada e ela tiver telefone.
  const mensagensContatoId = pessoa.id && pessoa.telefone && form.get("mensagens_para_contato") === "on" ? pessoa.id : null;
  const fabricante = String(form.get("garantia_fabricante") ?? "");
  const linha = String(form.get("garantia_linha") ?? "");

  const campos = {
    tipo_atendimento: tipo,
    entregue_por_contato_id: UUID.test(contato) ? contato : null,
    os_anterior_numero: tipo === "retorno" ? texto(form, "os_anterior_numero", 30) : null,
    retorno_dentro_prazo: tipo === "retorno" ? simNao(form, "retorno_dentro_prazo") : null,
    mau_uso: tipo === "retorno" ? simNao(form, "mau_uso") : null,
    garantia_fabricante: tipo === "garantia_fabricante" && ["bosch", "makita"].includes(fabricante) ? fabricante : null,
    garantia_linha: tipo === "garantia_fabricante" && fabricante === "bosch" && ["industrial", "profissional"].includes(linha) ? linha : null,
    garantia_data_compra: tipo === "garantia_fabricante" ? data(form, "garantia_data_compra") : null,
    garantia_extensao: tipo === "garantia_fabricante" && fabricante === "bosch" && form.get("garantia_extensao") === "on",
    defeitos_rapidos: form.getAll("defeitos_rapidos").map(String).filter((d) => DEFEITOS_RAPIDOS.includes(d)),
    defeito_relatado: texto(form, "defeito_relatado", 2000),
    condicao: [...CARACTERISTICAS.map((c) => c.campo), "condicao"].flatMap((n) => form.getAll(n).map(String)).filter((c) => CONDICOES.includes(c)),
    condicao_obs: texto(form, "condicao_obs", 500),
    acessorios,
    acessorios_nenhum: nenhum,
    acessorios_obs: texto(form, "acessorios_obs", 500),
    pedidos_cliente: texto(form, "pedidos_cliente", 1000),
    prazo_cliente: data(form, "prazo_cliente"),
    mensagens_contato_id: mensagensContatoId,
    vendedor_bling_id: vendedorValidoId(form.get("vendedor_bling_id")),
    nota_fiscal: texto(form, "nota_fiscal", 60),
    // Serviço da tabela do Bling: o banco põe a descrição e o valor do Bling.
    servico_bling_id: /^\d{1,18}$/.test(String(form.get("servico_bling_id") ?? "")) ? Number(form.get("servico_bling_id")) : null,
    servico_descricao: texto(form, "servico_descricao", 200),
    valor_servico: valor,
    atualizado_por: eu.id,
  };

  // Entrada nova (sem rascunho): a OS anterior escolhida na tela vem no formulário.
  const osAnterior = String(form.get("os_anterior_bling_id") ?? "");
  if (tipo === "retorno" && /^\d{1,18}$/.test(osAnterior)) {
    const { error: e } = await supabase.rpc("vincular_os_anterior", { p_ordem: id, p_os_bling: Number(osAnterior) });
    if (e?.message.includes("OS_DE_OUTRO_CLIENTE")) return { erro: "Essa OS do Bling é de outro cliente." };
    if (e) return { erro: "Não foi possível ligar a OS anterior." };
  }

  const { data: salvo, error } = await supabase
    .from("ordens_servico")
    .update(campos)
    .eq("id", id)
    .select("taxa_analise, taxa_dispensada, ciencia_em, ciencia_valor")
    .maybeSingle();
  if (error?.message.includes("SERVICO_DESCONHECIDO")) return { erro: "Esse serviço não está mais na tabela do Bling. Escolha outro." };
  if (error || !salvo) return { erro: "Não foi possível salvar o atendimento." };

  // CA-09: a ciência marcada vale para o valor que está na tela agora.
  const taxa = salvo.taxa_analise === null ? null : Number(salvo.taxa_analise);
  const cienciaValida = salvo.ciencia_em && Number(salvo.ciencia_valor) === taxa;
  // Pedido do gestor (07/12): o normal é TER taxa. Sem caixa para marcar: ao abrir a OS,
  // fica registrado que o cliente foi informado do valor (quem, quando e quanto).
  // Entrada nova (sem rascunho): "Retirar taxa" vai junto com "Abrir OS", com o motivo.
  const motivoJunto = String(form.get("motivo_dispensa") ?? "").trim();
  let dispensadaAgora = false;
  if (acao === "abrir" && motivoJunto && taxa !== null && taxa > 0 && !salvo.taxa_dispensada) {
    if (motivoJunto.length < 3) return { erro: "Para retirar a taxa, escreva o motivo." };
    const { error: e } = await supabase.rpc("dispensar_taxa", { p_ordem: id, p_motivo: motivoJunto });
    if (e) return { erro: "Não foi possível retirar a taxa." };
    dispensadaAgora = true;
  }
  if (acao === "abrir" && !dispensadaAgora && taxa !== null && taxa > 0 && !salvo.taxa_dispensada && !cienciaValida) {
    const { error: e } = await supabase.rpc("registrar_ciencia", { p_ordem: id });
    if (e) {
      revalidatePath("/");
      return { erro: "Não foi possível registrar o aviso da taxa." };
    }
  }

  if (acao === "dispensar") {
    const motivo = String(form.get("motivo_dispensa") ?? "").trim();
    if (motivo.length < 3) {
      revalidatePath("/");
      return { erro: "Para retirar a taxa, escreva o motivo." };
    }
    const { error: e } = await supabase.rpc("dispensar_taxa", { p_ordem: id, p_motivo: motivo });
    revalidatePath("/");
    if (e) return { erro: "Não foi possível retirar a taxa." };
    redirect(`${caminho}&ok=${encodeURIComponent("Taxa retirada. O motivo ficou registrado.")}`);
  }

  if (acao === "desistir") {
    const motivo = String(form.get("motivo_desistencia") ?? "").trim();
    const { error: e } = await supabase.rpc("registrar_desistencia", { p_ordem: id, p_motivo: motivo });
    revalidatePath("/");
    revalidatePath(`/clientes/${atual.cliente_id}`);
    if (e) return { erro: "Não foi possível registrar a desistência." };
    redirect(`${caminho}&ok=${encodeURIComponent("Registrado como \"desistiu na entrada\". Nenhuma OS vai ao Bling.")}`);
  }

  if (acao === "abrir") {
    const { error: e } = await supabase.rpc("abrir_os", { p_ordem: id });
    revalidatePath("/");
    revalidatePath(`/clientes/${atual.cliente_id}`);
    if (e) {
      const falta = e.message.startsWith("FALTA: ") ? e.message.slice(7) : null;
      if (!falta) console.error("abrir_os", id, e.code, e.message);
      return { erro: falta ? `Para abrir a OS falta: ${falta}.` : `Não foi possível abrir a OS (${e.code ?? "erro"}). Avise o gestor.` };
    }
    // Gestor (07/12): mostra que a OS foi salva (número, cliente, máquina) e já deixa a tela pronta para o próximo.
    redirect(`/?salva=${id}`);
  }

  revalidatePath("/");
  if (acao === "so_salvar") return { ok: "Rascunho salvo.", criado: { id, acao: "salvar" } };
  redirect(`${caminho}&ok=${encodeURIComponent("Rascunho salvo.")}`);
}

/** Registra uma foto que o navegador já enviou ao armazenamento. */
export async function registrarFoto(ordemId: string, caminho: string, origem: string, categoria: string) {
  await usuarioAtual();
  if (!UUID.test(ordemId)) return { erro: "Atendimento inválido." };
  if (!["camera", "upload"].includes(origem) || !(categoria in CATEGORIAS_FOTO)) return { erro: "Foto inválida." };
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("registrar_foto", {
    p_ordem: ordemId,
    p_caminho: caminho,
    p_origem: origem,
    p_categoria: categoria,
  });
  if (error) return { erro: "A foto foi enviada, mas não foi registrada. Tente de novo." };
  revalidatePath("/");
  return { ok: true };
}

/** Liga o retorno a uma OS anterior lida do Bling (CA-12). */
export async function vincularOsAnterior(ordemId: string, osBlingId: number): Promise<string | null> {
  await usuarioAtual();
  if (!UUID.test(ordemId) || !Number.isSafeInteger(osBlingId)) return "Dados inválidos.";
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("vincular_os_anterior", { p_ordem: ordemId, p_os_bling: osBlingId });
  if (error?.message.includes("OS_DE_OUTRO_CLIENTE")) return "Essa OS do Bling é de outro cliente.";
  if (error) return "Não foi possível ligar a OS anterior.";
  revalidatePath("/");
  return null;
}

export async function desvincularOsAnterior(ordemId: string): Promise<string | null> {
  await usuarioAtual();
  if (!UUID.test(ordemId)) return "Dados inválidos.";
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("desvincular_os_anterior", { p_ordem: ordemId });
  if (error) return "Não foi possível desfazer.";
  revalidatePath("/");
  return null;
}

/**
 * Tela de trabalho única (pedido do gestor, 07/12): cliente, máquina e
 * atendimento num envio só. Sem atendimento ainda, grava o cliente (se novo),
 * a máquina (se nova) e o rascunho com tudo o que foi preenchido; o navegador
 * então envia as fotos tiradas antes e repete o botão apertado (abrir OS etc.).
 * Com atendimento, é o salvar de sempre.
 */
export async function registrarEntrada(e: EstadoAtendimento, form: FormData): Promise<EstadoAtendimento> {
  const idJa = String(form.get("id") ?? "");
  if (UUID.test(idJa)) {
    // 2ª passada (fotos já subiram): abre/desiste. Erro volta para a OS já gravada.
    const r = await salvarAtendimento(e, form);
    if (r.erro) await desfazerEntrada(idJa, r.erro);
    return r;
  }
  await usuarioAtual();
  const acao = String(form.get("acao") ?? "salvar");
  const supabase = await clienteDaSessao();

  let clienteId = String(form.get("cliente_id") ?? "");
  if (!UUID.test(clienteId)) {
    const r = await gravarClienteNovo(form);
    if (!("id" in r)) return { erro: r.erro ?? "Confira o cliente antes de seguir.", cliente: r };
    clienteId = r.id;
  }

  let maquinaId = String(form.get("maquina_id") ?? "");
  if (!UUID.test(maquinaId)) {
    const r = await gravarMaquinaNova(form, clienteId);
    if (!("id" in r)) {
      return {
        erro: r.erro ?? "Confira a máquina antes de seguir.",
        maquina: r,
        // Cliente novo já gravado: daqui em diante a tela trabalha com ele.
        clienteGravado: { id: clienteId, nome: String(form.get("nome") ?? "") },
      };
    }
    maquinaId = r.id;
  }

  const { data: aberto } = await supabase
    .from("ordens_servico")
    .select("id")
    .eq("maquina_id", maquinaId)
    .eq("situacao", "rascunho")
    .limit(1)
    .maybeSingle();
  const ordem = (aberto?.id as string | undefined) ?? ((await supabase.rpc("iniciar_atendimento", { p_maquina: maquinaId })).data as string | null);
  if (!ordem) return { erro: "Não foi possível começar o atendimento." };

  const dados = new FormData();
  for (const [k, v] of form.entries()) if (typeof v === "string") dados.append(k, v);
  dados.set("id", ordem);
  dados.set("acao", "so_salvar");
  const r = await salvarAtendimento({}, dados);
  if (r.erro) await desfazerEntrada(ordem, r.erro);
  await gravarPerfilDaEntrada(supabase, form, clienteId);
  return { criado: { id: ordem, acao } };
}

/** Perfil anotado na entrada de cliente novo: vai para o perfil junto com a OS. */
async function gravarPerfilDaEntrada(supabase: Awaited<ReturnType<typeof clienteDaSessao>>, form: FormData, clienteId: string) {
  let lista: unknown = [];
  try { lista = JSON.parse(String(form.get("perfil_json") ?? "[]")); } catch { lista = []; }
  if (!Array.isArray(lista)) return;
  // A lista vem da tela com a mais nova primeiro: grava da mais antiga para a mais nova.
  for (const n of lista.slice(0, 20).reverse() as { tipo?: unknown; texto?: unknown; produto?: unknown }[]) {
    const tipo = (TIPOS_NOTA as readonly string[]).includes(String(n?.tipo)) ? String(n.tipo) : "nota";
    const texto = String(n?.texto ?? "").trim().slice(0, 1000);
    const produto = tipo === "oportunidade" ? String(n?.produto ?? "").trim().slice(0, 200) : "";
    if (texto.length < 2 && produto.length < 2) continue;
    const { error } = await supabase.rpc("anotar_cliente", { p_cliente: clienteId, p_tipo: tipo, p_texto: texto || produto, p_produto: produto || null });
    if (error) console.error("anotar_cliente (entrada)", error.code, error.message);
  }
}

/**
 * Sem rascunho de OS (gestor, 08/12): se a OS não abriu, o atendimento começado
 * é arquivado (situação "descartado", nada apagado, fotos guardadas) e a tela
 * volta para o cliente, com o motivo. Cliente e máquina já cadastrados ficam.
 */
async function desfazerEntrada(ordem: string, erro: string): Promise<never> {
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("ordens_servico").select("cliente_id, situacao").eq("id", ordem).maybeSingle();
  if (data?.situacao === "rascunho") await supabase.rpc("descartar_rascunho", { p_ordem: ordem });
  const msg = erro.replace(/^Rascunho salvo\.\s*/, "");
  redirect(data?.cliente_id ? `/?cliente=${data.cliente_id}&erro=${encodeURIComponent(`A OS não foi aberta. ${msg}`)}` : `/?erro=${encodeURIComponent(msg)}`);
}

/**
 * Descarta um rascunho esquecido (gestor, 07/12/2026): some da tela de trabalho,
 * mas nada é apagado; fotos já enviadas continuam guardadas.
 */
export async function descartarRascunho(form: FormData) {
  await usuarioAtual();
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect("/");
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("descartar_rascunho", { p_ordem: id });
  if (error) {
    console.error("descartar_rascunho", error.code, error.message);
    redirect(`/?os=${id}&erro=${encodeURIComponent("Não foi possível descartar. Só rascunho pode ser descartado.")}`);
  }
  revalidatePath("/");
  redirect(`/?ok=${encodeURIComponent("Atendimento cancelado. A tela está limpa para o próximo.")}`);
}
