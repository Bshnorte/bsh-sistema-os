import { gerarCsv, tabelaContagens, tabelaProdutos, tabelaReposicionamentos } from "@/lib/inventario";
import { lerRelatorio, quemConta } from "@/lib/inventario-servidor";
import { gerarXlsx } from "@/lib/planilha-escrever";

export const maxDuration = 60;

/** Relatório do inventário em Excel ou CSV. Só leitura. */
export async function GET(req: Request) {
  const eu = await quemConta();
  if (!eu) return new Response("Seu acesso ao inventário não está liberado.", { status: 403 });
  const p = new URL(req.url).searchParams, sessao = Number(p.get("sessao")), tipo = p.get("tipo") ?? "relatorio";
  if (!Number.isSafeInteger(sessao) || sessao < 1) return new Response("Inventário não encontrado.", { status: 404 });
  try {
    const r = await lerRelatorio(sessao);
    const t = tipo === "reposicionamentos" ? tabelaReposicionamentos(r.reposicionamentos) : tipo === "contagens" ? tabelaContagens(r.contagens) : tabelaProdutos(r.produtos);
    const csv = p.get("formato") === "csv", dia = new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
    const nome = `inventario-${sessao}-${tipo === "reposicionamentos" || tipo === "contagens" ? tipo : "relatorio"}-${dia}.${csv ? "csv" : "xlsx"}`;
    const corpo = csv ? gerarCsv(t) : new Uint8Array(gerarXlsx(t, "Inventário"));
    return new Response(corpo, { headers: { "Content-Type": csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("inventario exportar", e instanceof Error ? e.message : e);
    return new Response("Não consegui montar o relatório agora. Tente de novo.", { status: 503 });
  }
}
