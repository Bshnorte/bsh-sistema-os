import { exigirOficina } from "@/lib/usuario";
import { fotografarEstoque, lerGiro, manaus, SemSql } from "@/lib/otimizacao-estoque-servidor";

export const maxDuration = 300;
const semCache = { headers: { "Cache-Control": "no-store" } };

/** Peças com localização e saídas por mês, do nosso banco. */
export async function GET() {
  await exigirOficina();
  try {
    return Response.json({ giro: await lerGiro(), hoje: manaus().dia }, semCache);
  } catch (e) {
    if (e instanceof SemSql) return Response.json({ semSql: true }, semCache);
    console.error("otimizacao dados", e instanceof Error ? e.message : e);
    return Response.json({ erro: "Não consegui ler agora." }, { status: 503 });
  }
}

/** Leitura do saldo agora, sem esperar a noite (gestor). Só lê o Bling. */
export async function POST() {
  const eu = await exigirOficina();
  if (eu.perfil !== "gestor") return Response.json({ erro: "Só o gestor faz esta leitura." }, { status: 403 });
  try {
    const r = await fotografarEstoque();
    return Response.json({ ok: r === "ja" ? "O saldo de hoje já foi lido." : "Saldo lido. As localizações entram aos poucos ou pelo relatório." });
  } catch (e) {
    if (e instanceof SemSql) return Response.json({ erro: "Falta rodar o SQL desta tela no Supabase." }, { status: 409 });
    console.error("otimizacao foto", e instanceof Error ? e.message : e);
    return Response.json({ erro: "Não consegui ler o Bling agora. Nada foi mudado." }, { status: 503 });
  }
}
