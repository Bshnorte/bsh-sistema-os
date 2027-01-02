import "server-only";
import { acharVersoes, chaveModelo, lerApelidos, lerDiagramaBosch, marcaDoSiteBosch, ORIGEM_BOSCH, tensaoDaBosch, tensaoNoTexto, type VersaoResumo } from "@/lib/biblioteca";
import { gravarVersaoLida } from "@/lib/biblioteca-gravar";
import { versoesAtivas } from "@/lib/biblioteca-servidor";
import { chaveCodigo } from "@/lib/makita";
import { clienteAdmin } from "@/lib/supabase/admin";

// Vista explodida certa para cada máquina (gestor, 01/01/2027): o técnico confere, corrige, e a próxima máquina igual
// já abre na vista certa. O histórico nunca é alterado. A biblioteca oficial da Bosch é consultada pelo número técnico.

export type SituacaoVista = "correta" | "incompativel" | "indisponivel";
export type VistaDaOs = { id: string; nome: string; codigo: string; etiqueta: string | null; conferida: { situacao: SituacaoVista; por: string; em: string } | null };
export type MaquinaDaOs = { modelo: string; tensao: string; codigo: string; marca: string; maquinaId: string | null };
type Conferida = { bling_id: number; versao_id: string | null; situacao: SituacaoVista; autor: string; em: string };

export const chaveDaMaquina = (m: Pick<MaquinaDaOs, "modelo" | "tensao">) => `${chaveModelo(m.modelo) || m.modelo.trim().toUpperCase()}|${tensaoDaBosch(m.tensao) || tensaoNoTexto(m.modelo) || ""}`.slice(0, 200);
export const nomeDaVista = (v: Pick<VersaoResumo, "modelo" | "tensao">) => `${v.modelo} ${v.tensao ?? ""}`.trim();
const daVersao = (v: VersaoResumo, conferida: VistaDaOs["conferida"] = null): VistaDaOs => ({ id: v.id, nome: nomeDaVista(v), codigo: v.codigo_formatado || v.codigo_produto, etiqueta: v.etiqueta ?? null, conferida });

/** As vistas desta OS, a melhor primeiro. O que foi dado como incompatível sai da lista. */
export async function vistasDaOs(id: number, m: MaquinaDaOs): Promise<{ vistas: VistaDaOs[]; certeza: boolean; /** O técnico já disse que não há vista. */ indisponivel: boolean }> {
  const admin = clienteAdmin(), chave = chaveDaMaquina(m), COLUNAS = "bling_id, versao_id, situacao, autor, em";
  const [versoes, daOs, doModelo] = await Promise.all([
    versoesAtivas(admin),
    admin.from("vistas_conferidas").select(COLUNAS).eq("bling_id", id).order("em", { ascending: false }).limit(50),
    admin.from("vistas_conferidas").select(COLUNAS).eq("maquina_chave", chave).order("em", { ascending: false }).limit(200),
  ]);
  // Sem o SQL desta entrega, tudo segue como era: só a busca pelo modelo.
  const minhas = (daOs.data ?? []) as Conferida[], iguais = (doModelo.data ?? []) as Conferida[], ultima = new Map<string, Conferida>();
  for (const c of [...minhas, ...iguais]) if (c.versao_id && !ultima.has(c.versao_id)) ultima.set(c.versao_id, c);
  const a = acharVersoes(versoes, m), ruim = (v: VersaoResumo) => ultima.get(v.id)?.situacao === "incompativel";
  const corretas = [...ultima.values()].filter((c) => c.situacao === "correta").flatMap((c) => { const v = versoes.find((x) => x.id === c.versao_id); return v ? [daVersao(v, { situacao: "correta", por: c.autor, em: c.em })] : []; });
  const resto = (a.certas.length ? a.certas : a.parecidas).filter((v) => !ruim(v) && !corretas.some((c) => c.id === v.id)).map((v) => daVersao(v));
  // Com a plaqueta informada, o número técnico vale mais do que a conferência de outra máquina.
  const dono = a.porCodigo ? a.certas[0]?.id : minhas.find((c) => c.situacao === "correta")?.versao_id, vistas = [...corretas, ...resto].sort((x, y) => Number(y.id === dono) - Number(x.id === dono));
  return { vistas, certeza: corretas.length > 0 || a.certas.length > 0, indisponivel: minhas[0]?.situacao === "indisponivel" };
}

/** Guarda a conferência e, na correta, liga a máquina à versão certa. */
export async function conferirVista(id: number, m: MaquinaDaOs, versaoId: string | null, situacao: SituacaoVista, anteriorId: string | null, quem: { id: string; nome: string }): Promise<"ok" | "sql"> {
  const admin = clienteAdmin(), v = versaoId ? (await admin.from("biblioteca_versoes").select("id, modelo, tensao, codigo_produto").eq("id", versaoId).maybeSingle()).data : null;
  if (versaoId && !v) throw new Error("vista não encontrada");
  const { error } = await admin.from("vistas_conferidas").insert({ bling_id: id, maquina_chave: chaveDaMaquina(m), codigo_maquina: m.codigo || (situacao === "correta" ? v?.codigo_produto : null) || null, versao_id: versaoId, versao_nome: v ? nomeDaVista(v as VersaoResumo) : "", situacao, anterior_id: anteriorId !== versaoId ? anteriorId : null, autor: quem.nome, usuario_id: quem.id });
  if (error) { if (["PGRST205", "42P01"].includes(error.code)) return "sql"; throw new Error(error.message); }
  if (m.maquinaId && situacao === "correta") await admin.from("maquinas").update({ biblioteca_versao_id: versaoId, ...(m.codigo ? {} : { codigo_produto: v!.codigo_produto }), atualizado_por: quem.id }).eq("id", m.maquinaId);
  if (m.maquinaId && situacao === "incompativel") await admin.from("maquinas").update({ biblioteca_versao_id: null, atualizado_por: quem.id }).eq("id", m.maquinaId).eq("biblioteca_versao_id", versaoId!);
  return "ok";
}

/** Procura na nossa biblioteca, pelo número técnico ou pelo modelo. */
export async function procurarVistas(texto: string): Promise<VistaDaOs[]> {
  const chave = chaveCodigo(texto);
  if (chave.length < 3) return [];
  return (await versoesAtivas(clienteAdmin())).filter((v) => v.codigo_produto.startsWith(chave) || chaveCodigo(v.modelo).includes(chave) || v.apelidos.some((a) => chaveCodigo(a).includes(chave))).slice(0, 12).map((v) => daVersao(v));
}

// ───────────── biblioteca oficial da Bosch ─────────────

const API = `${ORIGEM_BOSCH}/br/pt/bosch-pt/spareparts/api`;
const ler = async (url: string): Promise<Response> => {
  const r = await fetch(url, { headers: { accept: "application/json, image/*" }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!r.ok) throw new Error(`Bosch ${r.status}`);
  return r;
};
export type NaBosch = { origemId: string; nome: string; codigo: string; tensao: string; pais: string };
export async function procurarNaBosch(texto: string): Promise<NaBosch[]> {
  // Número técnico: a Bosch procura pelo começo dele, sem espaços.
  const limpo = chaveCodigo(texto), q = /^[03]\d{3}[A-Z0-9]{4,8}$/.test(limpo) ? limpo.slice(0, 10) : texto.trim().slice(0, 40);
  const j = (await (await ler(`${API}/search/results?q=${encodeURIComponent(q)}`)).json()) as { data?: { products?: { id?: number; productNumber?: string; tradeName?: string; country?: { value?: string }; voltages?: { value?: string }[] }[] } };
  return (j.data?.products ?? []).filter((p) => p.id && p.productNumber).slice(0, 12).map((p) => ({ origemId: String(p.id), nome: String(p.tradeName ?? p.productNumber), codigo: String(p.productNumber), tensao: p.voltages?.map((v) => v.value).join(", ") ?? "", pais: String(p.country?.value ?? "") }));
}

const TETO = 10 * 1024 * 1024;
/** Traz a vista do site oficial para a nossa biblioteca: desenhos e lista. Devolve a versão gravada. */
export async function trazerDaBosch(origemId: string, usuarioId: string): Promise<{ versaoId: string; texto: string }> {
  if (!/^\d{1,9}$/.test(origemId)) throw new Error("versão inválida");
  const url = `${API}/product/explosionDiagram/${origemId}`, dados = ((await (await ler(url)).json()) as { data?: unknown }).data, v = lerDiagramaBosch(dados), fd = new FormData();
  for (const p of v.paginas) {
    const r = await ler(p.imagemUrl), b = Buffer.from(await r.arrayBuffer());
    if (b.length > TETO || !/^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))) throw new Error("desenho em formato diferente do esperado");
    fd.set(`imagem_${p.pagina}`, new Blob([new Uint8Array(b)], { type: "image/gif" }));
    fd.set(`largura_${p.pagina}`, String(b.readUInt16LE(6))); fd.set(`altura_${p.pagina}`, String(b.readUInt16LE(8)));
  }
  const { data: ja } = await clienteAdmin().from("biblioteca_versoes").select("apelidos").eq("codigo_produto", v.codigo).maybeSingle();
  const r = await gravarVersaoLida(marcaDoSiteBosch(url), v, url, (ja?.apelidos as string[] | undefined) ?? lerApelidos("", v.modelo), fd, usuarioId);
  if (r.erro || !r.versaoId) throw new Error(r.erro ?? "não gravou");
  return { versaoId: r.versaoId, texto: `${v.modelo} ${v.tensao}`.trim() };
}
