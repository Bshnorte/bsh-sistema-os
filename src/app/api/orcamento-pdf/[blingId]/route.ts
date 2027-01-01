import { exigirComercial } from "@/lib/usuario";
import { gerarPdfOrcamento, nomeDoArquivo } from "@/lib/orcamento";
import { LOJA_PADRAO, lerDadosOrcamento, logoDaLoja } from "@/lib/orcamento-servidor";
import { travaDoEnvio } from "@/lib/autorizacao-orcamento";
import { mensagemErroBling } from "@/lib/bling-leitura";

// PDF do orçamento de UMA OS, lido do Bling na hora. Só para quem está logado.
// ?baixar=1 → arquivo para baixar; sem ele → abre na tela (prévia/impressão).
export async function GET(req: Request, ctx: { params: Promise<{ blingId: string }> }) {
  await exigirComercial();
  const { blingId } = await ctx.params;
  const id = Number(blingId);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("OS inválida.", { status: 400 });
  try {
    const trava = await travaDoEnvio(id);
    if (trava) return new Response(`O orçamento ainda não pode sair. ${trava}`, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const dados = await lerDadosOrcamento(id);
    const pdf = await gerarPdfOrcamento(dados, LOJA_PADRAO, await logoDaLoja());
    const baixar = new URL(req.url).searchParams.get("baixar") === "1";
    const nome = nomeDoArquivo(dados.numero, dados.remessa);
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename="${nome}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return new Response(`Não consegui montar o PDF: ${mensagemErroBling(e)}`, { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
