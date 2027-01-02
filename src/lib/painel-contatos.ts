// Registro do contato com o cliente no Painel de OS (protótipo V3 aprovado pelo gestor em 27/12/2026).
// Só regras: o que o cliente pode responder em cada assunto e quando a OS volta ao "Fazer hoje".
// É anotação nossa: não muda o Bling nem manda mensagem. O que precisa ser mudado lá vira a próxima ação.
import { lojaAberta } from "./painel.ts";
import { contatoVale, diaBr, proximoAberto, somarDias, type ContatoAtual, type OsFiltravel } from "./painel-filtros.ts";

type Pede = "" | "dia" | "motivo";
type Opcao = { titulo: string; explica: string; pede: Pede; volta: "amanha" | "dia" | "nunca" | 1 | 2 };
/** Respostas possíveis. `volta`: próximo dia de loja, o dia escolhido, nunca, ou n dias úteis. */
export const RESPOSTAS: Record<string, Opcao> = {
  aceitou: { titulo: "Aceitou o orçamento", explica: "Escolher o dia da retirada", pede: "dia", volta: "amanha" },
  retorno: { titulo: "Retorno combinado", explica: "Escolher o dia", pede: "dia", volta: "dia" },
  nao_respondeu: { titulo: "Não respondeu", explica: "Volta no próximo dia de loja", pede: "", volta: "amanha" },
  caro: { titulo: "Achou caro", explica: "Consultor revê; volta em 1 dia útil", pede: "", volta: 1 },
  autorizacao: { titulo: "Espera autorização da empresa", explica: "Volta em 2 dias úteis", pede: "", volta: 2 },
  nao_vai: { titulo: "Não vai consertar", explica: "Escolher o motivo", pede: "motivo", volta: "amanha" },
  nova_data: { titulo: "Aceitou nova data", explica: "Escolher o dia", pede: "dia", volta: "amanha" },
  nao_espera: { titulo: "Não aceita esperar", explica: "Avisa o Marcus na Chavinha", pede: "", volta: "amanha" },
  vem_buscar: { titulo: "Vem buscar", explica: "Escolher o dia", pede: "dia", volta: "dia" },
  entrega: { titulo: "Pediu entrega", explica: "Volta no próximo dia de loja para combinar", pede: "", volta: "amanha" },
  nova_proposta: { titulo: "Aceita com nova proposta", explica: "Consultor revê o orçamento", pede: "", volta: "amanha" },
  outra_maquina: { titulo: "Quer máquina usada ou nova", explica: "Volta no próximo dia de loja com uma oferta", pede: "", volta: "amanha" },
  gestor: { titulo: "Preciso do gestor", explica: "Escreva acima o que precisa; avisa o Marcus na Chavinha", pede: "", volta: "amanha" },
  nao_quer: { titulo: "Não quer mesmo", explica: "Sai da recuperação", pede: "", volta: "nunca" },
};
const PRONTAS = ["vem_buscar", "nao_respondeu", "entrega", "retorno", "gestor"];
export const OPCOES: Record<string, string[]> = {
  ap: ["aceitou", "retorno", "nao_respondeu", "caro", "autorizacao", "nao_vai", "gestor"],
  ri: ["nova_data", "nao_respondeu", "nao_espera", "gestor"],
  pr: PRONTAS,
  re: ["nova_proposta", "outra_maquina", "nao_respondeu", "nao_quer", "gestor"],
  tx: PRONTAS,
};
export const MOTIVOS = ["Preço", "Comprou outra", "Não precisa agora", "Outro"];
export const MAX_OBS = 300;
/** O que o cliente achou, marcado na negociação: serve para a IA sugerir e para saber por que se perde. */
export const OBJECOES = ["Achou caro", "Demora demais", "Sem dinheiro agora", "Quer parcelar", "Prefere comprar outra", "Não confia no conserto", "Depende de outra pessoa"];
/** Decisões que, com a aprovação comercial ligada, só valem pela Central de Fechamento. */
export const DECISOES = ["aceitou", "nao_vai"];

/** Contato como vai para a tela. `quando`: dia de Manaus; `hora`: "14:05". */
export type Contato = {
  id: number; bling_id: number; numero: string; fila: string; resultado: string; dia: string | null; motivo: string | null; obs: string | null;
  volta: string | null; objecoes?: string[]; por: string; quem: string; quando: string; hora: string;
};

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaExiste = (d: string) => DIA.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && somarDias(d, 0) === d;
/** n-ésimo dia útil depois de hoje (segunda a sexta, sem feriados), como nos prazos da loja. */
export function diaUtil(hoje: string, n: number, feriados: ReadonlySet<string>): string {
  let d = hoje;
  for (let i = 0; n > 0 && i < 60; i++) {
    d = somarDias(d, 1);
    const s = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (s !== 0 && s !== 6 && !feriados.has(d)) n--;
  }
  return d;
}
/** Dias oferecidos com um toque. Aceitou o orçamento: a partir do prazo de 4 dias úteis. "Vem buscar" pode ser hoje. */
export function diasSugeridos(resultado: string, hoje: string, feriados: ReadonlySet<string>): string[] {
  const l = resultado === "aceitou" ? [diaUtil(hoje, 4, feriados)] : resultado === "vem_buscar" && lojaAberta(hoje, feriados) ? [hoje] : [proximoAberto(hoje, feriados)];
  while (l.length < (resultado === "aceitou" ? 3 : 4)) l.push(proximoAberto(l[l.length - 1], feriados));
  return l;
}

export type Pedido = { fila: string; resultado: string; dia?: string | null; motivo?: string | null; obs?: string | null; objecoes?: string[]; /** Dia do próximo contato, quando a pessoa escolhe outro. */ proximo?: string | null };
export type Conferido = { ok: true; objecoes: string[]; dia: string | null; motivo: string | null; obs: string | null; volta: string | null } | { ok: false; erro: string };
/** Confere o que veio da tela e diz quando a OS volta. Vale no servidor; a tela usa a mesma para avisar antes. */
export function conferirContato(p: Pedido, hoje: string, feriados: ReadonlySet<string>): Conferido {
  const r = Object.hasOwn(OPCOES, p.fila) && OPCOES[p.fila].includes(p.resultado) ? RESPOSTAS[p.resultado] : null;
  if (!r) return { ok: false, erro: "Essa resposta não serve para a situação da OS. Atualize a tela." };
  const obs = String(p.obs ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_OBS) || null;
  if (p.resultado === "gestor" && !obs) return { ok: false, erro: "Escreva na observação o que você precisa do gestor." };
  let dia: string | null = null, motivo: string | null = null;
  if (r.pede === "dia") {
    dia = String(p.dia ?? "");
    if (!diaExiste(dia)) return { ok: false, erro: "Escolha o dia." };
    if (dia < hoje || (dia === hoje && p.resultado !== "vem_buscar")) return { ok: false, erro: "Escolha um dia depois de hoje." };
    if (dia > somarDias(hoje, 180)) return { ok: false, erro: "Esse dia está longe demais. Confira o ano." };
    if (!lojaAberta(dia, feriados)) return { ok: false, erro: "A loja não abre nesse dia. Escolha outro." };
  }
  if (r.pede === "motivo") {
    motivo = String(p.motivo ?? "");
    if (!MOTIVOS.includes(motivo)) return { ok: false, erro: "Escolha o motivo." };
  }
  const amanha = proximoAberto(hoje, feriados);
  const objecoes = OBJECOES.filter((o) => p.objecoes?.includes(o));
  if (p.proximo && r.volta !== "nunca" && r.pede === "") {
    if (!diaExiste(p.proximo) || p.proximo <= hoje || p.proximo > somarDias(hoje, 180)) return { ok: false, erro: "Confira o dia do próximo contato." };
    if (!lojaAberta(p.proximo, feriados)) return { ok: false, erro: "A loja não abre no dia do próximo contato. Escolha outro." };
    return { ok: true, dia, motivo, obs, volta: p.proximo, objecoes };
  }
  const volta = r.volta === "nunca" ? null : r.volta === "amanha" ? amanha : r.volta === "dia" ? (dia === hoje ? amanha : dia) : diaUtil(hoje, r.volta, feriados);
  return { ok: true, dia, motivo, obs, volta, objecoes };
}

/** Uma linha para a lista e para o histórico. */
export function textoDoContato(c: Pick<Contato, "resultado" | "dia" | "motivo">, hoje: string, vezes = 1): string {
  const d = c.dia ? diaBr(c.dia, hoje) : "";
  switch (c.resultado) {
    case "aceitou": return `Aceitou, retirada ${d}`;
    case "retorno": return `Retorno combinado para ${d}`;
    case "nova_data": return `Aceitou nova data: ${d}`;
    case "vem_buscar": return `Vem buscar ${d}`;
    case "nao_vai": return `Não vai consertar: ${(c.motivo ?? "").toLowerCase()}`;
    case "nao_respondeu": return vezes > 1 ? `Não respondeu (${vezes}ª vez)` : "Não respondeu";
  }
  return RESPOSTAS[c.resultado]?.titulo ?? c.resultado;
}

/** Último contato de cada OS. `lista`: do mais novo para o mais antigo. */
export function contatosPorOs(lista: Contato[], hoje: string): Map<number, ContatoAtual> {
  const m = new Map<number, ContatoAtual>();
  const contando = new Set<number>();
  for (const c of lista) {
    const u = m.get(c.bling_id);
    if (!u) {
      m.set(c.bling_id, { fila: c.fila, resultado: c.resultado, dia: c.dia, motivo: c.motivo, volta: c.volta, vezes: 1, texto: "" });
      if (c.resultado === "nao_respondeu") contando.add(c.bling_id);
    } else if (contando.has(c.bling_id)) {
      if (c.resultado === "nao_respondeu" && c.fila === u.fila) u.vezes++; else contando.delete(c.bling_id);
    }
  }
  for (const u of m.values()) u.texto = textoDoContato(u, hoje, u.vezes);
  return m;
}

/** O que alguém ainda precisa mudar no Bling depois do contato (o Painel não muda sozinho). */
export function faltaNoBling(o: OsFiltravel): string {
  const c = contatoVale(o);
  if (c?.resultado === "aceitou") return "Passar para Aprovada no Bling";
  if (c?.resultado === "nao_vai") return "Passar para Não aprovada no Bling";
  if (c?.resultado === "nova_data" && c.dia !== o.dataPrevista) return "Lançar a nova data no Bling";
  return "";
}
const AO_VOLTAR: Record<string, string> = {
  retorno: "Retornar ao cliente", nao_respondeu: "Tentar de novo", caro: "Ligar com a nova condição", autorizacao: "Perguntar pela autorização",
  nao_espera: "Resolver com o Marcus", vem_buscar: "Conferir se veio buscar", entrega: "Combinar a entrega", nova_proposta: "Rever o orçamento", outra_maquina: "Oferecer outra máquina", gestor: "Ver a resposta do Marcus",
};
/** Próxima ação depois de um contato; null = vale a de sempre. */
export function acaoDoContato(o: OsFiltravel, hoje: string): { titulo: string; nota: string; alerta: boolean } | null {
  const c = contatoVale(o);
  if (!c) return null;
  const volta = c.volta && c.volta > hoje ? `volta ${diaBr(c.volta, hoje)}` : "";
  const nota = [c.texto, volta].filter(Boolean).join(" · ");
  const bling = faltaNoBling(o);
  if (bling) return { titulo: bling, nota, alerta: true };
  if (volta) return { titulo: `Volta à fila ${diaBr(c.volta!, hoje)}`, nota: c.texto, alerta: false };
  return c.resultado in AO_VOLTAR ? { titulo: AO_VOLTAR[c.resultado], nota, alerta: true } : null;
}
/** Dia dito pelo cliente que ainda não é a Data prevista do Bling (aparece embaixo da Data combinada). */
export function diaAnotado(o: OsFiltravel): string | null {
  const c = contatoVale(o);
  return c && ["aceitou", "nova_data", "vem_buscar"].includes(c.resultado) && c.dia !== o.dataPrevista ? c.dia : null;
}
