import { ErroBling } from "@/lib/bling";
import { textoErro } from "@/lib/inventario";
import { ajustar, lerAjustes } from "@/lib/inventario-ajuste-servidor";
import { buscar, lancarFolha, leiturasFaltam, lerFolhas, lerNaHora, lerPessoas, lerSessoes, passoDaBase, quemConta, rpc, SemSql } from "@/lib/inventario-servidor";

// Inventário: leituras (GET) e gravações (POST). Rota, e não ação de tela, porque o Next faz as ações uma de cada
// vez e a contagem não pode esperar na fila. Só "ajustar", do gestor, escreve no Bling.
export const maxDuration = 120;

const responder = (x: unknown, status = 200) => Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
const inteiro = (x: unknown): number => { const n = Number(x); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
const uuid = (x: unknown): string | null => (typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x) ? x : null);
const NEGADO = () => responder({ erro: "Seu acesso ao inventário não está liberado. Fale com o gestor." }, 403);

function falha(e: unknown) {
  if (e instanceof SemSql) return responder({ erro: "Falta rodar o SQL do inventário no Supabase.", semSql: true }, 409);
  const t = e instanceof Error ? e.message : String(e);
  if (t.includes("INV_SEM_ACESSO")) return NEGADO();
  if (t.includes("INV_NAO_PREPARANDO")) return responder({ erro: "A base já foi fechada: a contagem está aberta ou encerrada." });
  if (t.includes("INV_PAPEL")) return responder({ erro: "Nada foi lançado: uma posição da folha tem peça devolvida que ainda falta contar na tela." });
  console.error("inventario", t);
  return responder({ erro: e instanceof ErroBling ? `${e.message} Nada foi perdido: toque de novo para continuar.` : "Não consegui falar com o banco agora." }, 503);
}

export async function GET(req: Request) {
  const eu = await quemConta();
  if (!eu) return NEGADO();
  const p = new URL(req.url).searchParams, sessao = inteiro(p.get("sessao")), pos = inteiro(p.get("pos"));
  try {
    switch (p.get("ver")) {
      case "painel": { const [p1, faltaLer, folhas] = await Promise.all([rpc<object>("painel", { p_sessao: sessao }), leiturasFaltam(sessao), lerFolhas(sessao)]); return responder(p1 && { ...p1, faltaLer, folhas }); }
      case "posicao": return responder(await rpc("posicao", { p_posicao: pos }));
      case "busca": return responder(await buscar(sessao, String(p.get("q") ?? "").slice(0, 80), pos));
      case "historico": return responder(await rpc("historico_ler", { p_sessao: sessao, p_posicao: pos || null, p_produto: inteiro(p.get("produto")) || null, p_antes: inteiro(p.get("antes")) || null }));
      case "ajustes-bling": return eu.perfil === "gestor" ? responder(await lerAjustes(sessao)) : NEGADO();
      case "ajustes": {
        if (eu.perfil !== "gestor") return NEGADO();
        const [validar, pessoas, sessoes] = await Promise.all([sessao ? rpc("validar", { p_sessao: sessao }) : null, lerPessoas(), lerSessoes()]);
        return responder({ validar, pessoas, sessoes });
      }
    }
    return responder({ erro: "Pedido desconhecido." }, 400);
  } catch (e) { return falha(e); }
}

export async function POST(req: Request) {
  // Só a nossa tela grava: pedido vindo de outro site é recusado.
  const origem = req.headers.get("origin"), aqui = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origem || origem.replace(/^https?:\/\//, "") !== aqui) return responder({ erro: "Origem não permitida." }, 403);
  const eu = await quemConta();
  if (!eu) return NEGADO();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const op = uuid(b.op), sessao = inteiro(b.sessao), pos = inteiro(b.pos), produto = inteiro(b.produto), u = eu.id;
  const qtd = typeof b.qtd === "number" && Number.isFinite(b.qtd) ? b.qtd : null;
  const gravar = async (f: string, x: Record<string, unknown>) => {
    const r = await rpc<Record<string, unknown> & { erro?: string }>(f, { p_usuario: u, ...x });
    return responder(r.erro ? { ...r, codigo: r.erro, erro: textoErro(r as Parameters<typeof textoErro>[0]) } : r);
  };
  const invalido = () => responder({ erro: "Confira os dados e tente de novo." }, 400);
  try {
    if (["contar", "concluir", "reabrir", "devolver", "posicao"].includes(String(b.acao)) && !op) return invalido();
    switch (b.acao) {
      case "contar": return b.qtd !== null && qtd === null ? invalido() : await gravar("contar", { p_operacao: op, p_posicao: pos, p_produto: produto, p_quantidade: qtd, p_versao: Number(b.versao) || 0 });
      case "concluir": return await gravar("concluir", { p_operacao: op, p_posicao: pos });
      case "reabrir": return await gravar("reabrir", { p_operacao: op, p_posicao: pos });
      case "devolver": return await gravar("reposicionar", { p_operacao: op, p_produto: produto, p_origem: pos, p_destino: inteiro(b.destino), p_quantidade: qtd, p_contada: b.contada === true, p_motivo: String(b.motivo ?? "") });
      case "posicao": return await gravar("posicao_criar", { p_operacao: op, p_sessao: sessao, p_grupo: String(b.grupo ?? "OUTRAS"), p_localizacao: String(b.localizacao ?? "").slice(0, 60) });
    }
    if (b.acao === "leitura") return responder(await lerNaHora(u, sessao));
    if (eu.perfil !== "gestor") return NEGADO();
    if (b.acao === "status" && b.status === "concluida") {
      const n = await leiturasFaltam(sessao);
      if (n) return responder({ codigo: "FALTA_LER", erro: `Ainda falta ler no Bling o saldo de ${n} contagens. Deixe a tela aberta e tente de novo em instantes.` });
    }
    if (b.acao === "folha") {
      const dia = String(b.dia ?? ""), itens = Array.isArray(b.itens) ? (b.itens as Record<string, unknown>[]) : [], concluir = Array.isArray(b.concluir) ? b.concluir.map(inteiro) : [];
      const certos = itens.map((x) => ({ n: inteiro(x?.n), pos: inteiro(x?.pos), codigo: String(x?.codigo ?? "").slice(0, 80), qtd: Number(x?.qtd) }));
      if (!op || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(dia)) || certos.length > 3000 || certos.some((x) => !x.pos || !Number.isFinite(x.qtd)) || concluir.some((x) => !x)) return invalido();
      const r = await lancarFolha(u, sessao, op, dia, certos, concluir, b.gravar === true);
      // A folha já valeu: se só o nome falhar, dá para escrever de novo na mesma tela.
      const contador = String(b.contador ?? "").trim();
      if (!r.erro && b.gravar === true && contador) await rpc("folha_contador", { p_usuario: u, p_sessao: sessao, p_lote: op, p_nome: contador }).catch((e: unknown) => console.error("inventario contador", e instanceof Error ? e.message : e));
      return responder(r.erro ? { ...r, codigo: r.erro, erro: textoErro(r as Parameters<typeof textoErro>[0]) } : r);
    }
    switch (b.acao) {
      case "criar": return String(b.nome ?? "").trim() ? await gravar("criar", { p_nome: String(b.nome).slice(0, 80), p_ensaio: b.ensaio === true }) : invalido();
      case "base": return responder(await passoDaBase(u, sessao, inteiro(b.pagina) || null, b.antigos === true));
      case "recomecar": return await gravar("base_recomecar", { p_sessao: sessao });
      case "status": return await gravar("status", { p_sessao: sessao, p_status: String(b.status) });
      case "classificar": return await gravar("classificar", { p_produto: produto, p_inventariar: b.inventariar === true });
      case "sacolas": return op ? await gravar("sacolas_conferidas", { p_operacao: op, p_sessao: sessao, p_gravar: b.gravar === true }) : invalido();
      case "contador": return uuid(b.lote) ? await gravar("folha_contador", { p_sessao: sessao, p_lote: b.lote, p_nome: String(b.nome ?? "") }) : invalido();
      case "ajustar": {
        const dif = Number(b.dif);
        if (!sessao || !produto || !Number.isFinite(dif) || !dif) return invalido();
        const r = await ajustar(u, sessao, produto, dif, inteiro(b.desfaz) || null);
        return responder(r.erro ? { ...r, codigo: r.erro, erro: textoErro(r) } : r);
      }
      case "juntar": return await gravar("juntar", { p_sessao: sessao, p_de: pos, p_para: inteiro(b.destino) });
      case "acesso": return uuid(b.pessoa) ? await gravar("acesso", { p_pessoa: b.pessoa, p_liberar: b.liberar === true }) : invalido();
    }
    return invalido();
  } catch (e) { return falha(e); }
}
