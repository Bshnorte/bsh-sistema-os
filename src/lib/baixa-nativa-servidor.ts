import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { baixaNativa, impedimentos, julgar, SINAL_MS, textoSaldo, type Estado, type Item, type NaSacola, type Tipo } from "@/lib/baixa-nativa";
import { blingGet } from "@/lib/bling";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { pecasParaBaixar, type ItemOs } from "@/lib/estoque-os";
import { depositoPadrao, lerSaldos } from "@/lib/estoque-os-servidor";
import { APROVADA, CONSERTAR, filaDaSituacao, lerRegras, numero, ORCADA, type RegrasOficina } from "@/lib/oficina";
import { avisarEquipe, gravarOs, mudarSituacao, registrar, type Admin } from "@/lib/oficina-servidor";
import { montarPecas } from "@/lib/pecas-da-os";
import { resumoParaPatricia } from "@/lib/resumo-patricia";
import { clienteAdmin } from "@/lib/supabase/admin";

// "Entregar à oficina" com a baixa nativa da OS (gestor, 01/01/2027). O PCP pede, o robô da loja clica em
// "Lançar estoque" no Bling e o sistema confere pelo marcador da OS e pelos saldos. Só depois de conferida a OS
// vai para "Consertar equipamento". O que ficou em dúvida nunca se repete sozinho: uma pessoa decide.

export class AvisoBaixa extends Error {}

export type Baixa = {
  id: number; bling_id: number; numero: string; tipo: Tipo; estorna: number | null; estornada_em: string | null; itens: Item[]; deposito_id: number; deposito: string;
  estado: Estado; motivo: string | null; destino: string | null; evidencia: Record<string, unknown>; pedido_por: string | null; autor: string; autorizado_por: string | null;
  pedido_em: string; clicou_em: string | null; terminado_em: string | null; concluida_em: string | null;
};
const arrumar = (l: Record<string, unknown>): Baixa => ({ ...(l as unknown as Baixa), id: Number(l.id), bling_id: Number(l.bling_id), deposito_id: Number(l.deposito_id), estorna: l.estorna == null ? null : Number(l.estorna) });
const agora = () => new Date().toISOString();
const primeiro = (nome: string) => nome.trim().split(" ")[0];
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function regras(admin: Admin): Promise<RegrasOficina> {
  const { data } = await admin.from("parametros_loja").select("valor").eq("chave", "oficina").maybeSingle();
  return lerRegras(data?.valor);
}
/** Muda o pedido só se ele ainda está onde se esperava. null = outro já mudou. */
async function mover(admin: Admin, id: number, de: Estado[], campos: Record<string, unknown>): Promise<Baixa | null> {
  const { data, error } = await admin.from("oficina_baixas").update(campos).eq("id", id).in("estado", de).select("*").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? arrumar(data) : null;
}

// ───────────── telas ─────────────

/** Os pedidos em aberto e os terminados há pouco, para o PCP. Sem a tabela (SQL não rodado), nada. */
export async function lerBaixas(): Promise<Baixa[]> {
  const { data, error } = await clienteAdmin().from("oficina_baixas").select("*").or(`estado.not.in.(confirmada,recusada,cancelada),terminado_em.gt.${new Date(Date.now() - 10 * 60_000).toISOString()}`).order("id", { ascending: false }).limit(30);
  return error ? [] : (data ?? []).map(arrumar);
}
/** A baixa que está valendo nesta OS: as peças dela estão fora do saldo do Bling. */
export async function baixaValendo(admin: Admin, id: number): Promise<Baixa | null> {
  const { data } = await admin.from("oficina_baixas").select("*").eq("bling_id", id).eq("tipo", "baixa").eq("estado", "confirmada").is("estornada_em", null).maybeSingle();
  return data ? arrumar(data) : null;
}
/** Com o robô no meio do caminho, ninguém mexe na sacola nem no andamento desta OS. */
export async function exigirSemPedido(admin: Admin, id: number): Promise<void> {
  const { data } = await admin.from("oficina_baixas").select("id").eq("bling_id", id).not("estado", "in", "(confirmada,recusada,cancelada)").limit(1);
  if (data?.length) throw new AvisoBaixa("O estoque desta OS está sendo acertado no Bling. Espere terminar, no alto do Painel de OS.");
}

// ───────────── pedir ─────────────

type Conferida = { impede: string[]; itens: Item[]; deposito: { id: number; nome: string }; situacao: string };
/** Lê tudo de novo antes de pedir: a situação e as peças da OS no Bling, a sacola aqui e os saldos no depósito padrão. */
async function conferir(admin: Admin, id: number): Promise<Conferida> {
  let os: { pecas?: ItemOs[] } | undefined, deposito = { id: 0, nome: "" }, saldo = new Map<number, number>();
  try {
    os = (await blingGet<{ data?: { pecas?: ItemOs[] } }>(`/ordens/servico/${id}`)).data;
    if (!os || !(await relerUmaOs(id))) throw new Error("OS não lida");
  } catch { throw new AvisoBaixa("Não consegui ler esta OS no Bling agora. Nada mudou. Tente de novo."); }
  const { pecas, semCadastro } = pecasParaBaixar(os.pecas ?? []);
  if (pecas.length) try { deposito = await depositoPadrao(); saldo = await lerSaldos(pecas.map((p) => p.produto), deposito.id); } catch { throw new AvisoBaixa("Não consegui ler os saldos no Bling agora. Nada mudou. Tente de novo."); }
  const [nossa, itens, estados, abertas, chegaram] = await Promise.all([
    admin.from("os_bling").select("situacao_nome").eq("bling_id", id).single(),
    admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").eq("os_bling_id", id).order("ordem"),
    admin.from("oficina_pecas").select("*").eq("bling_id", id),
    admin.from("compras_itens").select("bling_id, chave, situacao, lote_id, prazo, codigo_usado, qtd, fornecedor, pedido_em").eq("bling_id", id).in("situacao", ["cotando", "marcus", "comprada"]),
    admin.from("compras_itens").select("chave, compras_entradas!inner(situacao)").eq("bling_id", id).eq("situacao", "chegou").neq("compras_entradas.situacao", "feita"),
  ]);
  const erro = nossa.error ?? itens.error ?? estados.error ?? abertas.error ?? chegaram.error;
  if (erro) throw new Error(erro.message);
  const semEntrada = new Set((chegaram.data ?? []).map((c) => String(c.chave)));
  const sacola: NaSacola[] = [...(montarPecas(itens.data!, estados.data!, abertas.data!).get(id)?.values() ?? [])].map((p) => ({ ...p, semEntrada: semEntrada.has(p.chave) }));
  return { impede: impedimentos(sacola, semCadastro, pecas, saldo), itens: pecas, deposito, situacao: String(nossa.data!.situacao_nome ?? "") };
}

async function exigirRobo(admin: Admin): Promise<void> {
  const { data } = await admin.from("robo_estoque").select("visto_em, estado").maybeSingle();
  if (!data?.visto_em || Date.now() - Date.parse(data.visto_em) > SINAL_MS) throw new AvisoBaixa("O robô do estoque está fora do ar: o computador dele pode estar desligado ou sem internet. Nada mudou no Bling.");
  if (data.estado !== "pronto") throw new AvisoBaixa(data.estado === "sem_login" ? "O robô do estoque precisa que alguém entre no Bling na janela dele. Nada mudou no Bling." : "O robô do estoque está com problema. Nada mudou no Bling.");
}
const RECUSAS: Record<string, string> = {
  BAIXA_SEM_OS: "Não achei esta OS na cópia do Bling.", BAIXA_ABERTA: "Já há um pedido em aberto para o estoque desta OS. Veja no alto do Painel de OS.",
  BAIXA_JA_FEITA: "O estoque desta OS já foi baixado. Nada foi pedido de novo.", BAIXA_NAO_HA: "Não há baixa feita pelo sistema nesta OS para devolver.",
};
async function pedir(admin: Admin, p: { id: number; tipo: Tipo; itens: Item[]; deposito: { id: number; nome: string }; por: string; autor: string; destino?: string; autorizado?: string }): Promise<number> {
  const { data, error } = await admin.rpc("baixa_pedir", { p_bling: p.id, p_tipo: p.tipo, p_itens: p.itens, p_deposito: p.deposito.id, p_deposito_nome: p.deposito.nome, p_por: p.por, p_autor: p.autor, p_destino: p.destino ?? null, p_autorizado: p.autorizado ?? null });
  if (!error) return Number(data);
  const r = RECUSAS[error.message] ?? (error.code === "23505" ? RECUSAS.BAIXA_ABERTA : null);
  if (r) throw new AvisoBaixa(r);
  throw new Error(error.message);
}

/**
 * Confere e põe a entrega na fila do robô. "sem_pecas" = a OS não tem peça para baixar: entrega como sempre.
 * A máquina e a sacola continuam onde estão até a baixa ser conferida.
 */
export async function pedirEntrega(admin: Admin, o: { id: number; n: string; limpa: boolean }, eu: { id: string; nome: string }): Promise<"pedida" | "sem_pecas"> {
  if (!o.limpa) throw new AvisoBaixa(`A OS ${o.n} ainda não foi lavada. Com a sacola completa ela já está na fila do Gabriel. Entregue depois de lavar.`);
  await exigirSemPedido(admin, o.id);
  if (await baixaValendo(admin, o.id)) throw new AvisoBaixa(RECUSAS.BAIXA_JA_FEITA);
  const c = await conferir(admin, o.id);
  if (filaDaSituacao(c.situacao) !== "aprovada") throw new AvisoBaixa(`No Bling, a OS ${o.n} está em "${c.situacao}". Só dá para entregar a OS aprovada.`);
  if (c.impede.length) throw new AvisoBaixa(`A OS ${o.n} não pode ser entregue com a baixa do Bling. ${c.impede.join("; ")}. Nada mudou.`);
  if (!c.itens.length) return "sem_pecas";
  await exigirRobo(admin);
  await pedir(admin, { id: o.id, tipo: "baixa", itens: c.itens, deposito: c.deposito, por: eu.id, autor: primeiro(eu.nome) });
  await registrar(admin, primeiro(eu.nome), "Entrega à oficina pedida: esperando a baixa do estoque no Bling", { id: o.id });
  return "pedida";
}

/** Antes de Serviço concluído. Impedida, Montar e afins também podem devolver, depois de a sacola ser desfeita. */
const podeEstornar = (situacao: string) => !/conclu|finaliz|entreg|faturad/i.test(situacao);

/** Todas as peças conferidas de volta: pede o estorno. Só o gestor autoriza; pedido do PCP fica esperando. */
export async function pedirDevolucao(admin: Admin, o: { id: number; n: string }, eu: { id: string; nome: string; perfil: string }, motivo: string, voltar: boolean): Promise<"pedida" | "autorizar"> {
  const gestor = eu.perfil === "gestor", autor = primeiro(eu.nome);
  if (gestor) await exigirRobo(admin);
  const id = await pedir(admin, { id: o.id, tipo: "estorno", itens: [], deposito: { id: 0, nome: "" }, por: eu.id, autor, ...(voltar ? { destino: ORCADA } : {}), ...(gestor ? { autorizado: autor } : {}) });
  await admin.from("oficina_baixas").update({ evidencia: { conferidas_por: autor, motivo } }).eq("id", id);
  await registrar(admin, autor, `Peças conferidas de volta, uma por uma. Devolução ao estoque do Bling pedida${voltar ? `, para a OS voltar a "${ORCADA}"` : ""}: ${motivo}${gestor ? "" : ". Esperando o gestor autorizar"}`, { id: o.id });
  if (gestor) return "pedida";
  await avisarEquipe("gestores", `OS ${o.n}: ${autor} conferiu as peças de volta e pede para devolver ao estoque do Bling${voltar ? ` e voltar a OS para "${ORCADA}"` : ""}. Motivo: ${motivo} Autorize no alto do Painel de OS.`, { os: o.n, id: o.id });
  return "autorizar";
}
/** Só o gestor chama. */
export async function decidirDevolucao(admin: Admin, id: number, sim: boolean, quem: string): Promise<Baixa> {
  if (sim) await exigirRobo(admin);
  const b = await mover(admin, id, ["autorizar"], sim ? { estado: "pendente", autorizado_por: quem, fila_em: agora() } : { estado: "cancelada", terminado_em: agora(), motivo: `${quem} não autorizou.` });
  if (!b) throw new AvisoBaixa("Este pedido já foi decidido. Atualize a tela.");
  await registrar(admin, quem, sim ? "Autorizou a devolução das peças ao estoque do Bling" : "Não autorizou a devolução das peças ao estoque do Bling", { id: b.bling_id });
  return b;
}
/** O robô volta ao Bling só para olhar. Nunca clica em lançar nem em estornar. */
export async function olharDeNovo(admin: Admin, id: number, quem: string): Promise<Baixa> {
  await exigirRobo(admin);
  const b = await mover(admin, id, ["incerta", "divergente"], { estado: "ver", fila_em: agora() });
  if (!b) throw new AvisoBaixa("Este pedido já foi resolvido. Atualize a tela.");
  await registrar(admin, quem, "Pediu para conferir de novo o estoque da OS no Bling", { id: b.bling_id });
  return b;
}
/** Uma pessoa conferiu no Bling e diz o que aconteceu. Fica com o nome dela. */
export async function resolverNaMao(admin: Admin, id: number, aconteceu: boolean, quem: string, nota: string): Promise<Baixa> {
  const b = await mover(admin, id, ["incerta", "divergente"], { estado: aconteceu ? "confirmada" : "cancelada", terminado_em: agora(), motivo: `${quem} conferiu no Bling: ${nota}`.slice(0, 900) });
  if (!b) throw new AvisoBaixa("Este pedido já foi resolvido. Atualize a tela.");
  await registrar(admin, quem, `Conferiu o estoque no Bling à mão: a ${b.tipo === "baixa" ? "baixa" : "devolução"} ${aconteceu ? "aconteceu" : "não aconteceu"}. ${nota}`, { id: b.bling_id });
  if (aconteceu) await concluir(admin, b);
  return b;
}

// ───────────── depois de conferida ─────────────

/** O que vem depois da prova. Uma vez só: quem marca `concluida_em` primeiro é quem faz. */
async function concluir(admin: Admin, b: Baixa): Promise<void> {
  const { data: minha } = await admin.from("oficina_baixas").update({ concluida_em: agora() }).eq("id", b.id).is("concluida_em", null).select("id");
  if (!minha?.length) return;
  const pecas = b.itens.map((i) => `${i.codigo || i.nome} ${numero(i.qtd)} un.${i.antes != null && i.depois != null ? `, ${numero(i.antes)} para ${numero(i.depois)}` : ""}`).join("; ");
  const o = { id: b.bling_id, n: b.numero };
  if (b.tipo === "baixa") {
    await gravarOs(admin, o.id, { na_oficina_em: agora(), na_oficina_por: b.pedido_por, sacola: null });
    await registrar(admin, b.autor, `Sacola entregue na oficina. Baixa conferida no Bling: ${pecas}`, { id: o.id });
    const r = await mudarSituacao(o, CONSERTAR);
    // O estoque já saiu e a OS continua em "Falta mudar no Bling" até alguém mudar.
    if (r.erro) { await registrar(admin, "BSH Flow", r.erro, { id: o.id }); await avisarEquipe("pcp", `OS ${o.n}: o estoque já baixou, mas a situação não mudou. ${r.erro}`, { os: o.n, id: o.id }); }
    await resumo(admin, o).catch((e) => console.error("baixa resumo", e instanceof Error ? e.message : e));
  } else {
    await admin.from("oficina_baixas").update({ estornada_em: agora() }).eq("id", b.estorna!).is("estornada_em", null);
    await registrar(admin, b.autor, `Peças devolvidas ao estoque do Bling, conferido: ${pecas}`, { id: o.id });
    if (b.destino) {
      const fim = agora();
      await admin.from("oficina_pecas").delete().eq("bling_id", o.id);
      await admin.from("oficina_trabalhos").update({ resolvido_em: fim, resolvido_por: b.pedido_por, solucao: `Voltou para ${b.destino}` }).eq("bling_id", o.id).eq("resultado", "parou").is("resolvido_em", null);
      await gravarOs(admin, o.id, { na_oficina_em: null, na_oficina_por: null, sacola: null, liberada_sem_peca_em: null, liberada_sem_peca_por: null, prioridade: false });
      // O Bling não tem o caminho direto de "Consertar equipamento" para "Orçada": passa por "Aprovada".
      let erro = "";
      for (const s of [APROVADA, b.destino]) { erro = (await mudarSituacao(o, s)).erro; if (erro) break; }
      await registrar(admin, "BSH Flow", erro || `A OS voltou para "${b.destino}"`, { id: o.id });
      await avisarEquipe(erro ? "pcp" : "consultor", erro ? `OS ${o.n}: as peças voltaram ao estoque, mas falta mudar a situação para "${b.destino}". ${erro}` : `OS ${o.n} voltou para "${b.destino}". As peças já estão de volta no estoque. Motivo: ${String(b.evidencia.motivo ?? "")}`, { os: o.n, id: o.id });
    }
  }
  // A troca de situação não pode ter mexido no estoque outra vez.
  const depois = await lerSaldos(b.itens.map((i) => i.produto), b.deposito_id).catch(() => null);
  const mexeu = depois ? b.itens.filter((i) => i.depois != null && depois.get(i.produto) !== i.depois) : [];
  if (mexeu.length) {
    const t = `o saldo mudou de novo logo depois da conferência: ${mexeu.map((i) => `${i.codigo || i.nome} estava ${numero(i.depois!)} e agora é ${numero(depois!.get(i.produto) ?? 0)}`).join("; ")}. Pode ser outra venda. Confira os lançamentos no Bling.`;
    await registrar(admin, "BSH Flow", `Estoque: ${t}`, { id: o.id });
    await avisarEquipe("pcp", `OS ${o.n}: ${t}`, { os: o.n, id: o.id });
  }
}
async function resumo(admin: Admin, o: { id: number; n: string }): Promise<void> {
  const [itens, estados] = await Promise.all([
    admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").eq("os_bling_id", o.id).order("ordem"),
    admin.from("oficina_pecas").select("*").eq("bling_id", o.id),
  ]);
  await resumoParaPatricia({ ...o, pecas: [...(montarPecas(itens.data ?? [], estados.data ?? [], []).get(o.id)?.values() ?? [])] }, true);
}

/** Lê os saldos e decide. Saldo pode demorar um instante para aparecer: três leituras antes de dizer que não bate. */
async function conferirResultado(admin: Admin, b: Baixa): Promise<Baixa | null> {
  const marcador = (b.evidencia.marcador as boolean | null) ?? null, recado = String(b.evidencia.recado ?? "");
  let itens = b.itens, v = julgar(b.tipo, itens, marcador, recado);
  for (let i = 0; i < 3; i++) {
    if (i) await espera(2500);
    let s: Map<number, number>;
    try { s = await lerSaldos(b.itens.map((x) => x.produto), b.deposito_id); } catch { continue; }
    itens = b.itens.map((x) => ({ ...x, depois: s.get(x.produto) ?? 0 }));
    v = julgar(b.tipo, itens, marcador, recado);
    if (v.estado !== "divergente") break;
  }
  // O Bling não respondeu nenhuma vez: continua "conferir" e a próxima volta tenta de novo.
  if (itens.some((x) => x.depois == null)) return null;
  const r = await mover(admin, b.id, ["conferir", "ver"], { ...v, itens, terminado_em: agora() });
  if (!r) return null;
  if (r.estado === "confirmada") await concluir(admin, r); else await alertar(admin, r);
  return r;
}
/** Não deu certo ou ficou em dúvida: quem pediu e o PCP ficam sabendo, e ninguém repete sozinho. */
async function alertar(admin: Admin, b: Baixa): Promise<void> {
  const o = { os: b.numero, id: b.bling_id }, que = b.tipo === "baixa" ? "baixa do estoque" : "devolução ao estoque", duvida = b.estado === "incerta" || b.estado === "divergente";
  const t = duvida ? `a ${que} precisa de conferência no Bling. ${b.motivo ?? ""} O sistema não vai repetir sozinho: confira pelo alto do Painel de OS.` : `a ${que} não foi feita. ${b.motivo ?? ""} ${b.tipo === "baixa" ? "A OS continua como estava e a sacola continua com você." : "A OS continua como estava."}`;
  await registrar(admin, "BSH Flow", t[0].toUpperCase() + t.slice(1), { id: b.bling_id });
  await avisarEquipe("pcp", `OS ${b.numero}: ${t}`, o);
}

/** Roda a cada pergunta do robô e também na rotina do banco, para quando o robô é que sumiu. */
export async function zelarBaixas(): Promise<void> {
  const admin = clienteAdmin();
  const { data, error } = await admin.rpc("baixa_zelar");
  if (error) return; // SQL ainda não rodado
  for (const l of (data ?? []) as Record<string, unknown>[]) await alertar(admin, arrumar(l));
  const { data: parados } = await admin.from("oficina_baixas").select("*").eq("estado", "conferir").lt("clicou_em", new Date(Date.now() - 40_000).toISOString()).limit(3);
  for (const l of parados ?? []) await conferirResultado(admin, arrumar(l));
  // Conferida, mas o servidor caiu antes do resto.
  const { data: meio } = await admin.from("oficina_baixas").select("*").eq("estado", "confirmada").is("concluida_em", null).lt("terminado_em", new Date(Date.now() - 120_000).toISOString()).limit(3);
  for (const l of meio ?? []) await concluir(admin, arrumar(l));
}

// ───────────── o robô ─────────────

export type Tarefa = { id: number; os: number; numero: string; acao: "lancar" | "estornar" | "ver"; deposito: string };

export async function roboValido(chave: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(chave)) return false;
  const { data } = await clienteAdmin().from("robo_estoque").select("chave_hash").maybeSingle();
  const a = createHash("sha256").update(chave).digest(), b = Buffer.from(String(data?.chave_hash ?? ""), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function sinalDoRobo(estado: "pronto" | "sem_login" | "erro", detalhe: string, versao: string): Promise<void> {
  const admin = clienteAdmin(), { data: antes } = await admin.from("robo_estoque").select("estado").maybeSingle();
  await admin.from("robo_estoque").update({ visto_em: agora(), estado, detalhe: detalhe.slice(0, 300) || null, versao: versao.slice(0, 30) }).eq("id", 1);
  if (estado === "sem_login" && antes?.estado === "pronto") await avisarEquipe("gestores", "O robô do estoque saiu do Bling. Entre de novo na janela dele, no computador da loja.");
}
/** O próximo pedido, já conferido outra vez. null = nada a fazer. */
export async function proximaTarefa(): Promise<Tarefa | null> {
  const admin = clienteAdmin(), r = await regras(admin);
  if (!r.bling_baixa_nativa) return null;
  const { data, error } = await admin.rpc("baixa_pegar");
  if (error) throw new Error(error.message);
  const b = (data ?? []).map(arrumar)[0] as Baixa | undefined;
  if (!b) return null;
  if (!baixaNativa(r, b.numero)) { await mover(admin, b.id, ["pegou"], { estado: "cancelada", terminado_em: agora(), motivo: "A baixa pelo robô foi desligada." }); return null; }
  return { id: b.id, os: b.bling_id, numero: b.numero, acao: b.estado === "ver" ? "ver" : b.tipo === "baixa" ? "lancar" : "estornar", deposito: b.deposito };
}
/** Última conferência, com a OS já aberta no Bling: anota os saldos de antes e só então deixa clicar. */
export async function podeClicar(id: number): Promise<{ pode: boolean; motivo: string }> {
  const admin = clienteAdmin();
  const { data } = await admin.from("oficina_baixas").select("*").eq("id", id).eq("estado", "pegou").maybeSingle();
  if (!data) return { pode: false, motivo: "Este pedido não está mais na vez." };
  const b = arrumar(data);
  const nao = async (motivo: string) => { const x = await mover(admin, id, ["pegou"], { estado: "recusada", terminado_em: agora(), motivo }); if (x) await alertar(admin, x); return { pode: false, motivo }; };
  if (!baixaNativa(await regras(admin), b.numero)) return nao("A baixa pelo robô foi desligada.");
  let saldo: Map<number, number>, pecas: Item[];
  try {
    const os = (await blingGet<{ data?: { pecas?: ItemOs[] } }>(`/ordens/servico/${b.bling_id}`)).data;
    await relerUmaOs(b.bling_id);
    pecas = pecasParaBaixar(os?.pecas ?? []).pecas;
    saldo = await lerSaldos(b.itens.map((i) => i.produto), b.deposito_id);
  } catch { return nao("Não consegui ler a OS ou os saldos no Bling na hora de clicar."); }
  const { data: nossa } = await admin.from("os_bling").select("situacao_nome").eq("bling_id", b.bling_id).single(), situacao = String(nossa?.situacao_nome ?? "");
  if (b.tipo === "baixa" ? filaDaSituacao(situacao) !== "aprovada" : !podeEstornar(situacao)) return nao(`A OS mudou para "${situacao}" no Bling.`);
  const igual = (x: Item) => pecas.some((p) => p.produto === x.produto && p.qtd === x.qtd);
  if (pecas.length !== b.itens.length || !b.itens.every(igual)) return nao("As peças da OS mudaram no Bling depois do pedido. Confira a sacola e peça de novo.");
  const sem = b.tipo === "baixa" ? b.itens.filter((i) => (saldo.get(i.produto) ?? 0) < i.qtd) : [];
  if (sem.length) return nao(`${sem.map((i) => textoSaldo(i, saldo.get(i.produto) ?? 0)).join("; ")}.`);
  const foi = await mover(admin, id, ["pegou"], { estado: "clicando", clicou_em: agora(), itens: b.itens.map((i) => ({ ...i, antes: saldo.get(i.produto) ?? 0, depois: null })) });
  return foi ? { pode: true, motivo: "" } : { pode: false, motivo: "Este pedido não está mais na vez." };
}
/** O que o robô viu. `marcador` = a OS mostra "Estoque lançado"; null = não conseguiu ver. */
export async function resultadoDoRobo(id: number, v: { clicou: boolean; marcador: boolean | null; recado: string }): Promise<Estado | null> {
  const admin = clienteAdmin(), { data } = await admin.from("oficina_baixas").select("*").eq("id", id).in("estado", ["pegou", "clicando", "ver"]).maybeSingle();
  if (!data) return null;
  const b = arrumar(data), evidencia = { ...b.evidencia, marcador: v.marcador, recado: v.recado.slice(0, 500), visto_em: agora() };
  // Parou antes de pedir a vez do clique: nada aconteceu no Bling.
  if (b.estado === "pegou") {
    const jaEstava = v.marcador === (b.tipo === "baixa");
    const x = await mover(admin, id, ["pegou"], { evidencia, terminado_em: agora(), ...(jaEstava ? { estado: "divergente", motivo: b.tipo === "baixa" ? "A OS já estava com o estoque lançado no Bling antes de o robô clicar. Ele não clicou." : "A OS já estava sem estoque lançado no Bling antes de o robô clicar. Ele não clicou." } : { estado: "recusada", motivo: v.recado || "O robô não conseguiu abrir a OS no Bling." }) });
    if (x) await alertar(admin, x);
    return x?.estado ?? null;
  }
  // Só olhou e não conseguiu ver: continua em dúvida, para a pessoa.
  if (b.estado === "ver" && v.marcador == null) { const x = await mover(admin, id, ["ver"], { evidencia, estado: "incerta", motivo: `O robô não conseguiu ver a OS no Bling. ${v.recado}`.trim() }); return x?.estado ?? null; }
  const x = await mover(admin, id, [b.estado], { evidencia, estado: b.estado === "ver" ? "ver" : "conferir" });
  return x ? (await conferirResultado(admin, x))?.estado ?? x.estado : null;
}
