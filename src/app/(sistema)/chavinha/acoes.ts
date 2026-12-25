"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { atualizarResumoAoAbrir } from "../resumo/acoes";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { carregarPainel } from "../painel/dados";
import { doCliente, nomesParecidos, MAX_OS_POR_PERGUNTA, type ClienteParecido, type OsDoCliente, type RespostaOs } from "@/lib/chavinha";

// Chavinha responde sobre uma OS pelo número (gestor, 24/12/2026). Sem IA e só leitura:
// usa o mesmo Resumo da OS, relido do Bling se a cópia tem mais de 1 minuto. Nada é gravado
// no Bling e nada vai ao cliente. PCP não vê valores.

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const curto = (t: string, max: number) => {
  const limpo = t.replace(/\s+/g, " ").trim();
  return limpo.length > max ? `${limpo.slice(0, max).replace(/\s+\S*$/, "")}…` : limpo;
};

export type RespostaChavinha = { os: RespostaOs[]; naoAchei: string[]; falhou: string[] };

export async function consultarOs(numeros: string[]): Promise<RespostaChavinha> {
  const usuario = await usuarioAtual();
  const verValores = usuario.perfil !== "pcp";
  const pedidos = [...new Set((Array.isArray(numeros) ? numeros : []).map(String))].filter((n) => /^\d{4,8}$/.test(n)).slice(0, MAX_OS_POR_PERGUNTA);
  const saida: RespostaChavinha = { os: [], naoAchei: [], falhou: [] };
  if (!pedidos.length) return saida;

  const { data, error } = await clienteAdmin().from("os_bling").select("bling_id, numero").in("numero", pedidos).order("bling_id", { ascending: false });
  if (error) return { ...saida, falhou: pedidos };

  await Promise.all(pedidos.map(async (numero) => {
    const iguais = (data ?? []).filter((o) => String(o.numero) === numero);
    if (!iguais.length) { saida.naoAchei.push(numero); return; }
    try {
      const { resumo: r, aviso } = await atualizarResumoAoAbrir(Number(iguais[0].bling_id));
      if (r.tipo !== "ok") { saida.falhou.push(numero); return; }
      const d = r.dados;
      // Sem registro da mudança de situação, não afirma há quanto tempo: mostra a data de entrada.
      const ha = r.aberta && !d.estimado && d.dias
        ? ` há ${d.dias} ${d.uteis ? (d.dias === 1 ? "dia útil" : "dias úteis") : d.dias === 1 ? "dia" : "dias"}` : "";
      const pecas = r.itens.filter((i) => i.tipo === "peca").map((i) => `${i.quantidade > 1 ? `${i.quantidade} ` : ""}${curto(i.nome ?? i.codigo ?? "peça", 60)}`);
      const linhas = [
        { rotulo: "Máquina", valor: r.maquina },
        { rotulo: "Cliente", valor: r.cliente.nome },
        ...(d.entrada ? [{ rotulo: "Entrada", valor: d.entrada.split("-").reverse().join("/") }] : []),
        { rotulo: "Técnico", valor: curto(r.obs.tecnico, 280) || "Ainda não escreveu nada" },
        { rotulo: "Peças", valor: pecas.length ? `${pecas.slice(0, 6).join(", ")}${pecas.length > 6 ? ` e mais ${pecas.length - 6}` : ""}` : "Nenhuma na OS" },
      ];
      if (verValores && r.aberta) linhas.push({ rotulo: "Falta receber", valor: d.falta == null ? "Sem valor na OS" : reais(d.falta) });
      const avisos: string[] = [];
      if (verValores && r.aberta && d.conferir) avisos.push("As observações falam em pagamento sem um valor claro. Confira antes de cobrar.");
      if (iguais.length > 1) avisos.push(`O Bling tem ${iguais.length} OS com este número. Mostrei a mais nova.`);
      if (aviso) avisos.push(aviso);
      saida.os.push({ numero, blingId: r.blingId, frase: `A ${numero} está em ${r.situacao}${ha}.`, linhas, avisos });
    } catch {
      saida.falhou.push(numero);
    }
  }));
  saida.os.sort((a, b) => pedidos.indexOf(a.numero) - pedidos.indexOf(b.numero));
  return saida;
}

// ---------- OS não finalizadas de um cliente (gestor, 25/12/2026) ----------

const MAX_CLIENTES = 8;

export type RespostaCliente =
  | { tipo: "lista"; cliente: string; os: OsDoCliente[] }
  | { tipo: "escolher"; clientes: ClienteParecido[]; total: number; parecido: boolean }
  | { tipo: "nada" };

type Aberta = { bling_id: number; numero: string; data: string | null; situacao_nome: string | null; equipamento: string | null; cliente_id: string | null; contato: string | null };

/** Todas as não finalizadas da cópia do Bling, com o nome do contato (vale para OS sem cliente ligado). */
async function lerAbertas(): Promise<Aberta[]> {
  const todas: Aberta[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await clienteAdmin()
      .from("os_bling")
      .select("bling_id, numero, data, situacao_nome, equipamento, cliente_id, contato:bruto->contato->>nome")
      .not("situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`)
      .order("bling_id")
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    todas.push(...((data ?? []) as unknown as Aberta[]));
    if (!data || data.length < 1000) return todas;
  }
}

/**
 * Lista as OS não finalizadas do cliente, com o mesmo cálculo do Painel. Só leitura.
 * Nome que serve para mais de um cliente nunca mistura: devolve os nomes para escolher (chave).
 */
export async function consultarCliente(nome: string, chave?: string): Promise<RespostaCliente> {
  const usuario = await usuarioAtual();
  const verValores = usuario.perfil !== "pcp";
  const [painel, abertas] = await Promise.all([carregarPainel(), lerAbertas()]);
  const noPainel = new Map(painel.lista.map((o) => [Number(o.bling_id), o]));
  const itens = abertas.map((o) => {
    const p = noPainel.get(Number(o.bling_id));
    const cliente = (p?.cliente_id && p.cliente !== "Cliente não ligado" ? p.cliente : o.contato)?.trim() || "";
    return { o, p, cliente, chave: o.cliente_id ?? `contato:${cliente.toLowerCase()}` };
  });
  const pedido = String(nome ?? "").slice(0, 120);
  const exatas = doCliente(pedido, itens);
  // Só parecido (letra trocada): nunca responde direto, a pessoa confirma o cliente.
  const parecido = !exatas.length;
  const achadas = parecido ? nomesParecidos(pedido, itens) : exatas;
  const porCliente = new Map<string, typeof achadas>();
  for (const i of achadas) porCliente.set(i.chave, [...(porCliente.get(i.chave) ?? []), i]);
  if (!porCliente.size) return { tipo: "nada" };

  const escolhido = chave ? porCliente.get(chave) : porCliente.size === 1 && !parecido ? achadas : undefined;
  if (chave && !escolhido) return { tipo: "nada" };
  if (!escolhido) {
    const clientes = [...porCliente].map(([c, l]) => ({ chave: c, nome: l[0].cliente, quantas: l.length, numeros: l.slice(-3).reverse().map((i) => i.o.numero) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return { tipo: "escolher", clientes: clientes.slice(0, MAX_CLIENTES), total: clientes.length, parecido };
  }

  const os = escolhido
    .sort((a, b) => (a.o.data ?? "9").localeCompare(b.o.data ?? "9") || Number(a.o.bling_id) - Number(b.o.bling_id))
    .map(({ o, p }): OsDoCliente => {
      const entrada = o.data ? `entrou em ${o.data.slice(0, 10).split("-").reverse().join("/")}` : "";
      // Sem registro da mudança de situação, não afirma há quanto tempo: mostra a data de entrada.
      const tempo = p && !p.estimado && p.dias ? `há ${p.dias} ${p.dias === 1 ? "dia" : "dias"}${p.uteis ? (p.dias === 1 ? " útil" : " úteis") : ""}` : entrada;
      const falta = !verValores || !p ? null : p.conferirPagamento ? "Conferir pagamento" : p.falta == null ? "Sem valor na OS" : p.falta > 0 ? `Falta receber ${reais(p.falta)}` : p.valor ? "Pago" : "Sem valor na OS";
      return { numero: o.numero, blingId: Number(o.bling_id), maquina: p?.maquina ?? curto(o.equipamento ?? "", 80), situacao: p?.situacao ?? o.situacao_nome ?? "Sem situação", tempo, falta };
    });
  return { tipo: "lista", cliente: escolhido[0].cliente, os };
}
