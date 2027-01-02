import { podeClicar, proximaTarefa, resultadoDoRobo, roboValido, sinalDoRobo, zelarBaixas } from "@/lib/baixa-nativa-servidor";
import { ritmo } from "@/lib/baixa-nativa";

// O robô do estoque (pasta robo-estoque) pergunta aqui o que fazer e conta o que viu. Ele nunca recebe chave do
// banco nem do Bling, e só existem três tarefas: lançar, estornar e olhar. A chave dele é conferida pelo resumo.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ESTADOS = ["pronto", "sem_login", "erro"] as const;
export async function POST(req: Request) {
  if (!(await roboValido((req.headers.get("authorization") ?? "").replace(/^Bearer /, "")))) return Response.json({ erro: "negado" }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null, id = Number(b?.id), texto = (v: unknown) => (typeof v === "string" ? v : "");
  if (!b) return Response.json({ erro: "pedido inválido" }, { status: 400 });
  try {
    if (b.acao === "pegar") {
      const estado = ESTADOS.find((e) => e === b.estado) ?? "erro", m = new Date(Date.now() - 4 * 3600_000);
      await sinalDoRobo(estado, texto(b.detalhe), texto(b.versao));
      await zelarBaixas();
      return Response.json({ tarefa: estado === "pronto" ? await proximaTarefa() : null, ritmo: ritmo(m.getUTCDay(), m.getUTCHours() * 60 + m.getUTCMinutes()) });
    }
    if (!Number.isSafeInteger(id)) return Response.json({ erro: "pedido inválido" }, { status: 400 });
    if (b.acao === "clicar") return Response.json(await podeClicar(id));
    if (b.acao === "resultado") return Response.json({ estado: await resultadoDoRobo(id, { clicou: b.clicou === true, marcador: typeof b.marcador === "boolean" ? b.marcador : null, recado: texto(b.recado) }) });
    return Response.json({ erro: "pedido inválido" }, { status: 400 });
  } catch (e) {
    console.error("robo estoque", e instanceof Error ? e.message : e);
    return Response.json({ erro: "erro" }, { status: 500 });
  }
}
