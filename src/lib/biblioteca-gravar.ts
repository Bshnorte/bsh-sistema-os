import "server-only";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { assinaturaLista, compararListas, type FabricanteBiblioteca, type VersaoLida } from "@/lib/biblioteca";
import { clienteAdmin } from "@/lib/supabase/admin";

// Gravação de uma versão na biblioteca técnica. Quem chama confere o acesso.

export const BUCKET = "biblioteca-tecnica";
export const TIPOS_IMAGEM: Record<string, string> = { "image/gif": "gif", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export type ResultadoGravacao = { ok?: string; erro?: string; versaoId?: string };
export type DesenhoEnviado = { caminho: string; largura: number; altura: number; bytes: number; sha: string; tipo: string };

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

export async function gravarVersaoLida(
  fabricante: FabricanteBiblioteca,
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
  return { ok: `${versao.modelo} ${versao.tensao} (${versao.codigoFormatado}): ${todas.length} peças e ${imagens.length} desenho(s) gravados.`, versaoId };
}
