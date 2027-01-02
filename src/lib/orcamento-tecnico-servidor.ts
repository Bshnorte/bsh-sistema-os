import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { relerUmaOs, SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { chaveCodigo } from "@/lib/makita";
import { avisarEquipe, registrar } from "@/lib/oficina-servidor";
import { naoServem } from "@/lib/pecas-base";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { SITUACAO_AGUARDANDO_CONSULTOR, SITUACAO_ORCADA } from "@/lib/revisao-ia";
import { clienteAdmin } from "@/lib/supabase/admin";
import {
  camposDoOrcamento, canonicoDaOs, canonicoDoConteudo, comLocal, comOrcamento, diferencas, doBling, esperaMin, impedimentos, lerLocal, pecasProntas, pendencias, perdidos, proximoPasso, somaConfere, totais,
  type Canonico, type ConteudoOrc, type Dif, type OsDoBling, type Pendencia,
} from "@/lib/orcamento-tecnico";

// Orçamento técnico: rascunho, versões, envio ao Bling e conciliação (diretrizes do gestor, 01/01/2027).
// Só mexe em peças, desconto, laudo, observações internas e na situação Em aberto > Orçada. NUNCA em estoque,
// compra, nota ou financeiro. Quem chama confere o acesso. Começa desligado em parametros_loja.orcamento_tecnico.

export const SITUACAO_EM_ABERTO = 632;
type Admin = ReturnType<typeof clienteAdmin>;

// ───────────── liga e desliga ─────────────

export type ConfigOrc = {
  /** "escolhidas" = só as OS da lista (piloto). */
  modo: "desligado" | "escolhidas" | "todas"; so_os: string[];
  /** Ligada, nenhuma proposta sai sem autorização do BSH Flow (Make, PDF e Central de Fechamento). */
  protecao: boolean;
  /** Ids de quem libera para negociação, além do gestor. */
  consultores: string[];
};
export async function lerConfigOrc(admin: Admin = clienteAdmin()): Promise<ConfigOrc> {
  const { data, error } = await admin.from("parametros_loja").select("valor").eq("chave", "orcamento_tecnico").maybeSingle();
  if (error) throw new Error(error.message);
  const v = (data?.valor ?? {}) as Partial<ConfigOrc>;
  const textos = (l: unknown) => (Array.isArray(l) ? l.map(String) : []);
  return { modo: v.modo === "escolhidas" || v.modo === "todas" ? v.modo : "desligado", so_os: textos(v.so_os), protecao: v.protecao === true, consultores: textos(v.consultores) };
}
export const ligadoPara = (c: ConfigOrc, numero: string | number): boolean => c.modo === "todas" || (c.modo === "escolhidas" && c.so_os.includes(String(numero)));

// ───────────── leitura ─────────────

export const impressao = (c: Canonico): string => createHash("sha256").update(JSON.stringify([c.pecas, c.servicos, c.desconto, c.total, c.laudo])).digest("hex").slice(0, 32);
const pausa = () => new Promise((r) => setTimeout(r, 350));
export async function lerOs(blingId: number): Promise<OsDoBling> {
  await pausa();
  const d = (await blingGet<{ data?: OsDoBling }>(`/ordens/servico/${blingId}`)).data;
  if (!d) throw new ErroBling("NAO_ENCONTRADO", "O Bling não encontrou a OS.");
  return d;
}

export type Pendente = Pendencia & { codigo: string; nome: string; resolvida?: { em: string; por: string; como: string } };
export type Orc = {
  bling_id: number; numero: string; estado: "rascunho" | "concluido"; envio: "nada" | "fila" | "confirmado" | "divergente"; conteudo: ConteudoOrc; base: Canonico;
  revisao: number; versao: number; pendentes: Pendente[]; pendencias: number; editor: string | null; editor_usuario: string | null; editor_nome: string | null; editor_ate: string | null; conferido_em: string | null; concluido_em: string | null; atualizado_em: string;
};
export async function lerOrc(admin: Admin, blingId: number): Promise<Orc | null> {
  const { data, error } = await admin.from("orcamentos_tecnicos").select("*").eq("bling_id", blingId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Orc | null;
}

// ───────────── rascunho ─────────────

export class AvisoOrc extends Error { constructor(m: string, public tipo: "editor" | "velha" | "concluido" | "outro" = "outro") { super(m); } }
const FRASES: Record<string, [string, AvisoOrc["tipo"]]> = {
  ORC_SEM_RASCUNHO: ["Este orçamento ainda não foi começado.", "outro"], ORC_CONCLUIDO: ["Este orçamento já foi concluído.", "concluido"],
  ORC_OUTRO_EDITOR: ["Outra pessoa abriu este orçamento para editar.", "editor"], ORC_REVISAO_VELHA: ["Este orçamento mudou em outra tela.", "velha"],
  ORC_ENVIANDO: ["O orçamento está sendo gravado no Bling agora. Espere um minuto e tente de novo.", "outro"], ORC_NAO_CONCLUIDO: ["Este orçamento já está aberto para edição.", "outro"],
};
function checar(e: { message: string } | null): void {
  if (!e) return;
  const f = Object.entries(FRASES).find(([k]) => e.message.includes(k))?.[1];
  throw f ? new AvisoOrc(...f) : new Error(e.message);
}
type Quem = { id: string; nome: string; gestor: boolean };

/** Abre o orçamento da OS: continua o rascunho ou começa um, com o que já estiver no Bling. Só lê no Bling. */
export async function abrirOrc(blingId: number, editor: string, quem: Quem, forcar = false): Promise<Orc> {
  const admin = clienteAdmin();
  let o = await lerOrc(admin, blingId);
  if (!o) {
    const os = await lerOs(blingId);
    if (!ligadoPara(await lerConfigOrc(admin), String(os.numero))) throw new AvisoOrc("O orçamento pelo sistema ainda não está ligado para esta OS. Faça no Bling, como hoje.");
    if (Number(os.situacao?.id) !== SITUACAO_EM_ABERTO) throw new AvisoOrc("Esta OS não está mais Em aberto no Bling. O orçamento só começa com ela Em aberto.");
    const { error } = await admin.from("orcamentos_tecnicos").upsert({ bling_id: blingId, numero: String(os.numero), conteudo: doBling(os, () => randomUUID()), base: canonicoDaOs(os) }, { onConflict: "bling_id", ignoreDuplicates: true });
    checar(error);
    o = await lerOrc(admin, blingId);
  }
  if (o!.estado === "concluido") return o!;
  // A mesma pessoa em outra aba continua direto: a trava é só entre pessoas. O login da oficina pode ser um só, por isso o nome também conta.
  const souEu = o!.editor_usuario === quem.id && o!.editor_nome === quem.nome;
  const { data, error } = await admin.rpc("orc_editar", { p_bling: blingId, p_editor: editor, p_usuario: quem.id, p_nome: quem.nome, p_forcar: souEu || forcar && (quem.gestor || o!.editor_usuario === quem.id) });
  checar(error);
  return data as unknown as Orc;
}

/** `semResposta`: o envio anterior desta tela ficou sem resposta e pode ter entrado. */
export async function salvarOrc(blingId: number, editor: string, revisao: number, conteudo: ConteudoOrc, semResposta = false): Promise<number> {
  const admin = clienteAdmin(), por = (rev: number) => admin.rpc("orc_salvar", { p_bling: blingId, p_editor: editor, p_revisao: rev, p_conteudo: conteudo });
  let { data, error } = await por(revisao);
  // Entrou, e a pessoa continuou escrevendo: a revisão seguinte é desta mesma tela, não de outra.
  if (semResposta && error?.message.includes("ORC_REVISAO_VELHA") && (await lerOrc(admin, blingId))?.revisao === revisao + 1) ({ data, error } = await por(revisao + 1));
  checar(error);
  return Number(data);
}

/** Termina o trabalho do técnico. Não depende do Bling: a gravação vai para a fila. */
export async function concluirOrc(blingId: number, editor: string, revisao: number, conteudo: ConteudoOrc, quem: Quem): Promise<{ versao: number; pendencias: number }> {
  const admin = clienteAdmin(), atual = await lerOrc(admin, blingId);
  if (!atual) throw new AvisoOrc("Este orçamento ainda não foi começado.");
  // Mão de obra e desconto da OS vêm da entrada: o que a tela mandar nesses campos é ignorado.
  const c: ConteudoOrc = { ...conteudo, servicos: atual.conteudo.servicos, desconto: atual.conteudo.desconto, local: lerLocal(conteudo.local) };
  const erros = impedimentos(c), ruins = await naoServem(c.pecas.flatMap((p) => (p.original ? [{ original: p.original.codigo, usada: p.codigo }] : [])));
  for (const r of ruins) erros.push(`A loja já decidiu que ${r} não serve no lugar da peça original. Troque a peça.`);
  if (erros.length) throw new AvisoOrc(erros.join(" "));
  const canonico = canonicoDoConteudo(c), pend: Pendente[] = pendencias(c).map((p) => { const x = c.pecas.find((y) => y.uid === p.uid); return { ...p, codigo: x?.codigo ?? "", nome: x?.nome ?? "" }; });
  const { error } = await admin.rpc("orc_concluir", { p_bling: blingId, p_editor: editor, p_usuario: quem.id, p_autor: quem.nome, p_revisao: revisao, p_conteudo: c, p_canonico: canonico, p_impressao: impressao(canonico), p_total: totais(c).total, p_pendentes: pend });
  checar(error);
  // O orçamento já está concluído: um tropeço aqui não pode virar erro na tela, e a posição também está guardada nele.
  await mudarLocal(blingId, c.local, quem).catch(() => mudarLocal(blingId, c.local, quem)).catch((e) => console.error("local da máquina", blingId, e instanceof Error ? e.message : e));
  await registrar(admin, quem.nome.split(" ")[0], `Orçamento técnico concluído${pend.length ? `, com ${pend.length} pendência(s)` : ""}`, { id: blingId });
  return { versao: atual.versao + 1, pendencias: pend.length };
}

/** Reabre para o técnico corrigir. Com a OS ainda Em aberto: o que está no Bling agora vira a nova base. */
export async function reabrirOrc(blingId: number, editor: string, quem: Quem): Promise<Orc> {
  const admin = clienteAdmin(), os = await lerOs(blingId), atual = await lerOrc(admin, blingId);
  if (Number(os.situacao?.id) !== SITUACAO_EM_ABERTO) throw new AvisoOrc("Esta OS já saiu de Em aberto. Para corrigir, o consultor devolve a OS pela tela Consultor.");
  // Mão de obra e desconto podem ter sido corrigidos na entrada enquanto isso.
  const { servicos, desconto } = doBling(os, () => "");
  const { error } = await admin.rpc("orc_reabrir", { p_bling: blingId, p_editor: editor, p_usuario: quem.id, p_nome: quem.nome, p_conteudo: { ...atual!.conteudo, servicos, desconto }, p_base: canonicoDaOs(os) });
  checar(error);
  return (await lerOrc(admin, blingId))!;
}

/** Localização da máquina: o BSH Flow é a fonte. A linha nas observações do Bling só entra com o módulo ligado para a OS. */
export async function mudarLocal(blingId: number, local: string, quem: Pick<Quem, "id" | "nome">): Promise<boolean> {
  const admin = clienteAdmin(), l = local.replace(/\s+/g, " ").trim().slice(0, 20);
  if (!l) return false;
  const { data: os } = await admin.from("os_bling").select("numero").eq("bling_id", blingId).maybeSingle();
  const { data, error } = await admin.rpc("os_local_mudar", { p_bling: blingId, p_autor: quem.nome, p_usuario: quem.id, p_local: l, p_fila: Boolean(os) && ligadoPara(await lerConfigOrc(admin), String(os!.numero)) });
  if (error) throw new Error(error.message);
  return Boolean(data);
}

// ───────────── envio ao Bling ─────────────

type Envio = { id: number; bling_id: number; tipo: "orcamento" | "obs"; versao_id: number | null; tentativas: number };
type Fim = { estado: "feito" | "pendente" | "divergente"; erro?: string; minutos?: number; detalhe?: Record<string, unknown> };
const semCR = (s: unknown) => String(s ?? "").replace(/\r\n/g, "\n").trim();

/** As linhas do sistema nas observações internas, pelo que está guardado agora. */
async function linhasDoSistema(admin: Admin, blingId: number): Promise<(obs: string) => string> {
  const [o, l] = await Promise.all([lerOrc(admin, blingId), admin.from("os_localizacoes").select("local").eq("bling_id", blingId).is("saiu_em", null).maybeSingle()]);
  if (l.error) throw new Error(l.error.message);
  const abertas = (o?.pendentes ?? []).filter((p) => !p.resolvida);
  return (obs) => {
    const comL = l.data ? comLocal(obs, String(l.data.local)) : obs;
    return o && o.estado === "concluido" ? comOrcamento(comL, o.versao, abertas) : comL;
  };
}

async function enviarObs(admin: Admin, f: Envio): Promise<Fim> {
  const os = await lerOs(f.bling_id);
  // OS encerrada não recebe mais nada.
  if (SITUACOES_FINAIS.includes(Number(os.situacao?.id))) return { estado: "feito", detalhe: { motivo: "OS encerrada" } };
  const obs = (await linhasDoSistema(admin, f.bling_id))(String(os.observacoesInternas ?? ""));
  if (semCR(obs) === semCR(os.observacoesInternas)) return { estado: "feito" };
  await pausa();
  await blingEscrever("PUT", `/ordens/servico/${f.bling_id}`, corpoParaPut(os, obs));
  const depois = await lerOs(f.bling_id), difs = perdidos(os, depois, new Set(["observacoesInternas"]));
  if (semCR(depois.observacoesInternas) !== semCR(obs)) difs.push({ campo: "observações internas", esperado: semCR(obs).slice(-600), noBling: semCR(depois.observacoesInternas).slice(-600) });
  return difs.length ? { estado: "divergente", erro: textoDifs(difs), detalhe: { difs, antes: os } } : { estado: "feito" };
}

const textoDifs = (d: Dif[]) => `Ficou diferente no Bling: ${d.map((x) => x.campo).join(", ")}.`;
async function enviarOrcamento(admin: Admin, f: Envio): Promise<Fim> {
  const { data: v, error } = await admin.from("orcamento_versoes").select("conteudo, canonico").eq("id", f.versao_id!).single();
  if (error) throw new Error(error.message);
  const o = (await lerOrc(admin, f.bling_id))!, alvo = v.canonico as Canonico, linhas = await linhasDoSistema(admin, f.bling_id);
  let antes: OsDoBling | null = null;
  // Gravar, mudar a situação e conferir: no máximo três voltas, cada uma começando por reler a OS.
  for (let volta = 0; volta < 4; volta++) {
    const os = await lerOs(f.bling_id), obs = linhas(String(os.observacoesInternas ?? "")), agora = canonicoDaOs(os);
    const passo = proximoPasso({ base: o.base, alvo, agora, obsCertas: semCR(obs) === semCR(os.observacoesInternas), situacao: Number(os.situacao?.id), emAberto: SITUACAO_EM_ABERTO,
      // Gravar de novo o que já tinha entrado: a OS que a Revisão IA já levou ao consultor fica onde está.
      orcada: o.conferido_em && Number(os.situacao?.id) === SITUACAO_AGUARDANDO_CONSULTOR ? SITUACAO_AGUARDANDO_CONSULTOR : SITUACAO_ORCADA });
    if (passo === "pronto") return somaConfere(os) ? { estado: "feito", detalhe: antes ? { antes } : undefined } : { estado: "divergente", erro: "A soma das linhas não bate com o total no Bling.", detalhe: { antes } };
    if (passo === "divergente") {
      const difs = diferencas(o.base, agora), nome = os.situacao?.nome ?? os.situacao?.id;
      const erro = ![SITUACAO_EM_ABERTO, SITUACAO_ORCADA].includes(Number(os.situacao?.id)) ? `A OS está em "${nome}" no Bling, e não mais Em aberto.` : `A OS mudou no Bling depois que o orçamento começou (${difs.map((d) => d.campo).join(", ")}).`;
      return { estado: "divergente", erro, detalhe: { difs, antes } };
    }
    await pausa();
    if (passo === "situacao") { await blingEscrever("PATCH", `/ordens/servico/${f.bling_id}/situacoes/${SITUACAO_ORCADA}`); continue; }
    antes ??= os;
    await blingEscrever("PUT", `/ordens/servico/${f.bling_id}`, { ...corpoParaPut(os, obs), ...camposDoOrcamento(v.conteudo as ConteudoOrc) });
    const depois = await lerOs(f.bling_id), difs = [...diferencas(alvo, canonicoDaOs(depois)), ...perdidos(os, depois)];
    if (difs.length) return { estado: "divergente", erro: textoDifs(difs), detalhe: { difs, antes } };
  }
  return { estado: "pendente", erro: "O Bling aceitou, mas a OS ainda não aparece como foi gravada.", minutos: 2, detalhe: { antes } };
}

/** Avisa o gestor e quem é consultor. */
async function avisarResponsaveis(texto: string, numero: string, id: number): Promise<void> {
  const admin = clienteAdmin(), { consultores } = await lerConfigOrc(admin).catch(() => ({ consultores: [] as string[] }));
  await avisarEquipe("gestores", texto, { os: numero, id, tela: "/consultor" });
  if (!consultores.length) return;
  const { data: robo } = await admin.from("usuarios").select("id").eq("ativo", false).like("email", "robo-%").limit(1).maybeSingle();
  const { data: gestores } = await admin.from("usuarios").select("id").eq("perfil", "gestor");
  const jaAvisado = new Set((gestores ?? []).map((g) => g.id));
  if (robo) for (const c of consultores.filter((x) => !jaAvisado.has(x))) await admin.rpc("chavinha_aviso_sistema", { p_robo: robo.id, p_para: c, p_texto: texto.slice(0, 1000), p_nivel: "normal", p_os: numero, p_tela: "/consultor" });
}

/** Só para de tentar quando o próprio Bling disse não: pedido recusado ou OS que não existe. O resto passa. */
const recusado = (e: unknown) => e instanceof ErroBling && (e.codigo === "NAO_ENCONTRADO" || (e.codigo === "HTTP" && (e.status ?? 500) < 500 && ![408, 429].includes(e.status!)));
/** Envia o que está na fila: de uma OS, logo depois de concluir, ou de todas, pela rotina de 1 minuto. */
export async function processarFila(blingId: number | null = null, limiteMs = 60_000): Promise<number> {
  const admin = clienteAdmin(), inicio = Date.now(), dono = `fila:${randomUUID()}`;
  let feitos = 0;
  while (Date.now() - inicio < limiteMs) {
    const { data, error } = await admin.rpc("fila_pegar", { p_dono: dono, p_bling: blingId });
    if (error) { if (!["PGRST202", "42883"].includes(error.code ?? "")) console.error("fila das OS", error.message); return feitos; }
    const f = (data as Envio[] | null)?.[0];
    if (!f) return feitos;
    let fim: Fim;
    try { fim = await (f.tipo === "obs" ? enviarObs : enviarOrcamento)(admin, f); } catch (e) {
      const m = e instanceof Error ? e.message : "erro";
      // Fora do ar ou incerto: tenta de novo, sempre relendo antes. Recusado pelo Bling: alguém precisa ver.
      fim = !recusado(e) ? { estado: "pendente", erro: m, minutos: esperaMin(f.tentativas) } : { estado: "divergente", erro: m };
    }
    const { data: fechou, error: eFim } = await admin.rpc("fila_fechar", { p_id: f.id, p_dono: dono, p_estado: fim.estado, p_erro: fim.erro ?? null, p_minutos: fim.minutos ?? 0, p_detalhe: fim.detalhe ?? null });
    if (eFim) console.error("fila das OS, fechar", f.id, eFim.message);
    if (fechou) {
      const o = await lerOrc(admin, f.bling_id).catch(() => null), n = o?.numero ?? String(f.bling_id);
      if (fim.estado === "feito") { feitos++; if (f.tipo === "orcamento") await registrar(admin, "BSH Flow", "Orçamento gravado e conferido no Bling, OS em Orçada", { id: f.bling_id }); await relerUmaOs(f.bling_id).catch(() => false); }
      if (fim.estado === "divergente") await avisarResponsaveis(`OS ${n}: o orçamento ${f.tipo === "obs" ? "está certo, mas a observação interna não foi gravada" : "do técnico está guardado, mas não foi confirmado no Bling"}. ${fim.erro} Nada foi corrigido sozinho. Confira.`, n, f.bling_id);
      if (fim.estado === "pendente" && f.tentativas === 4) await avisarResponsaveis(`OS ${n}: o orçamento está guardado e ainda não entrou no Bling depois de 4 tentativas. ${fim.erro} Vou continuar tentando.`, n, f.bling_id);
    }
    if (fim.estado === "pendente" && blingId != null) return feitos;
  }
  return feitos;
}

// ───────────── conciliação ─────────────

const mesmaPeca = (p: Pick<Pendente, "codigo" | "nome">, x: NonNullable<OsDoBling["pecas"]>[number]) => {
  const cod = chaveCodigo(p.codigo), dele = chaveCodigo(String(x.produto?.codigo ?? x.codigo ?? "")), nome = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();
  return cod && dele ? cod === dele : nome(p.nome) !== "" && nome(p.nome) === nome(String(x.produto?.nome ?? x.nome ?? x.descricao ?? ""));
};
const APAGADO = "Uma tela antiga da OS foi salva no Bling e apagou o orçamento que já estava gravado.";
/** A OS voltou a ser o que era antes do orçamento? (Teste da OS 95149, 01/01/2027: salvar no Bling uma tela aberta antes apaga tudo, sem aviso.) */
async function foiApagado(admin: Admin, o: Orc, agora: Canonico): Promise<boolean> {
  if (diferencas(o.base, agora).length) return false;
  const { data, error } = await admin.from("orcamento_versoes").select("canonico").eq("bling_id", o.bling_id).order("versao", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data && diferencas(data.canonico as Canonico, agora).length);
}
/**
 * Compara a OS do Bling com a última versão. Mudou depois de Orçada: vira versão comercial e anula a autorização.
 * Voltou ao que era antes do orçamento: não é decisão de ninguém, para e chama o consultor.
 */
export async function conciliarOs(admin: Admin, o: Orc, os: OsDoBling, aceito = false): Promise<void> {
  if (o.estado !== "concluido" || o.envio !== "confirmado") return;
  if (!aceito && (await foiApagado(admin, o, canonicoDaOs(os)))) {
    os = await lerOs(o.bling_id); // a cópia pode ser de antes da gravação: confirma no Bling
    if (await foiApagado(admin, o, canonicoDaOs(os))) {
      const em = new Date().toISOString();
      const { data, error } = await admin.from("orcamentos_tecnicos").update({ envio: "divergente", conferido_em: em, atualizado_em: em }).eq("bling_id", o.bling_id).eq("estado", "concluido").eq("envio", "confirmado").select("bling_id");
      if (error) throw new Error(error.message);
      if (!data.length) return;
      const { data: f } = await admin.from("os_fila").select("id").eq("bling_id", o.bling_id).eq("tipo", "orcamento").eq("estado", "feito").order("id", { ascending: false }).limit(1).maybeSingle();
      if (f) await admin.from("os_fila").update({ estado: "divergente", erro: APAGADO, atualizado_em: em }).eq("id", f.id);
      await admin.from("os_autorizacoes").update({ anulada_em: em, anulada_motivo: APAGADO }).eq("bling_id", o.bling_id).is("anulada_em", null);
      await registrar(admin, "BSH Flow", APAGADO, { id: o.bling_id });
      return avisarResponsaveis(`OS ${o.numero}: ${APAGADO} Ele continua guardado aqui. Abra a tela Consultor e toque em Gravar de novo.`, o.numero, o.bling_id);
    }
  }
  const canonico = canonicoDaOs(os);
  const { error } = await admin.rpc("orc_versao_comercial", { p_bling: o.bling_id, p_autor: "Alterado no Bling", p_conteudo: { ...o.conteudo, ...doBling(os, () => randomUUID()), respostas: o.conteudo.respostas, observacao: o.conteudo.observacao, local: o.conteudo.local }, p_canonico: canonico, p_impressao: impressao(canonico), p_total: Number(os.total ?? 0) });
  if (error) throw new Error(error.message);
  // Pendência acaba quando a peça está na OS com preço, cadastrada ou de outra marca (gestor, 01/01/2027).
  const agora = new Date().toISOString(); let mudou = false;
  const pend = o.pendentes.map((p) => {
    const ok = !p.resolvida && (p.tipo === "sem_servico" ? (os.servicos ?? []).length > 0 : (os.pecas ?? []).some((x) => mesmaPeca(p, x) && Number(x.valorUnitario) > 0));
    if (ok) mudou = true;
    return ok ? { ...p, resolvida: { em: agora, por: "Bling", como: "Está na OS com preço" } } : p;
  });
  // Tirou no Bling uma peça do técnico: a proposta espera alguém confirmar com ele (gestor, 01/01/2027, item 16).
  const { data: tec } = await admin.from("orcamento_versoes").select("conteudo").eq("bling_id", o.bling_id).eq("tipo", "tecnica").order("versao", { ascending: false }).limit(1).maybeSingle();
  for (const p of tec ? pecasProntas(tec.conteudo as ConteudoOrc) : []) {
    const uid = `retirada-${p.uid}`;
    if (pend.some((x) => x.uid === uid) || (os.pecas ?? []).some((x) => (p.produtoId != null && Number(x.produto?.id) === p.produtoId) || mesmaPeca(p, x))) continue;
    pend.push({ uid, tipo: "retirada", codigo: p.codigo, nome: p.nome, texto: `${p.qtd}x ${[p.codigo, p.nome].filter(Boolean).join(" ")} foi tirada do orçamento técnico: confirmar com o técnico` }); mudou = true;
  }
  await admin.from("orcamentos_tecnicos").update({ conferido_em: agora, ...(mudou ? { pendentes: pend, pendencias: pend.filter((p) => !p.resolvida).length } : {}) }).eq("bling_id", o.bling_id);
  if (mudou) await admin.rpc("os_obs_na_fila", { p_bling: o.bling_id });
}

/** O consultor encerra uma pendência à mão: a peça entrou com outro código ou não é mais necessária. */
export async function resolverPendencia(blingId: number, uid: string, como: string, quem: Pick<Quem, "nome">): Promise<void> {
  const admin = clienteAdmin(), o = await lerOrc(admin, blingId), p = o?.pendentes.find((x) => x.uid === uid && !x.resolvida);
  if (!o || !p) throw new AvisoOrc("Esta pendência já foi resolvida. Atualize a tela.");
  if (como.trim().length < 5) throw new AvisoOrc("Escreva o que foi feito com esta peça.");
  const pendentes = o.pendentes.map((x) => (x.uid === uid ? { ...x, resolvida: { em: new Date().toISOString(), por: quem.nome, como: como.trim().slice(0, 300) } } : x));
  const { data, error } = await admin.from("orcamentos_tecnicos").update({ pendentes, pendencias: pendentes.filter((x) => !x.resolvida).length, atualizado_em: new Date().toISOString() }).eq("bling_id", blingId).eq("atualizado_em", o.atualizado_em).select("bling_id");
  if (error) throw new Error(error.message);
  if (!data.length) throw new AvisoOrc("O orçamento mudou agora. Atualize a tela e tente de novo.");
  await registrar(admin, quem.nome.split(" ")[0], `Pendência resolvida: ${p.texto}. ${como.trim()}`, { id: blingId });
  await admin.rpc("os_obs_na_fila", { p_bling: blingId });
}

/**
 * Divergência: quem decide fica com o que está no Bling. O orçamento do técnico continua guardado como versão técnica,
 * e o do Bling entra como versão comercial. Nada é gravado no Bling além das linhas do sistema.
 */
export async function ficarComOBling(blingId: number, quem: Pick<Quem, "nome">): Promise<void> {
  const admin = clienteAdmin(), os = await lerOs(blingId), agora = new Date().toISOString();
  const { data, error } = await admin.from("orcamentos_tecnicos").update({ envio: "confirmado", atualizado_em: agora }).eq("bling_id", blingId).eq("estado", "concluido").eq("envio", "divergente").select("bling_id");
  if (error) throw new Error(error.message);
  if (!data.length) throw new AvisoOrc("Este orçamento não está mais divergente. Atualize a tela.");
  await admin.from("os_fila").update({ estado: "cancelado", erro: `Resolvido por ${quem.nome}: vale o que está no Bling`, atualizado_em: agora }).eq("bling_id", blingId).eq("estado", "divergente");
  await conciliarOs(admin, (await lerOrc(admin, blingId))!, os, true);
  await registrar(admin, quem.nome.split(" ")[0], "Divergência resolvida: vale o que está no Bling. O orçamento do técnico continua guardado", { id: blingId });
}

/** Repõe no Bling a última versão guardada, depois que uma tela antiga a apagou. Vai pela mesma fila, que relê a OS antes. */
export async function gravarDeNovo(blingId: number, quem: Pick<Quem, "nome">): Promise<void> {
  const admin = clienteAdmin(), o = await lerOrc(admin, blingId), em = new Date().toISOString();
  if (!o || o.estado !== "concluido" || o.envio !== "divergente" || !o.conferido_em) throw new AvisoOrc("Este orçamento não está mais esperando. Atualize a tela.");
  const os = await lerOs(blingId);
  if (![SITUACAO_EM_ABERTO, SITUACAO_ORCADA, SITUACAO_AGUARDANDO_CONSULTOR].includes(Number(os.situacao?.id))) throw new AvisoOrc(`A OS está em "${os.situacao?.nome}" no Bling. Volte para Aguardando consultor antes de gravar de novo.`);
  const { data: v, error } = await admin.from("orcamento_versoes").select("id").eq("bling_id", blingId).order("versao", { ascending: false }).limit(1).single();
  if (error) throw new Error(error.message);
  const { data: pegou } = await admin.from("orcamentos_tecnicos").update({ envio: "fila", atualizado_em: em }).eq("bling_id", blingId).eq("envio", "divergente").select("bling_id");
  if (!pegou?.length) throw new AvisoOrc("Alguém já resolveu este orçamento. Atualize a tela.");
  const f1 = await admin.from("os_fila").update({ estado: "cancelado", atualizado_em: em }).eq("bling_id", blingId).eq("tipo", "orcamento").eq("estado", "divergente");
  const f2 = f1.error ? f1 : await admin.from("os_fila").update({ estado: "cancelado", atualizado_em: em }).eq("versao_id", v.id).eq("estado", "feito");
  const f3 = f2.error ? f2 : await admin.from("os_fila").insert({ bling_id: blingId, tipo: "orcamento", versao_id: v.id });
  if (f3.error) { await admin.from("orcamentos_tecnicos").update({ envio: "divergente" }).eq("bling_id", blingId); throw new Error(f3.error.message); }
  await registrar(admin, quem.nome.split(" ")[0], "Mandou gravar de novo no Bling o orçamento que tinha sido apagado", { id: blingId });
}

/** Sem pedido extra ao Bling: usa a cópia que a leitura de sempre já trouxe. */
export async function conciliar(): Promise<number> {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("orcamentos_tecnicos").select("*, os_bling!inner(lido_em, situacao_id)").eq("envio", "confirmado").eq("estado", "concluido")
    .not("os_bling.situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`).order("conferido_em", { ascending: true, nullsFirst: true }).limit(60);
  if (error) return 0;
  let n = 0;
  for (const l of data as unknown as (Orc & { conferido_em: string | null; os_bling: { lido_em: string } })[]) {
    if (l.conferido_em && l.conferido_em > l.os_bling.lido_em) continue;
    const { data: b } = await admin.from("os_bling").select("bruto").eq("bling_id", l.bling_id).maybeSingle();
    if (b?.bruto) { await conciliarOs(admin, l, b.bruto as OsDoBling).catch((e) => console.error("conciliar", l.bling_id, e instanceof Error ? e.message : e)); n++; }
  }
  return n;
}

/** Vai junto da leitura de 1 minuto. */
export async function rodadaDoOrcamento(): Promise<void> {
  try { await processarFila(null, 45_000); await conciliar(); } catch (e) { console.error("orçamento técnico", e instanceof Error ? e.message : e); }
}
export { avisarResponsaveis };
