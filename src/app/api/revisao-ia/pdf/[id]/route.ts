import { usuarioAtual } from "@/lib/usuario";
import { baixarPdf, revisaoCompleta } from "@/lib/revisao-ia-servidor";

// PDF de uma revisão da IA (mostra custo e margem): só gestor e vendedor logados.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await usuarioAtual();
  if (u.perfil === "pcp") return new Response("Sem acesso.", { status: 403 });
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Revisão inválida.", { status: 400 });
  const rev = await revisaoCompleta(id);
  if (!rev?.pdf_caminho) return new Response("PDF não encontrado.", { status: 404 });
  const pdf = await baixarPdf(rev.pdf_caminho);
  if (!pdf) return new Response("PDF não encontrado.", { status: 404 });
  const nome = `Revisao_IA_OS_${String(rev.numero ?? rev.bling_id).replace(/\D/g, "")}_v${rev.versao}.pdf`;
  const baixar = new URL(req.url).searchParams.get("baixar") === "1";
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename="${nome}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
