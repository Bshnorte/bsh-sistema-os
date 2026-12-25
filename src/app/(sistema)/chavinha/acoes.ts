"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { atualizarResumoAoAbrir } from "../resumo/acoes";
import { MAX_OS_POR_PERGUNTA, type RespostaOs } from "@/lib/chavinha";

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
