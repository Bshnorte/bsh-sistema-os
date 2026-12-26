"use server";

import { exigirOficina } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { lerArrumacao, lerRelatorio, nomeMes, nomePrateleira } from "@/lib/otimizacao-estoque";
import { relerLocais } from "@/lib/otimizacao-estoque-servidor";
import type { R } from "../acoes";

// Grava só no nosso banco. Nada muda no Bling.

const falhou = (onde: string, e: unknown): R => { console.error(`otimizacao ${onde}`, e instanceof Error ? e.message : e); return { erro: "Não consegui salvar agora. Tente de novo." }; };

export async function salvarArrumacao(prateleira: string, valores: number[]): Promise<R> {
  const eu = await exigirOficina(), a = lerArrumacao(String(prateleira), Array.isArray(valores) ? valores : []);
  if (!a) return { erro: "Confira os números: o último pote tem que ser maior que o primeiro, com até 30 potes por fileira." };
  const { error } = await clienteAdmin().from("estoque_arrumacao").upsert({ prateleira, primeiro: a[0], ultimo: a[1], por_fileira: a[2], por: eu.nome, em: new Date().toISOString() });
  return error ? falhou("arrumacao", error.message) : { ok: `${nomePrateleira(prateleira)} corrigida para todos.` };
}

/** A pessoa trocou o local no Bling e quer ver aqui agora. */
export async function relerDoBling(codigos: string[]): Promise<R> {
  await exigirOficina();
  const c = (Array.isArray(codigos) ? codigos : []).filter((x) => typeof x === "string" && x).slice(0, 30);
  try {
    const { data, error } = await clienteAdmin().from("estoque_pecas").select("produto_id").in("codigo", c).limit(30);
    if (error) throw new Error(error.message);
    const n = await relerLocais((data ?? []).map((x) => Number(x.produto_id)));
    return { ok: n ? "Localização lida de novo no Bling." : "Nada para ler." };
  } catch (e) {
    console.error("otimizacao reler", e instanceof Error ? e.message : e);
    return { erro: "O Bling não respondeu agora. Tente de novo." };
  }
}

/** Tabela copiada da tela do Bling: saldos = localizações; maior circulação = saídas do mês. */
export async function importarRelatorio(mes: string, texto: string): Promise<R> {
  const eu = await exigirOficina();
  if (eu.perfil !== "gestor") return { erro: "Só o gestor carrega o relatório." };
  const r = lerRelatorio(String(texto));
  if (!r || !r.linhas.length) return { erro: "Não reconheci a tabela. Copie com a linha dos títulos: Código, Produto, Localização e Quantidade." };
  const admin = clienteAdmin();
  if (r.tipo === "saldos") {
    const { data, error } = await admin.rpc("gravar_locais_estoque", { p_itens: r.linhas.map((x) => ({ codigo: x.codigo, local: x.local })) });
    if (error) return falhou("locais", error.message);
    return Number(data) ? { ok: `Localização de ${Number(data)} produtos guardada.` } : { erro: "Nenhum código conhecido. Leia o saldo do Bling primeiro." };
  }
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(String(mes))) return { erro: "Escolha o mês do relatório." };
  const { data, error } = await admin.rpc("gravar_saidas_mes", { p_mes: `${mes}-01`, p_itens: r.linhas.filter((x) => x.quantidade > 0) });
  if (error?.message.includes("MES_DA_FOTO")) return { erro: "Este mês já é contado pela leitura diária do sistema." };
  return error ? falhou("mes", error.message) : { ok: `Saídas de ${nomeMes(mes)} guardadas: ${Number(data)} códigos.` };
}
