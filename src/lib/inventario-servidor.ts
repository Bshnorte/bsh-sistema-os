import "server-only";
import { cache } from "react";
import { blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { locaisPorId } from "@/lib/cotacao-servidor";
import { classificar, montarPosicoes, separadas, type ConferenciaFolha, type DaFolha, type FolhaLancada, type PecaDeSacola, type Relatorio } from "@/lib/inventario";
import { normalizar, chaveCodigo } from "@/lib/makita";
import { carregarReservas } from "@/lib/reservas-servidor";
import { usuarioAtual, type UsuarioAtual } from "@/lib/usuario";

// Inventário físico. O Bling é SÓ LIDO (blingGet); as tabelas do BSHFlow também. Tudo o que se grava fica nas
// tabelas inventario_, sempre pelas funções do banco, que conferem de novo quem é a pessoa.

/** O SQL 20270104010000 ainda não foi rodado. */
export class SemSql extends Error {}
const checar = (e: { code?: string; message: string } | null) => {
  if (!e) return;
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "")) throw new SemSql(e.message);
  throw new Error(e.message);
};

export async function rpc<T>(funcao: string, p: Record<string, unknown>): Promise<T> {
  const { data, error } = await clienteAdmin().rpc(`inventario_${funcao}`, p);
  checar(error);
  return data as T;
}

/** Gestor sempre; as outras pessoas, só as liberadas uma a uma. Falhou a leitura = não abre. */
export const podeInventario = cache(async (u: UsuarioAtual): Promise<boolean> => {
  if (u.perfil === "gestor") return true;
  return rpc<boolean>("pode", { p_usuario: u.id }).then((x) => x === true).catch(() => false);
});

/** Para as rotas: a pessoa, ou null se não pode. */
export async function quemConta(): Promise<UsuarioAtual | null> {
  const u = await usuarioAtual();
  return (await podeInventario(u)) ? u : null;
}

export type Sessao = { id: number; nome: string; ensaio: boolean; status: string; criado_em: string };
export async function lerSessoes(): Promise<Sessao[]> {
  const { data, error } = await clienteAdmin().from("inventario_sessoes").select("id, nome, ensaio, status, criado_em").order("id", { ascending: false }).limit(50);
  checar(error);
  return (data ?? []) as Sessao[];
}

export async function lerPessoas(): Promise<{ id: string; nome: string; perfil: string; pode: boolean }[]> {
  const admin = clienteAdmin();
  const [u, a] = await Promise.all([admin.from("usuarios").select("id, nome, perfil").eq("ativo", true).order("nome"), admin.from("inventario_acessos").select("usuario_id")]);
  checar(u.error ?? a.error);
  const liberados = new Set((a.data ?? []).map((x) => x.usuario_id));
  return (u.data ?? []).map((x) => ({ id: x.id, nome: x.nome, perfil: x.perfil, pode: x.perfil === "gestor" || liberados.has(x.id) }));
}

export const buscar = (sessao: number, texto: string, posicao: number) => {
  const palavras = normalizar(texto).split(" ").filter(Boolean).slice(0, 8);
  return palavras.length ? rpc("buscar", { p_sessao: sessao, p_chave: chaveCodigo(texto), p_palavras: palavras, p_posicao: posicao }) : Promise.resolve([]);
};

// ───────────── leitura da base, em passos curtos ─────────────

type Produto = { id: number; codigo?: string; nome?: string; tipo?: string; formato?: string; estoque?: { saldoVirtualTotal?: number } };
type Estado = { produtos: number; semSaldo: number; proximosSaldos: number[]; semLocal: number; proximosLocais: number[]; antigos: number; proximosAntigos: number[]; localMaisAntigo: string | null; enderecos: string[] };
export type Passo = { erro?: string; fim?: true; pagina?: number | null; texto: string };
const PAGINAS_POR_PASSO = 5, POR_PEDIDO = 50, FOLGA_MS = 700;

async function lerProdutos(eu: string, sessao: number, pagina: number): Promise<Passo> {
  let p = pagina, fim = false;
  const itens: Record<string, unknown>[] = [];
  for (; p < pagina + PAGINAS_POR_PASSO && !fim; p++) {
    const l = (await blingGet<{ data?: Produto[] }>("/produtos", { criterio: 2, pagina: p, limite: 100 })).data ?? [];
    fim = !l.length;
    itens.push(...l.map((x) => ({ id: x.id, codigo: x.codigo ?? "", nome: x.nome ?? "", classificacao: classificar(x) })));
  }
  if (itens.length) await rpc("base_produtos", { p_usuario: eu, p_sessao: sessao, p_itens: itens });
  const { produtos } = await rpc<Estado>("base_estado", { p_sessao: sessao });
  if (fim) {
    // Uma página vazia no meio cortaria a base: compara com o que o BSHFlow já conhece.
    const { count } = await clienteAdmin().from("estoque_pecas").select("produto_id", { count: "exact", head: true });
    if (!produtos || produtos < (count ?? 0) * 0.9) return { erro: `O Bling devolveu só ${produtos} produtos de cerca de ${count}. Comece a leitura de novo.`, texto: "" };
  }
  return { pagina: fim ? null : p, texto: `Produtos lidos: ${produtos}` };
}

async function saldosFisicos(ids: number[]): Promise<Map<number, number>> {
  const partes: number[][] = [];
  for (let i = 0; i < ids.length; i += POR_PEDIDO) partes.push(ids.slice(i, i + POR_PEDIDO));
  const saldo = new Map<number, number>();
  // Um pedido por vez, com folga: a loja está aberta e divide com a gente os 3 pedidos por segundo do Bling.
  for (const [i, l] of partes.entries()) {
    if (i) await new Promise((x) => setTimeout(x, FOLGA_MS));
    const r = await blingGet<{ data?: { produto?: { id: number }; saldoFisicoTotal?: number }[] }>("/estoques/saldos", { "idsProdutos[]": l.map(String) });
    // Só o físico. Se o Bling não mandar, fica "não informado": nunca zero, nunca o virtual.
    for (const x of r.data ?? []) if (x.produto && typeof x.saldoFisicoTotal === "number") saldo.set(Number(x.produto.id), x.saldoFisicoTotal);
  }
  return saldo;
}

async function lerSaldosDaBase(eu: string, sessao: number, ids: number[]) {
  const saldo = await saldosFisicos(ids);
  await rpc("base_saldos", { p_usuario: eu, p_sessao: sessao, p_itens: ids.map((id) => ({ id, saldo: saldo.get(id) ?? null })) });
}

async function relerLocais(eu: string, sessao: number, ids: number[]) {
  const achados: Record<number, string | null> = {};
  for (let i = 0; i < ids.length; i += 6) {
    const seis = ids.slice(i, i + 6);
    await locaisPorId(seis).then((r) => Object.assign(achados, r)).catch(async (e: unknown) => {
      if (!(e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO")) throw e;
      for (const id of seis) achados[id] = await locaisPorId([id]).then((r) => r[id]).catch((x: unknown) => { if (x instanceof ErroBling && x.codigo === "NAO_ENCONTRADO") return null; throw x; });
    });
  }
  await rpc("base_locais", { p_usuario: eu, p_sessao: sessao, p_itens: ids.map((id) => ({ id, local: achados[id] ?? null })) });
}

/** Sacolas de agora (todas, também as vazias) e peças já entregues na oficina que ainda estão no saldo do Bling. */
async function lerSacolas() {
  const { data, error } = await clienteAdmin().from("oficina_os").select("sacola, os_bling!inner(numero)").not("sacola", "is", null).limit(1000);
  checar(error);
  const lugares = new Map<string, { posicao: string; grupo: string; os: string }>();
  for (const x of data as unknown as { sacola: number; os_bling: { numero: string } }[]) lugares.set(`S${x.sacola}`, { posicao: `S${x.sacola}`, grupo: "SACOLAS", os: String(x.os_bling.numero) });
  const pecas: PecaDeSacola[] = [];
  for (const [chave, l] of Object.entries(await carregarReservas())) for (const r of l) {
    if (r.sacola == null && !r.conta) continue;
    const posicao = r.sacola == null ? `OFICINA OS ${r.n}` : `S${r.sacola}`;
    if (!lugares.has(posicao)) lugares.set(posicao, { posicao, grupo: r.sacola == null ? "OFICINA" : "SACOLAS", os: r.n });
    pecas.push({ posicao, os: r.n, chave, qtd: r.qtd, no_saldo: r.conta, origem: r.origem });
  }
  return { lugares: [...lugares.values()], pecas };
}

/** Um passo da leitura. A tela chama de novo até `fim`; se cair no meio, continua de onde parou. */
export async function passoDaBase(eu: string, sessao: number, pagina: number | null, antigos: boolean): Promise<Passo> {
  if (pagina) return lerProdutos(eu, sessao, pagina);
  const e = await rpc<Estado>("base_estado", { p_sessao: sessao });
  if (e.proximosSaldos.length) { await lerSaldosDaBase(eu, sessao, e.proximosSaldos); return { texto: `Saldos físicos: faltam ${Math.max(0, e.semSaldo - e.proximosSaldos.length)}` }; }
  if (e.proximosLocais.length) { await relerLocais(eu, sessao, e.proximosLocais); return { texto: `Localizações novas ou GAV: faltam ${Math.max(0, e.semLocal - e.proximosLocais.length)}` }; }
  if (antigos && e.proximosAntigos.length) { await relerLocais(eu, sessao, e.proximosAntigos); return { texto: `Relendo as localizações: faltam ${Math.max(0, e.antigos - e.proximosAntigos.length)}` }; }
  const s = await lerSacolas(), m = montarPosicoes(e.enderecos, s.lugares);
  const r = await rpc<{ erro?: string }>("base_montar", { p_usuario: eu, p_sessao: sessao, p_posicoes: m.posicoes, p_enderecos: m.enderecos, p_sacolas: s.pecas });
  return r.erro ? { erro: "A leitura do Bling ainda não terminou.", texto: "" } : { fim: true, texto: "Base pronta" };
}

type Falta = { pos: number; produto: number; versao: number; id: number | null; chave: string; lugar: string; tipo: string };
const LEITURAS_POR_VEZ = 100;
export const leiturasFaltam = (sessao: number) => rpc<{ faltam: number }>("leituras_faltam", { p_sessao: sessao, p_limite: 0 }).then((r) => r.faltam);

/**
 * A loja não para (gestor, 29/12/2026): guarda o saldo do Bling e as sacolas da hora de cada contagem. A tela chama
 * enquanto faltar; são no máximo dois pedidos ao Bling por vez, só leitura.
 */
export async function lerNaHora(eu: string, sessao: number): Promise<{ ok: true; faltam: number }> {
  const { faltam, itens } = await rpc<{ faltam: number; itens: Falta[] }>("leituras_faltam", { p_sessao: sessao, p_limite: LEITURAS_POR_VEZ });
  if (!itens.length) return { ok: true, faltam: 0 };
  const ids = [...new Set(itens.filter((x) => x.tipo !== "sacola" && x.id).map((x) => x.id!))];
  const [saldos, reservas] = await Promise.all([saldosFisicos(ids), carregarReservas()]);
  const r = await rpc<{ lidos: number }>("leituras_gravar", { p_usuario: eu, p_sessao: sessao, p_itens: itens.map((x) => ({ pos: x.pos, produto: x.produto, versao: x.versao, saldo: (x.id && saldos.get(x.id)) ?? null, ...separadas(reservas[x.chave], x.tipo === "sacola" ? x.lugar : null) })) });
  return { ok: true, faltam: Math.max(0, faltam - r.lidos) };
}

export const daFolha = (sessao: number) => rpc<DaFolha[]>("papel_lista", { p_sessao: sessao, p_recontar: false });
/** Sem o SQL 20270108010000 a tela segue como antes, só sem o nome de quem contou no papel. */
export const lerFolhas = (sessao: number) => rpc<FolhaLancada[]>("folhas_ler", { p_sessao: sessao }).catch((e: unknown) => { if (e instanceof SemSql) return []; throw e; });

/** Confere a folha contra o cadastro; com `gravar`, lança tudo de uma vez ou nada. */
export const lancarFolha = (eu: string, sessao: number, op: string, dia: string, itens: { n: number; pos: number; codigo: string; qtd: number }[], concluir: number[], gravar: boolean) =>
  rpc<ConferenciaFolha>("papel_lancar", { p_operacao: op, p_usuario: eu, p_sessao: sessao, p_dia: dia, p_concluir: concluir, p_gravar: gravar,
    p_itens: itens.map((x) => ({ n: x.n, pos: x.pos, sku: x.codigo.trim(), chave: chaveCodigo(x.codigo), qtd: x.qtd })) });

export async function lerRelatorio(sessao: number): Promise<Relatorio> {
  const [r, folha] = await Promise.all([rpc<Relatorio>("relatorio", { p_sessao: sessao }), daFolha(sessao)]);
  const dias = new Map(folha.map((x) => [`${x.l}|${x.sku}`, x.dia]));
  return { ...r, contagens: r.contagens.map((x) => ({ ...x, papel: dias.get(`${x.pos}|${x.sku}`) })) };
}
