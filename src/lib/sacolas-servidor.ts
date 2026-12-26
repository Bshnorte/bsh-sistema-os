import "server-only";
import { cache } from "react";
import { clienteAdmin } from "@/lib/supabase/admin";
import { primeiraLinha } from "@/lib/padronizacao";
import { chaveDaPeca, type Oficina } from "@/lib/oficina-servidor";
import { ATIVA_NA_OFICINA, sacolaADesfazer, saiuSemUsar, unidadesNaSacola } from "@/lib/oficina";

// Sacolas a desfazer (gestor, 25/12/2026): a sacola é um segundo estoque físico. Quando a OS sai da fila,
// as peças voltam ao estoque principal e o PCP confirma uma por uma. Nada é liberado sozinho.
// Quem chama já conferiu o perfil (gestor ou PCP).

export type PecaSacola = { chave: string; codigo: string; nome: string; qtd: number; origem: string };
export type SacolaParada = {
  id: number; n: string; maq: string; cli: string; situacao: string;
  /** Vazio quando as peças já tinham ido para a oficina. */
  sacola: number | null;
  /** O conserto não aconteceu: "as peças foram usadas" não é uma saída. */
  semUso: boolean;
  desde: string; horas: number; pecas: PecaSacola[];
};

type LinhaOs = { bling_id: number; numero: string; situacao_nome: string | null; equipamento: string | null; cliente_id: string | null };

export const carregarSacolas = cache(async (of: Oficina): Promise<SacolaParada[]> => {
  if (of.semSql || of.erro) return [];
  const admin = clienteAdmin(), ativas = new Set(of.entrada.os.filter((o) => ATIVA_NA_OFICINA.has(o.st)).map((o) => o.id));
  const colunas = "bling_id, numero, situacao_nome, equipamento, cliente_id";
  const [presas, paradas] = await Promise.all([
    admin.from("oficina_os").select(`bling_id, sacola, atualizado_em, os_bling!inner(${colunas})`).not("sacola", "is", null).limit(999),
    // Já entregue na oficina e o conserto não aconteceu: as peças estão lá e também precisam voltar.
    admin.from("os_bling").select(`${colunas}, oficina_pecas!inner(chave)`).eq("oficina_pecas.situacao", "ok")
      .or("situacao_nome.ilike.%impedid%,situacao_nome.ilike.%montar%,situacao_nome.ilike.%remontad%,situacao_nome.ilike.%aprovada%,situacao_nome.ilike.%sem conserto%,situacao_nome.ilike.%sucata%,situacao_nome.ilike.%cancel%").limit(500),
  ]);
  const erro = presas.error ?? paradas.error;
  if (erro) throw new Error(erro.message);
  const os = new Map<number, { l: LinhaOs; sacola: number | null; em: string | null }>();
  for (const l of paradas.data as unknown as LinhaOs[]) os.set(Number(l.bling_id), { l, sacola: null, em: null });
  for (const p of presas.data as unknown as { bling_id: number; sacola: number; atualizado_em: string; os_bling: LinhaOs }[]) os.set(Number(p.bling_id), { l: p.os_bling, sacola: Number(p.sacola), em: p.atualizado_em });
  for (const id of os.keys()) if (ativas.has(id)) os.delete(id);
  const ids = [...os.keys()];
  if (!ids.length) return [];

  const clientes = [...new Set([...os.values()].map((x) => x.l.cliente_id).filter((x): x is string => Boolean(x)))];
  const [guardadas, itens, hist, nomes] = await Promise.all([
    admin.from("oficina_pecas").select("*").eq("situacao", "ok").in("bling_id", ids).limit(3000),
    admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").in("os_bling_id", ids).limit(3000),
    admin.from("os_bling_situacoes").select("bling_id, visto_em").in("bling_id", ids).order("visto_em", { ascending: false }).limit(3000),
    admin.from("clientes").select("id, nome").in("id", clientes),
  ]);
  const falhou = guardadas.error ?? itens.error;
  if (falhou) throw new Error(falhou.message);
  const agora = Date.now();
  return ids.flatMap((id) => {
    const { l, sacola, em } = os.get(id)!, situacao = String(l.situacao_nome ?? "");
    const minhas = (guardadas.data ?? []).filter((g) => Number(g.bling_id) === id);
    if (!sacolaADesfazer({ ativa: false, situacao, sacola, naSacola: minhas.length })) return [];
    const doBling = (itens.data ?? []).filter((i) => Number(i.os_bling_id) === id);
    const pecas = minhas.map((g) => {
      const iguais = doBling.filter((i) => chaveDaPeca(i.codigo as string, i.nome as string) === g.chave);
      return {
        chave: String(g.chave), codigo: String(iguais[0]?.codigo ?? "").trim() || String(g.chave), nome: String(iguais[0]?.nome ?? "").trim() || "Peça que saiu da OS no Bling",
        qtd: unidadesNaSacola(g, iguais.reduce((s, i) => s + (Number(i.quantidade ?? 1) || 1), 0) || Number(g.guardada ?? 1)), origem: String(g.origem ?? "Estoque"),
      };
    });
    // Conta desde a saída da fila; sem histórico, desde a última mexida na sacola.
    const desde = String((hist.data ?? []).find((h) => Number(h.bling_id) === id)?.visto_em ?? em ?? minhas[0].em);
    return [{
      id, n: String(l.numero), maq: primeiraLinha(l.equipamento ?? "") || "Máquina sem nome", cli: String((nomes.data ?? []).find((c) => c.id === l.cliente_id)?.nome ?? "Cliente sem cadastro"),
      situacao, sacola, semUso: saiuSemUsar(situacao), desde, horas: Math.max(0, Math.floor((agora - Date.parse(desde)) / 3600_000)), pecas,
    }];
  }).sort((a, b) => a.desde.localeCompare(b.desde));
});
