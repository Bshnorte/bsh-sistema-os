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
  type VersaoResumo,
} from "@/lib/biblioteca";
import { versoesAtivas } from "@/lib/biblioteca-servidor";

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

  // Confere e prepara os desenhos antes de gravar qualquer coisa.
  const agora = new Date();
  const carimbo = agora.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const imagens: { pagina: number; caminho: string; origem: string; largura: number; altura: number; bytes: number; sha: string; corpo: Buffer; tipo: string }[] = [];
  for (const p of versao.paginas) {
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
      caminho: `bosch/${versao.codigo}/${carimbo}-p${p.pagina}.${ext}`,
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

  const { data: existente } = await admin
    .from("biblioteca_versoes")
    .select("id")
    .eq("fabricante", "Bosch")
    .eq("codigo_produto", versao.codigo)
    .maybeSingle();

  const linhaVersao = {
    fabricante: "Bosch",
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
    coletado_por: eu.id,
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
    coletado_por: eu.id,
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
