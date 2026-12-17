"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { exigirGestor, usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import {
  ORIGEM_BOSCH,
  acharVersoes,
  assinaturaLista,
  compararListas,
  lerApelidos,
  lerDiagramaBosch,
  tensaoNoTexto,
  chaveModelo,
  contarModelosBosch,
  type VersaoLida,
  type VersaoResumo,
} from "@/lib/biblioteca";
import { ORIGEM_MAKITA, contarModelosMakita, lerColetaMakita } from "@/lib/biblioteca-makita";
import { versoesAtivas } from "@/lib/biblioteca-servidor";
import { ErroBling, blingConfigurado } from "@/lib/bling";
import { saldosBling, type SaldoBling } from "@/lib/makita-bling";
import { chaveCodigo } from "@/lib/makita";
import { precoDaPeca, type PrecoPeca } from "@/lib/preco-pecas";
import { consultarDePara } from "@/lib/de-para-servidor";
import { NOME_FONTE } from "@/lib/de-para";

const BUCKET = "biblioteca-tecnica";
const TIPOS_IMAGEM: Record<string, string> = { "image/gif": "gif", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export type ResultadoGravacao = { ok?: string; erro?: string };

/**
 * Grava (ou atualiza) UMA versão vinda do site da Bosch. Só gestor.
 * FormData: "dados" = JSON cru da vista explodida (campo data), "origem_url",
 * "apelidos" (texto), e por página: "imagem_<n>" (arquivo), "largura_<n>", "altura_<n>".
 * O desenho vai para o armazenamento privado com caminho novo a cada coleta
 * (o anterior fica guardado); a lista de peças e os preços de referência são trocados.
 */
export async function gravarVersaoBosch(fd: FormData): Promise<ResultadoGravacao> {
  const eu = await exigirGestor();
  let versao;
  try {
    versao = lerDiagramaBosch(JSON.parse(String(fd.get("dados") ?? "")));
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Dados da Bosch ilegíveis." };
  }
  const origemUrl = String(fd.get("origem_url") ?? "");
  if (origemUrl && !origemUrl.startsWith(`${ORIGEM_BOSCH}/`)) return { erro: "Origem fora do site da Bosch." };
  const apelidos = lerApelidos(String(fd.get("apelidos") ?? ""), versao.modelo);
  return gravarVersaoLida("Bosch", versao, origemUrl, apelidos, fd, eu.id);
}

/**
 * Grava UMA versão (127V, 220V ou única) de um modelo vindo do site da Makita. Só gestor.
 * FormData: "dados" = coleta do modelo (scripts/coletor-makita.js), "codigo" = qual
 * versão gravar (ex.: HR2470127V), "apelidos" e os desenhos como na Bosch.
 * O mesmo desenho do modelo é guardado em cada versão.
 */
export async function gravarVersaoMakita(fd: FormData): Promise<ResultadoGravacao> {
  const eu = await exigirGestor();
  let versao;
  try {
    const todas = lerColetaMakita(JSON.parse(String(fd.get("dados") ?? "")));
    versao = todas.find((v) => v.codigo === String(fd.get("codigo") ?? ""));
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Dados da Makita ilegíveis." };
  }
  if (!versao) return { erro: "Versão não encontrada nos dados da Makita." };
  const origemUrl = String(fd.get("origem_url") ?? "");
  if (origemUrl && !origemUrl.startsWith(`${ORIGEM_MAKITA}/`)) return { erro: "Origem fora do site da Makita." };
  const apelidos = lerApelidos(String(fd.get("apelidos") ?? ""), versao.modelo);
  return gravarVersaoLida("Makita", versao, origemUrl, apelidos, fd, eu.id);
}

type DesenhoEnviado = { caminho: string; largura: number; altura: number; bytes: number; sha: string; tipo: string };

/**
 * Envia UM desenho antes de gravar a versão (para coletas com muitos desenhos,
 * como o MLT100, que juntas passam do limite de envio de ~4,5 MB). Só gestor.
 * FormData: "fabricante", "codigo" (da versão), "pagina", "imagem", "largura", "altura".
 * Devolve uma referência (texto) para mandar em "ref_<pagina>" no gravar.
 */
export async function enviarDesenhoBiblioteca(fd: FormData): Promise<{ ref?: string; erro?: string }> {
  await exigirGestor();
  const fabricante = String(fd.get("fabricante") ?? "");
  if (fabricante !== "Bosch" && fabricante !== "Makita") return { erro: "Fabricante inválido." };
  const codigo = String(fd.get("codigo") ?? "");
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(codigo)) return { erro: "Código da versão inválido." };
  const pagina = Number(fd.get("pagina"));
  if (!Number.isInteger(pagina) || pagina < 1 || pagina > 50) return { erro: "Página inválida." };
  const arq = fd.get("imagem");
  if (!(arq instanceof Blob) || arq.size === 0) return { erro: "Faltou o desenho." };
  const ext = TIPOS_IMAGEM[arq.type];
  if (!ext) return { erro: `Formato não aceito (${arq.type || "sem tipo"}).` };
  if (arq.size > 10 * 1024 * 1024) return { erro: "Desenho grande demais." };
  const largura = Math.round(Number(fd.get("largura")));
  const altura = Math.round(Number(fd.get("altura")));
  if (!(largura > 0 && largura <= 20000 && altura > 0 && altura <= 20000)) return { erro: "Tamanho do desenho não veio." };
  const corpo = Buffer.from(await arq.arrayBuffer());
  const carimbo = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const caminho = `${fabricante.toLowerCase()}/${codigo}/${carimbo}-p${pagina}-${createHash("sha256").update(corpo).digest("hex").slice(0, 8)}.${ext}`;
  const { error } = await clienteAdmin().storage.from(BUCKET).upload(caminho, corpo, { contentType: arq.type, upsert: false });
  if (error) return { erro: `Não foi possível guardar o desenho: ${error.message}` };
  const enviado: DesenhoEnviado = { caminho, largura, altura, bytes: corpo.length, sha: createHash("sha256").update(corpo).digest("hex"), tipo: arq.type };
  return { ref: JSON.stringify(enviado) };
}

/** Confere que a referência aponta para um desenho que existe na pasta desta versão. */
async function conferirDesenhoEnviado(pasta: string, codigo: string, ref: string): Promise<DesenhoEnviado | { erro: string }> {
  let d: DesenhoEnviado;
  try {
    d = JSON.parse(ref);
  } catch {
    return { erro: "referência ilegível." };
  }
  const prefixo = `${pasta}/${codigo}/`;
  if (typeof d.caminho !== "string" || !d.caminho.startsWith(prefixo) || d.caminho.includes("..") || d.caminho.slice(prefixo.length).includes("/")) {
    return { erro: "referência fora da pasta da versão." };
  }
  const nome = d.caminho.slice(prefixo.length);
  const { data, error } = await clienteAdmin().storage.from(BUCKET).list(prefixo.slice(0, -1), { search: nome });
  const achado = data?.find((f) => f.name === nome);
  if (error || !achado) return { erro: "o desenho enviado não foi encontrado." };
  const bytes = Number((achado.metadata as { size?: number } | null)?.size ?? d.bytes);
  if (!(d.largura > 0 && d.altura > 0)) return { erro: "tamanho do desenho não veio." };
  return { caminho: d.caminho, largura: Math.round(d.largura), altura: Math.round(d.altura), bytes, sha: String(d.sha ?? ""), tipo: String(d.tipo ?? "") };
}

export type ModeloFrequente = { modelo: string; total: number; v127: number; v220: number; naBiblioteca: string[] };

/**
 * Modelos Makita que mais aparecem nas OS (histórico do Bling no sistema), para
 * escolher o que copiar do site. Só leitura; só gestor.
 */
export async function modelosMakitaFrequentes(): Promise<{ modelos?: ModeloFrequente[]; totalOs?: number; erro?: string }> {
  await exigirGestor();
  const admin = clienteAdmin();
  const textos: (string | null)[] = [];
  for (let de = 0; de < 100000; de += 1000) {
    const { data, error } = await admin.from("os_bling").select("equipamento").ilike("equipamento", "%makita%").order("bling_id").range(de, de + 999);
    if (error) return { erro: `Não consegui ler as OS: ${error.message}` };
    textos.push(...(data ?? []).map((d) => d.equipamento as string | null));
    if (!data || data.length < 1000) break;
  }
  const { data: versoes } = await admin.from("biblioteca_versoes").select("modelo, tensao").eq("fabricante", "Makita").eq("ativa", true);
  const tem = new Map<string, string[]>();
  for (const v of versoes ?? []) tem.set(v.modelo as string, [...(tem.get(v.modelo as string) ?? []), (v.tensao as string) || "única"]);
  const modelos = contarModelosMakita(textos, tensaoNoTexto).slice(0, 200).map((m) => ({ ...m, naBiblioteca: tem.get(m.modelo) ?? [] }));
  return { modelos, totalOs: textos.length };
}

/**
 * Modelos Bosch que mais aparecem nas OS (histórico do Bling no sistema), para
 * escolher o que copiar do site. Só leitura; só gestor. Lê o equipamento de
 * todas as OS (o texto nem sempre diz "Bosch") e reconhece os modelos G… da Bosch.
 */
export async function modelosBoschFrequentes(): Promise<{ modelos?: ModeloFrequente[]; totalOs?: number; erro?: string }> {
  await exigirGestor();
  const admin = clienteAdmin();
  const textos: (string | null)[] = [];
  for (let de = 0; de < 200000; de += 1000) {
    const { data, error } = await admin.from("os_bling").select("equipamento").order("bling_id").range(de, de + 999);
    if (error) return { erro: `Não consegui ler as OS: ${error.message}` };
    textos.push(...(data ?? []).map((d) => d.equipamento as string | null));
    if (!data || data.length < 1000) break;
  }
  const { data: versoes } = await admin.from("biblioteca_versoes").select("modelo, tensao, apelidos").eq("fabricante", "Bosch").eq("ativa", true);
  const tem = new Map<string, Set<string>>();
  for (const v of versoes ?? []) {
    const chaves = [chaveModelo(v.modelo as string), ...((v.apelidos as string[] | null) ?? []).map((a) => chaveModelo(a))];
    for (const c of chaves) {
      if (!c) continue;
      const s = tem.get(c) ?? new Set<string>();
      s.add((v.tensao as string) || "única");
      tem.set(c, s);
    }
  }
  const contados = contarModelosBosch(textos);
  const modelos = contados.slice(0, 200).map((m) => ({ ...m, naBiblioteca: [...(tem.get(chaveModelo(m.modelo)) ?? [])] }));
  return { modelos, totalOs: contados.reduce((n, m) => n + m.total, 0) };
}

async function gravarVersaoLida(
  fabricante: "Bosch" | "Makita",
  versao: VersaoLida,
  origemUrl: string,
  apelidos: string[],
  fd: FormData,
  usuarioId: string,
): Promise<ResultadoGravacao> {
  const pasta = fabricante.toLowerCase();

  // Confere e prepara os desenhos antes de gravar qualquer coisa.
  const agora = new Date();
  const carimbo = agora.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const imagens: { pagina: number; caminho: string; origem: string; largura: number; altura: number; bytes: number; sha: string; corpo: Buffer; tipo: string }[] = [];
  const jaEnviadas: typeof imagens = [];
  for (const p of versao.paginas) {
    // Desenho já enviado antes, em separado (coletas grandes passam do limite de envio).
    const ref = fd.get(`ref_${p.pagina}`);
    if (typeof ref === "string" && ref) {
      const r = await conferirDesenhoEnviado(pasta, versao.codigo, ref);
      if ("erro" in r) return { erro: `Desenho da página ${p.pagina}: ${r.erro}` };
      jaEnviadas.push({ ...r, pagina: p.pagina, origem: p.imagemUrl, corpo: Buffer.alloc(0) });
      continue;
    }
    const arq = fd.get(`imagem_${p.pagina}`);
    if (!(arq instanceof Blob) || arq.size === 0) return { erro: `Faltou o desenho da página ${p.pagina} (${versao.codigoFormatado}).` };
    const ext = TIPOS_IMAGEM[arq.type];
    if (!ext) return { erro: `Desenho da página ${p.pagina} em formato não aceito (${arq.type || "sem tipo"}).` };
    if (arq.size > 10 * 1024 * 1024) return { erro: `Desenho da página ${p.pagina} grande demais.` };
    const largura = Number(fd.get(`largura_${p.pagina}`));
    const altura = Number(fd.get(`altura_${p.pagina}`));
    if (!(largura > 0 && largura <= 20000 && altura > 0 && altura <= 20000)) return { erro: `Tamanho do desenho da página ${p.pagina} não veio.` };
    const corpo = Buffer.from(await arq.arrayBuffer());
    imagens.push({
      pagina: p.pagina,
      caminho: `${pasta}/${versao.codigo}/${carimbo}-p${p.pagina}.${ext}`,
      origem: p.imagemUrl,
      largura: Math.round(largura),
      altura: Math.round(altura),
      bytes: corpo.length,
      sha: createHash("sha256").update(corpo).digest("hex"),
      corpo,
      tipo: arq.type,
    });
  }

  const admin = clienteAdmin();
  for (const im of imagens) {
    const { error } = await admin.storage.from(BUCKET).upload(im.caminho, im.corpo, { contentType: im.tipo, upsert: false });
    if (error) return { erro: `Não foi possível guardar o desenho (página ${im.pagina}): ${error.message}` };
  }
  imagens.push(...jaEnviadas);
  imagens.sort((a, b) => a.pagina - b.pagina);

  const { data: existente } = await admin
    .from("biblioteca_versoes")
    .select("id")
    .eq("fabricante", fabricante)
    .eq("codigo_produto", versao.codigo)
    .maybeSingle();

  const linhaVersao = {
    fabricante,
    modelo: versao.modelo,
    codigo_produto: versao.codigo,
    codigo_formatado: versao.codigoFormatado,
    tensao: versao.tensao,
    pais: versao.pais,
    descricao: versao.descricao,
    apelidos,
    origem_id: versao.origemId,
    origem_url: origemUrl,
    ativa: true,
    coletado_em: agora.toISOString(),
    coletado_por: usuarioId,
  };
  const { data: gravada, error: erroVersao } = existente
    ? await admin.from("biblioteca_versoes").update(linhaVersao).eq("id", existente.id).select("id").single()
    : await admin.from("biblioteca_versoes").insert(linhaVersao).select("id").single();
  if (erroVersao || !gravada) return { erro: `Não foi possível gravar a versão: ${erroVersao?.message ?? "sem resposta"}` };
  const versaoId = gravada.id as string;

  const todas = versao.paginas.flatMap((p) => p.pecas);
  const { data: anteriores } = await admin.from("biblioteca_pecas").select("posicao, codigo, substituto_codigo").eq("versao_id", versaoId);

  // Troca a lista inteira (desenhos, peças, preços) pela coleta nova.
  for (const tabela of ["biblioteca_pecas", "biblioteca_imagens", "biblioteca_precos_referencia"] as const) {
    const { error } = await admin.from(tabela).delete().eq("versao_id", versaoId);
    if (error) return { erro: `Não foi possível limpar a lista anterior: ${error.message}` };
  }
  const { error: erroImg } = await admin.from("biblioteca_imagens").insert(
    imagens.map((im) => ({
      versao_id: versaoId, pagina: im.pagina, caminho: im.caminho, origem_url: im.origem,
      largura: im.largura, altura: im.altura, bytes: im.bytes, sha256: im.sha, coletado_em: agora.toISOString(),
    })),
  );
  if (erroImg) return { erro: `Não foi possível gravar os desenhos: ${erroImg.message}` };
  const { error: erroPecas } = await admin.from("biblioteca_pecas").insert(
    todas.map((p) => ({
      versao_id: versaoId, pagina: p.pagina, ordem: p.ordem, posicao: p.posicao, codigo: p.codigo,
      codigo_formatado: p.codigoFormatado, nome: p.nome, quantidade: p.quantidade,
      x_min: p.xMin, x_max: p.xMax, y_min: p.yMin, y_max: p.yMax,
      substituto_codigo: p.substitutoCodigo, substituto_formatado: p.substitutoFormatado, substituto_nome: p.substitutoNome,
      observacao: p.observacao,
    })),
  );
  if (erroPecas) return { erro: `Não foi possível gravar as peças: ${erroPecas.message}` };
  const precos = new Map<string, number>();
  for (const p of todas) if (p.precoReferencia !== null && !precos.has(p.codigo)) precos.set(p.codigo, p.precoReferencia);
  if (precos.size) {
    const { error } = await admin.from("biblioteca_precos_referencia").insert(
      [...precos].map(([codigo, preco]) => ({ versao_id: versaoId, codigo, preco, coletado_em: agora.toISOString() })),
    );
    if (error) return { erro: `Não foi possível gravar os preços de referência: ${error.message}` };
  }
  await admin.from("biblioteca_coletas").insert({
    versao_id: versaoId,
    coletado_em: agora.toISOString(),
    coletado_por: usuarioId,
    origem_url: origemUrl,
    paginas: imagens.length,
    pecas: todas.length,
    assinatura: createHash("sha256").update(assinaturaLista(todas)).digest("hex"),
    mudancas: anteriores?.length ? compararListas(anteriores, todas) : { primeira: true },
  });

  revalidatePath("/biblioteca");
  return { ok: `${versao.modelo} ${versao.tensao} (${versao.codigoFormatado}): ${todas.length} peças e ${imagens.length} desenho(s) gravados.` };
}

/** Procura a versão da biblioteca para a máquina que está na tela (modelo, tensão, plaqueta). */
export async function procurarNaBiblioteca(maquina: { modelo?: string; tensao?: string; codigo?: string }) {
  await usuarioAtual();
  const supabase = await clienteDaSessao();
  const versoes = await versoesAtivas(supabase);
  return acharVersoes(versoes, maquina);
}

export type PecaTela = {
  pagina: number;
  ordem: number;
  posicao: string;
  codigo: string;
  codigoFormatado: string;
  nome: string;
  quantidade: number | null;
  caixa: [number, number, number, number] | null;
  substitutoFormatado: string | null;
  substitutoNome: string | null;
  observacao: string;
  precoReferencia: number | null;
};

export type BibliotecaAberta = {
  versao: VersaoResumo & { coletado_em: string; descricao: string };
  paginas: { pagina: number; url: string | null; largura: number; altura: number }[];
  pecas: PecaTela[];
  verPreco: boolean;
  erro?: string;
};

/** Abre uma versão: desenhos (endereço temporário de 1 hora), peças e, para quem pode, o preço de referência. */
export async function abrirBiblioteca(versaoId: string): Promise<BibliotecaAberta | { erro: string }> {
  const eu = await usuarioAtual();
  if (!/^[0-9a-f-]{36}$/i.test(versaoId)) return { erro: "Versão inválida." };
  const supabase = await clienteDaSessao();
  const [{ data: v }, { data: imgs }, { data: pecas }] = await Promise.all([
    supabase.from("biblioteca_versoes").select("id, fabricante, modelo, codigo_produto, codigo_formatado, tensao, pais, apelidos, coletado_em, descricao").eq("id", versaoId).maybeSingle(),
    supabase.from("biblioteca_imagens").select("pagina, caminho, largura, altura").eq("versao_id", versaoId).order("pagina"),
    supabase.from("biblioteca_pecas").select("*").eq("versao_id", versaoId).order("pagina").order("ordem"),
  ]);
  if (!v) return { erro: "Versão não encontrada na biblioteca." };
  // Preço de referência: a regra do banco só entrega a gestor e vendedor (técnico não vê).
  const verPreco = eu.perfil === "gestor" || eu.perfil === "vendedor";
  const precos = new Map<string, number>();
  if (verPreco) {
    const { data } = await supabase.from("biblioteca_precos_referencia").select("codigo, preco").eq("versao_id", versaoId);
    for (const p of data ?? []) precos.set(p.codigo as string, Number(p.preco));
  }
  const lista = (imgs ?? []) as { pagina: number; caminho: string; largura: number; altura: number }[];
  let enderecos: Record<string, string> = {};
  if (lista.length) {
    const { data: assinadas } = await supabase.storage.from(BUCKET).createSignedUrls(lista.map((i) => i.caminho), 3600);
    enderecos = Object.fromEntries((assinadas ?? []).filter((a) => a.signedUrl && a.path).map((a) => [a.path as string, a.signedUrl as string]));
  }
  return {
    versao: v as BibliotecaAberta["versao"],
    paginas: lista.map((i) => ({ pagina: i.pagina, url: enderecos[i.caminho] ?? null, largura: i.largura, altura: i.altura })),
    pecas: ((pecas ?? []) as Record<string, unknown>[]).map((p) => ({
      pagina: Number(p.pagina),
      ordem: Number(p.ordem),
      posicao: String(p.posicao ?? ""),
      codigo: String(p.codigo),
      codigoFormatado: String(p.codigo_formatado || p.codigo),
      nome: String(p.nome ?? ""),
      quantidade: p.quantidade === null ? null : Number(p.quantidade),
      caixa: [p.x_min, p.y_min, p.x_max, p.y_max].every((n) => typeof n === "number")
        ? [p.x_min, p.y_min, p.x_max, p.y_max] as [number, number, number, number]
        : null,
      substitutoFormatado: (p.substituto_formatado as string | null) ?? (p.substituto_codigo as string | null) ?? null,
      substitutoNome: (p.substituto_nome as string | null) ?? null,
      observacao: String(p.observacao ?? ""),
      precoReferencia: verPreco ? precos.get(String(p.codigo)) ?? null : null,
    })),
    verPreco,
  };
}

// ---------------------------------------------------------------------------
// Etiqueta de versão e foto de referência (gestor, 15/12/2026): a plaqueta
// costuma estar apagada, então quem atende escolhe a versão pela etiqueta
// ("Mais recente" / "Mais antiga") e comparando com a foto.
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f-]{36}$/i;
const FALTA_SQL = "Aplique antes o SQL da etiqueta e foto (20261215020000) no Supabase.";
const semColuna = (m?: string) => /column|coluna|schema cache|PGRST204|42703/i.test(m ?? "");

/** Gestor marca a versão como mais recente / mais antiga (ou tira a etiqueta). */
export async function definirEtiqueta(versaoId: string, etiqueta: string): Promise<ResultadoGravacao> {
  await exigirGestor();
  if (!UUID.test(versaoId)) return { erro: "Versão inválida." };
  const valor = etiqueta === "mais_recente" || etiqueta === "mais_antiga" ? etiqueta : null;
  const { error } = await clienteAdmin().from("biblioteca_versoes").update({ etiqueta: valor }).eq("id", versaoId);
  if (error) return { erro: semColuna(error.message) ? FALTA_SQL : `Não foi possível gravar a etiqueta: ${error.message}` };
  revalidatePath("/biblioteca");
  return { ok: "Etiqueta gravada." };
}

/** Endereço da internet aceito para baixar a foto: https, sem endereço interno. */
function enderecoAceito(texto: string): URL | null {
  try {
    const u = new URL(texto.trim());
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
    return u;
  } catch {
    return null;
  }
}

/**
 * Gestor guarda a foto de referência de uma versão. FormData: "versao_id" e
 * "arquivo" (imagem enviada ou colada) OU "endereco" (https da internet: o
 * servidor baixa e guarda uma cópia). A origem fica registrada.
 */
export async function gravarFotoReferencia(fd: FormData): Promise<ResultadoGravacao> {
  const eu = await exigirGestor();
  const versaoId = String(fd.get("versao_id") ?? "");
  if (!UUID.test(versaoId)) return { erro: "Versão inválida." };
  const admin = clienteAdmin();
  const { data: v } = await admin.from("biblioteca_versoes").select("codigo_produto").eq("id", versaoId).maybeSingle();
  if (!v) return { erro: "Versão não encontrada." };

  let corpo: Buffer;
  let tipo: string;
  let origem: string;
  const arq = fd.get("arquivo");
  const endereco = String(fd.get("endereco") ?? "").trim();
  if (arq instanceof Blob && arq.size > 0) {
    tipo = arq.type;
    corpo = Buffer.from(await arq.arrayBuffer());
    origem = `arquivo enviado${"name" in arq && arq.name ? `: ${String(arq.name).slice(0, 200)}` : ""}`;
  } else if (endereco) {
    const u = enderecoAceito(endereco);
    if (!u) return { erro: "Endereço da foto não aceito (precisa começar com https://)." };
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000), headers: { accept: "image/*" } });
      if (!r.ok) return { erro: `O site da foto respondeu ${r.status}.` };
      tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!TIPOS_IMAGEM[tipo]) return { erro: "Esse endereço não é de uma imagem (use o endereço da própria foto: botão direito → Copiar endereço da imagem)." };
      corpo = Buffer.from(await r.arrayBuffer());
    } catch {
      return { erro: "Não foi possível baixar a foto desse endereço." };
    }
    origem = u.toString().slice(0, 1000);
  } else {
    return { erro: "Escolha um arquivo, cole a imagem ou cole o endereço da foto." };
  }
  const ext = TIPOS_IMAGEM[tipo];
  if (!ext) return { erro: `Formato não aceito (${tipo || "sem tipo"}). Use JPG, PNG, WEBP ou GIF.` };
  if (corpo.length > 8 * 1024 * 1024) return { erro: "Foto grande demais (máximo 8 MB)." };

  const carimbo = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const caminho = `referencia/${v.codigo_produto}/${carimbo}.${ext}`;
  const { error: erroUp } = await admin.storage.from(BUCKET).upload(caminho, corpo, { contentType: tipo, upsert: false });
  if (erroUp) return { erro: `Não foi possível guardar a foto: ${erroUp.message}` };
  const { error } = await admin.from("biblioteca_versoes")
    .update({ foto_caminho: caminho, foto_origem: origem, foto_em: new Date().toISOString(), foto_por: eu.id })
    .eq("id", versaoId);
  if (error) return { erro: semColuna(error.message) ? FALTA_SQL : `Não foi possível gravar a foto: ${error.message}` };
  revalidatePath("/biblioteca");
  return { ok: "Foto guardada." };
}

/** Endereços temporários (1 hora) das fotos de referência, por versão. */
export async function fotosDasVersoes(versaoIds: string[]): Promise<Record<string, string>> {
  await usuarioAtual();
  const ids = versaoIds.filter((i) => UUID.test(i)).slice(0, 20);
  if (!ids.length) return {};
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.from("biblioteca_versoes").select("id, foto_caminho").in("id", ids);
  if (error) return {};
  const comFoto = (data ?? []).filter((d) => d.foto_caminho) as { id: string; foto_caminho: string }[];
  if (!comFoto.length) return {};
  const { data: assinadas } = await supabase.storage.from(BUCKET).createSignedUrls(comFoto.map((d) => d.foto_caminho), 3600);
  const porCaminho = new Map((assinadas ?? []).filter((a) => a.signedUrl && a.path).map((a) => [a.path as string, a.signedUrl as string]));
  return Object.fromEntries(comFoto.flatMap((d) => (porCaminho.has(d.foto_caminho) ? [[d.id, porCaminho.get(d.foto_caminho)!]] : [])));
}

/**
 * Versão escolhida para uma máquina já gravada (um toque). Grava pelo login de
 * quem trocou: a linha do tempo da máquina registra quem e quando.
 */
export async function escolherVersaoDaMaquina(maquinaId: string, versaoId: string): Promise<ResultadoGravacao> {
  const eu = await usuarioAtual();
  if (!UUID.test(maquinaId) || !UUID.test(versaoId)) return { erro: "Máquina ou versão inválida." };
  const supabase = await clienteDaSessao();
  const { error } = await supabase.from("maquinas").update({ biblioteca_versao_id: versaoId, atualizado_por: eu.id }).eq("id", maquinaId);
  if (error) return { erro: semColuna(error.message) ? FALTA_SQL : `Não foi possível gravar a versão: ${error.message}` };
  return { ok: "Versão gravada nesta máquina." };
}

// ---------------------------------------------------------------------------
// Preço das peças e lista rápida (Marcus, 16/12/2026). Só leitura.
// Bling (preço de venda e saldo, ao vivo) > estimado pela regra > sem preço.
// Técnico não vê preço: só gestor e vendedor.
// ---------------------------------------------------------------------------

export type PrecosDaVista = { precos: Record<string, PrecoPeca>; avisoBling?: string };

/** Chave da peça na lista e nos preços: o código que vale hoje (novo, se a Bosch trocou). */
export async function precosDaVista(versaoId: string): Promise<PrecosDaVista | { erro: string }> {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor" && eu.perfil !== "vendedor") return { erro: "Sem acesso a preço." };
  if (!UUID.test(versaoId)) return { erro: "Versão inválida." };
  const supabase = await clienteDaSessao();
  const [{ data: v }, { data: pecas }, { data: refs }] = await Promise.all([
    supabase.from("biblioteca_versoes").select("fabricante, modelo").eq("id", versaoId).maybeSingle(),
    supabase.from("biblioteca_pecas").select("codigo, codigo_formatado, substituto_codigo, substituto_formatado").eq("versao_id", versaoId),
    supabase.from("biblioteca_precos_referencia").select("codigo, preco").eq("versao_id", versaoId),
  ]);
  if (!v) return { erro: "Versão não encontrada na biblioteca." };
  const fabricante = String(v.fabricante);
  const site = new Map((refs ?? []).map((r) => [chaveCodigo(String(r.codigo)), Number(r.preco)]));

  // Por peça: código que vale (substituto) e o original, para procurar no Bling pelos dois.
  type Linha = { chave: string; original: string; codigos: string[] };
  const linhas = new Map<string, Linha>();
  for (const p of (pecas ?? []) as Record<string, string | null>[]) {
    const vale = p.substituto_formatado || p.substituto_codigo || p.codigo_formatado || p.codigo || "";
    const chave = chaveCodigo(vale);
    if (!chave || linhas.has(chave)) continue;
    const codigos = [...new Set([vale, p.substituto_codigo, p.codigo_formatado, p.codigo].filter(Boolean) as string[])];
    linhas.set(chave, { chave, original: chaveCodigo(p.codigo ?? ""), codigos });
  }

  let bling: Record<string, SaldoBling | null> = {};
  let avisoBling: string | undefined;
  if (!blingConfigurado()) avisoBling = "Bling não configurado: só preços estimados.";
  else {
    try {
      bling = await saldosBling([...linhas.values()].flatMap((l) => l.codigos).slice(0, 600));
    } catch (e) {
      avisoBling = e instanceof ErroBling && (e.codigo === "DESCONECTADO" || e.codigo === "RECONECTAR")
        ? "Bling desconectado: só preços estimados (o gestor reconecta no Diagnóstico)."
        : "Não consegui ler o Bling agora: só preços estimados.";
    }
  }

  // Peça que não está no Bling: procura o código novo no de/para (Marcus, 17/12/2026:
  // "temos que buscar na planilha de-para também"). Segue a cadeia até o último código;
  // se não houver troca, tenta equivalente e, por último, produto do Bling que cita o
  // código da vista entre parênteses no nome.
  type Alternativa = NonNullable<PrecoPeca["codigoNovo"]>;
  const alternativas = new Map<string, Alternativa[]>();
  const ausentes = [...linhas.values()].filter((l) => !l.codigos.some((c) => bling[chaveCodigo(c)]));
  if (ausentes.length) {
    try {
      const mapa = await consultarDePara(ausentes.flatMap((l) => l.codigos), String(v.modelo ?? ""));
      for (const l of ausentes) {
        const lista: Alternativa[] = [];
        const ja = new Set(l.codigos.map(chaveCodigo));
        const por = (codigo: string, tipo: Alternativa["tipo"], fonte: string) => {
          const k = chaveCodigo(codigo);
          if (!k || ja.has(k)) return;
          ja.add(k);
          lista.push({ codigo, tipo, fonte });
        };
        for (const c of l.codigos) {
          const r = mapa.get(chaveCodigo(c));
          if (!r) continue;
          if (r.caminho.length) por(r.atualTexto, "novo", [...new Set(r.caminho.map((p) => NOME_FONTE[p.fonte]))].join(", "));
        }
        for (const c of l.codigos) {
          const r = mapa.get(chaveCodigo(c));
          if (!r) continue;
          for (const e of r.equivalentes) por(e.texto, "equivalente", NOME_FONTE[e.fonte]);
          for (const x of r.relacionados) por(x.texto, "citado", NOME_FONTE.bling_nome);
        }
        if (lista.length) alternativas.set(l.chave, lista);
      }
      const extras = [...alternativas.values()].flat().map((a) => a.codigo).slice(0, 300);
      if (extras.length && blingConfigurado() && !avisoBling) Object.assign(bling, await saldosBling(extras));
    } catch {
      // De/para fora do ar não impede a vista: fica como estava.
    }
  }

  const custos = new Map<string, number>();
  const todosCodigos = [...[...linhas.values()].flatMap((l) => l.codigos), ...[...alternativas.values()].flat().map((a) => a.codigo)];
  if (fabricante === "Makita" && linhas.size) {
    const { data } = await supabase.rpc("makita_conferir", { p_codigos: todosCodigos.slice(0, 1000) });
    for (const r of (data ?? []) as { chave: string; preco: number | null }[]) if (r.preco) custos.set(r.chave, Number(r.preco));
  }

  const precos: Record<string, PrecoPeca> = {};
  for (const l of linhas.values()) {
    let achado = l.codigos.map((c) => bling[chaveCodigo(c)]).find((b) => b) ?? null;
    let custo = l.codigos.map((c) => custos.get(chaveCodigo(c))).find((c) => c) ?? null;
    let codigoNovo: Alternativa | undefined;
    const alts = alternativas.get(l.chave) ?? [];
    if (!achado && alts.length) {
      // 1º a alternativa que está no Bling; se nenhuma estiver, só o código novo (sem preço do Bling).
      const noBling = alts.find((a) => bling[chaveCodigo(a.codigo)]);
      codigoNovo = noBling ?? alts.find((a) => a.tipo === "novo");
      if (noBling) achado = bling[chaveCodigo(noBling.codigo)] ?? null;
      if (codigoNovo && !custo) custo = custos.get(chaveCodigo(codigoNovo.codigo)) ?? null;
    }
    const preco = precoDaPeca(fabricante, {
      bling: achado ? { preco: achado.preco, saldo: achado.saldo } : null,
      precoSite: site.get(l.original) ?? site.get(l.chave) ?? null,
      custoMakita: custo,
    });
    precos[l.chave] = codigoNovo ? { ...preco, codigoNovo } : preco;
  }
  return { precos, avisoBling };
}
