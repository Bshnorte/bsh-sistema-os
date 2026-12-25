import "server-only";
import { clienteAdmin } from "@/lib/bling";
import { linhaDoacao, obsComDoacao, obsSemDoacao } from "@/lib/hunter";
import { escreveObs, lerRegras } from "@/lib/oficina";
import { gravarObs } from "@/lib/revisao-ia-servidor";

/**
 * Peça tirada (ou devolvida) de uma doadora: escreve nas observações internas da OS dela no Bling
 * (gestor, 25/12/2026). Só com parametros_loja.oficina.bling_obs com "doadora", depois do teste controlado.
 * Devolve "" quando escreveu, ou o recado para a pessoa escrever à mão. Nunca lança erro.
 */
export async function anotarDoacao(d: { doadora: number; codigo: string; destino: number | null; quem: string; desfazer?: boolean }): Promise<string> {
  try {
    const admin = clienteAdmin(), codigo = d.codigo.trim();
    const [par, oss, item] = await Promise.all([
      admin.from("parametros_loja").select("valor").eq("chave", "oficina").maybeSingle(),
      admin.from("os_bling").select("bling_id, numero").in("bling_id", [d.doadora, ...(d.destino ? [d.destino] : [])]),
      admin.from("os_bling_itens").select("nome").eq("codigo", codigo).not("nome", "is", null).limit(1).maybeSingle(),
    ]);
    const numero = (id: number | null) => (oss.data ?? []).find((o) => Number(o.bling_id) === id)?.numero as string | undefined;
    const n = String(numero(d.doadora) ?? "");
    if (!n) return "Não achei a OS doadora para anotar no Bling.";
    const quando = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });
    const linha = linhaDoacao({ codigo, nome: String(item.data?.nome ?? ""), destino: numero(d.destino) ?? null, quando, quem: d.quem });
    const aMao = d.desfazer ? `Nas observações internas da OS ${n}, no Bling, apague a linha da peça ${codigo}.` : `Escreva nas observações internas da OS ${n}, no Bling: ${linha}`;
    if (!escreveObs(lerRegras(par.data?.valor), "doadora", n)) return aMao;
    const erro = d.desfazer ? await gravarObs(d.doadora, (a) => obsSemDoacao(a, codigo), "") : await gravarObs(d.doadora, (a) => obsComDoacao(a, codigo, linha), linha);
    if (!erro) return "";
    console.error("peca doada", d.doadora, erro);
    return `Não tive a confirmação do Bling. Confira. ${aMao}`;
  } catch (e) {
    console.error("peca doada", d.doadora, e instanceof Error ? e.message : e);
    return "A peça ficou marcada aqui, mas não consegui anotar no Bling. Confira as observações internas da doadora.";
  }
}
