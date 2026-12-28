import "server-only";
import { pdfDaOs, pixDaOs } from "@/lib/cobranca-servidor";
import { inicioDoMes, lerConversa, MAX_TEXTO, mesmoDdd, porqueNaoManda, responder, type AnexoKommo, type Conversa, type Mensagem } from "@/lib/conversa-kommo";
import { legendaDoExemplo, MAX_ARQUIVO, TIPOS_ARQUIVO } from "@/lib/exemplos-problemas";
import { formatarCelular } from "@/lib/formatos";
import { finalCelular, linkBuscaKommo, linkContatoKommo, linkLeadKommo } from "@/lib/kommo";
import { buscarContatosKommo, KOMMO_API, kommoConfigurado } from "@/lib/kommo-api";
import { FINAIS_LIBERADOS_TESTE, finaisDoContatoEnsaio, pedidoKommo } from "@/lib/kommo-envio";
import { listaExcecao } from "@/lib/orcamento-servidor";
import { pessoaDeContato } from "@/lib/os-para-bling";
import { cabecalhoDaOs } from "@/lib/revisao-ia-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";

// Etapa 3 da Central de Fechamento: a conversa do Kommo na tela. Quem recebe sai sempre da OS, da venda ou do cadastro, lido aqui no
// servidor: a tela nunca diz para qual contato mandar. Nada sai sozinho: só no clique do vendedor.

/** parametros_loja: { clientes: true } libera clientes reais. Só o gestor liga e desliga, na própria conversa. */
export const CHAVE_ENVIO = "fechamento_envio";
/** Sem o registro, ou sem conseguir ler, fica desligado. */
async function envioAClientes(): Promise<boolean> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", CHAVE_ENVIO).maybeSingle();
  if (error) console.error("[conversa] ler o envio:", error.message);
  return (data?.valor as { clientes?: unknown } | null)?.clientes === true;
}
export type Destino = { os: number } | { venda: number } | { cliente: string };
/** Lê o destino do endereço ou do formulário: os, venda ou cliente (o id do nosso cadastro). */
export function lerDestino(d: { get(nome: string): unknown }): Destino | null {
  const cliente = String(d.get("cliente") ?? ""), os = Number(d.get("os")), venda = Number(d.get("venda")), id = (n: number) => Number.isSafeInteger(n) && n > 0;
  return id(os) ? { os } : id(venda) ? { venda } : /^[0-9a-f-]{36}$/i.test(cliente) ? { cliente } : null;
}

type Pessoa = { nome: string; celular: string | null; semWhats: boolean; /** Pessoa de contato da OS, quando não é o celular do cadastro. */ contato: string | null };
/** Pessoa de contato da OS vem antes do cadastro, inclusive para empresa da lista de exceção (regra do gestor, 20/12). */
async function quemRecebe(d: Destino): Promise<Pessoa | null> {
  const admin = clienteAdmin(), excecao = await listaExcecao();
  if ("venda" in d) {
    const { data } = await admin.from("fechamento_vendas").select("contato_bling_id, celular, cliente_nome").eq("id", d.venda).maybeSingle();
    return data ? { nome: data.cliente_nome ?? "", celular: data.celular || null, semWhats: excecao.has(Number(data.contato_bling_id)), contato: null } : null;
  }
  if ("cliente" in d) {
    const { data } = await (await clienteDaSessao()).from("clientes").select("nome, celular, bling_contato_id").eq("id", d.cliente).maybeSingle();
    return data ? { nome: data.nome ?? "", celular: data.celular || null, semWhats: excecao.has(Number(data.bling_contato_id)), contato: null } : null;
  }
  // Sem juntar com `clientes`: em produção a chave do servidor não lê essa tabela (403) e a consulta toda falha.
  const { data, error } = await admin.from("os_bling").select("observacoes_internas, contato_bling_id").eq("bling_id", d.os).maybeSingle();
  if (error) console.error("[conversa] ler a OS:", error.message);
  if (!data) return null;
  const p = pessoaDeContato(data.observacoes_internas);
  if (p) return { nome: p.nome, celular: p.celular, semWhats: false, contato: `${p.nome} ${formatarCelular(p.celular)}`.trim() };
  const c = await cabecalhoDaOs(d.os);
  return { nome: c.cliente ?? "", celular: c.celular, semWhats: excecao.has(Number(data.contato_bling_id)), contato: null };
}

type Aberta = { pessoa: Pessoa; contatos: number[]; conversa: Conversa; impede: string | null; link: string | null; ligado: boolean };
async function abrir(d: Destino | null): Promise<Aberta | { erro: string; link: string | null }> {
  if (!d) return { erro: "Conversa inválida.", link: null };
  const pessoa = await quemRecebe(d);
  if (!pessoa) return { erro: "Não consegui ler o cliente. Tente de novo.", link: null };
  const busca = pessoa.semWhats ? null : linkBuscaKommo(pessoa.celular);
  if (!kommoConfigurado()) return { erro: "Kommo não configurado neste endereço do sistema.", link: busca };
  let contatos: number[];
  try { contatos = pessoa.celular ? (await buscarContatosKommo(pessoa.celular)).filter((c) => c.telefones.some((t) => finalCelular(t) === finalCelular(pessoa.celular) && mesmoDdd(pessoa.celular, t))).map((c) => c.id).slice(0, 10) : []; }
  catch { return { erro: "O Kommo não respondeu agora. Tente de novo.", link: busca }; }
  const [l, sql, ligado] = await Promise.all([
    lerConversa(pedidoKommo, contatos),
    clienteAdmin().from("fechamento_mensagens").select("cliente" in d ? "cliente_id" : "id").limit(1),
    envioAClientes(),
  ]);
  const link = pessoa.semWhats ? null : l.ok && l.conversa.lead ? linkLeadKommo(l.conversa.lead) : contatos[0] ? linkContatoKommo(contatos[0]) : busca;
  if (!l.ok) return { erro: l.motivo, link };
  const fim = finalCelular(pessoa.celular);
  const liberado = ligado || (fim != null && [...(await finaisDoContatoEnsaio().catch(() => [] as string[])), ...FINAIS_LIBERADOS_TESTE].includes(fim));
  return { pessoa, contatos, conversa: l.conversa, link, ligado, impede: porqueNaoManda({ celular: fim && pessoa.celular, semWhats: pessoa.semWhats, aberta: Boolean(l.conversa.aberta), temContato: contatos.length > 0, liberado, temSql: !sql.error }) };
}

export type ConversaAberta = { ok: true; contato: string | null; /** Para quem vai, lido no servidor. */ para: string; /** O envio a clientes está ligado? */ ligado: boolean; /** Saíram por esta tela neste mês. */ noMes: number; /** Quem está olhando pode ligar e desligar? */ gestor: boolean; mensagens: Mensagem[]; impede: string | null; link: string | null } | { ok: false; erro: string; link: string | null };
export async function abrirConversa(d: Destino | null, gestor: boolean): Promise<ConversaAberta> {
  const a = await abrir(d);
  if ("erro" in a) return { ok: false, ...a };
  const ids = a.conversa.mensagens.filter((m) => !m.doCliente).map((m) => m.id), admin = clienteAdmin();
  const { count } = await admin.from("fechamento_mensagens").select("id", { count: "exact", head: true }).in("situacao", ["enviada", "incerta"]).gte("feito_em", inicioDoMes(Date.now()));
  const { data: nossas } = ids.length ? await admin.from("fechamento_mensagens").select("kommo_id, feito_por").in("kommo_id", ids) : { data: [] };
  const { data: pessoas } = nossas?.length ? await admin.from("usuarios").select("id, nome").in("id", [...new Set(nossas.map((n) => n.feito_por))]) : { data: [] };
  const autor = new Map((nossas ?? []).map((n) => [n.kommo_id, pessoas?.find((p) => p.id === n.feito_por)?.nome]));
  return { ok: true, contato: a.pessoa.contato, para: `${a.pessoa.nome} ${a.pessoa.celular ? formatarCelular(a.pessoa.celular) : ""}`.trim(), ligado: a.ligado, noMes: count ?? 0, gestor, impede: a.impede, link: a.link, mensagens: a.conversa.mensagens.map((m) => ({ ...m, quem: autor.get(m.id) ?? m.quem })) };
}

export type RespostaEnvio = { ok: true } | { ok: false; erro: string; incerto?: boolean };
type Arquivo = { bytes: Uint8Array<ArrayBuffer>; nome: string; mime: string };
const ehImagem = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50);

/** O exemplo sai do nosso armazenamento, com a legenda que diz que é de outra máquina. */
async function lerExemplo(id: number): Promise<{ arquivo: Arquivo; texto: string } | null> {
  const admin = clienteAdmin();
  const { data: e } = await admin.from("exemplos_problemas").select("titulo, explicacao, tipo, caminho").eq("id", id).not("liberado_em", "is", null).is("tirado_em", null).maybeSingle();
  if (!e) return null;
  const { data: b } = await admin.storage.from("exemplos-problemas").download(e.caminho);
  if (!b || b.size > MAX_ARQUIVO) return null;
  const mime = Object.keys(TIPOS_ARQUIVO).find((m) => e.caminho.endsWith(`.${TIPOS_ARQUIVO[m].ext}`))!;
  return { arquivo: { bytes: new Uint8Array(await b.arrayBuffer()), nome: `exemplo.${TIPOS_ARQUIVO[mime].ext}`, mime }, texto: legendaDoExemplo(e) };
}

/** Campos: os, venda ou cliente, chave (uma por clique), texto, e foto (arquivo), exemplo (id), pdf (da OS) ou pix (o valor visto na prévia). */
export async function mandarMensagem(f: FormData, por: string): Promise<RespostaEnvio> {
  const nao = (erro: string): RespostaEnvio => ({ ok: false, erro });
  const d = lerDestino(f);
  const chave = String(f.get("chave") ?? ""), foto = f.get("foto"), exemplo = Number(f.get("exemplo") ?? 0);
  let texto = String(f.get("texto") ?? "").replace(/\r\n/g, "\n").trim(), arquivo: Arquivo | null = null, anexo: string | null = null;
  if (!d || !/^[0-9a-f-]{36}$/i.test(chave)) return nao("Atualize a tela e tente de novo.");
  if (texto.length > MAX_TEXTO) return nao("O texto está longo demais.");
  if (foto instanceof File) {
    const bytes = new Uint8Array(await foto.arrayBuffer());
    if (!ehImagem(bytes)) return nao("Mande uma foto em JPG ou PNG.");
    arquivo = { bytes, nome: "bsh-norte.jpg", mime: bytes[0] === 0xff ? "image/jpeg" : "image/png" }; anexo = String(f.get("oque") ?? "").slice(0, 100) || "Foto";
  } else if (Number.isSafeInteger(exemplo) && exemplo > 0) {
    const e = await lerExemplo(exemplo);
    if (!e) return nao("Este exemplo não está liberado ou não abriu.");
    arquivo = e.arquivo; texto = e.texto; anexo = `Exemplo ${exemplo}`;
  }
  let codigo: string | null = null;
  if (f.get("pdf") || f.get("pix")) {
    if (!("os" in d)) return nao("Só dá para mandar o orçamento ou o Pix de uma OS.");
    if (f.get("pdf")) {
      const p = await pdfDaOs(d.os);
      if (!p.ok) return p;
      arquivo = { bytes: p.bytes, nome: p.nome, mime: "application/pdf" }; anexo = "Orçamento em PDF";
    } else {
      const p = await pixDaOs(d.os);
      if (!p.ok) return nao(p.erro);
      // O valor sai do Bling agora. Se mudou desde a prévia, o vendedor precisa ver antes.
      if (Math.abs(p.valor - Number(f.get("pix"))) > 0.009) return nao("O valor desta OS mudou no Bling. Feche e abra o Pix de novo.");
      texto = p.texto; codigo = p.codigo; anexo = `Pix R$ ${p.valor.toFixed(2).replace(".", ",")}`;
    }
  }
  if (!texto && !arquivo) return nao("Escreva a mensagem.");
  const a = await abrir(d);
  if ("erro" in a) return nao(a.erro);
  if (a.impede || !a.conversa.aberta) return nao(a.impede ?? "A conversa está fechada no Kommo.");
  const { talk, contato } = a.conversa.aberta, admin = clienteAdmin();
  const alvo = "os" in d ? { bling_id: d.os } : "venda" in d ? { venda_id: d.venda } : { cliente_id: d.cliente };
  const enviar = async (chave: string, texto: string, arquivo: Arquivo | null, anexo: string | null): Promise<RespostaEnvio> => {
    const { data: linha, error } = await admin.from("fechamento_mensagens")
      .insert({ chave, ...alvo, talk_id: talk, contato_kommo_id: contato, texto, anexo, feito_por: por }).select("id").single();
    if (error) { if (error.code !== "23505") console.error("[conversa] registrar:", error.message); return nao(error.code === "23505" ? "Esta mensagem já foi mandada." : "Não consegui registrar. Nada foi enviado."); }
    const fechar = (campos: Record<string, unknown>) => admin.from("fechamento_mensagens").update(campos).eq("id", linha.id);
    let subido: AnexoKommo | null = null;
    try { if (arquivo) subido = await subirAnexo(arquivo.bytes, arquivo.nome, arquivo.mime); }
    catch (e) {
      const m = e instanceof Error && /Kommo/.test(e.message) ? e.message : "O arquivo não chegou ao Kommo.";
      await fechar({ situacao: "recusada", erro: m });
      return nao(`${m} Nada foi enviado.`);
    }
    const r = await responder(pedidoKommo, talk, texto, subido);
    await fechar(r.ok ? { situacao: "enviada", kommo_id: r.id || null } : { situacao: r.incerto ? "incerta" : "recusada", erro: r.motivo.slice(0, 400) });
    return r.ok ? { ok: true } : { ok: false, erro: r.motivo, incerto: r.incerto };
  };
  const primeira = await enviar(chave, texto, arquivo, anexo);
  if (!primeira.ok || !codigo) return primeira;
  // O código vai sozinho, para o cliente copiar sem levar o texto junto.
  const segunda = await enviar(crypto.randomUUID(), codigo, null, "Código Pix");
  return segunda.ok ? segunda : { ...segunda, erro: `O texto saiu, mas o código não: ${segunda.erro.replace(" Nada foi enviado.", "")} Copie o código e mande pela conversa.` };
}

// O anexo vai pelo armazenamento do Kommo (escopo "Access to files"): abre a sessão, sobe em partes e usa o arquivo na mensagem.
// A chave só viaja para endereços do próprio Kommo (ou para o simulador local, nos testes).
const doKommo = (url: string) => { try { const u = new URL(url); return u.origin === KOMMO_API || (u.protocol === "https:" && /^[a-z0-9-]+\.kommo\.com$/.test(u.hostname)); } catch { return false; } };
async function drive(url: string, corpo: BodyInit, tipo: string): Promise<Record<string, unknown>> {
  if (!doKommo(url)) throw new Error("endereço de arquivo inesperado");
  const r = await fetch(url, { method: "POST", body: corpo, headers: { Authorization: `Bearer ${process.env.KOMMO_TOKEN}`, "Content-Type": tipo }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (r.status === 401 || r.status === 403) throw new Error("A chave do Kommo não tem permissão para arquivos (Access to files). O gestor libera na integração do Kommo.");
  if (!r.ok) throw new Error(`O Kommo não recebeu o arquivo (HTTP ${r.status}).`);
  return (await r.json()) as Record<string, unknown>;
}

async function subirAnexo(bytes: Uint8Array<ArrayBuffer>, nome: string, mime: string): Promise<AnexoKommo> {
  const c = await pedidoKommo("/api/v4/account?with=drive_url"), base = String((c.json as { drive_url?: string } | null)?.drive_url ?? "").replace(/\/$/, "");
  if (!base) throw new Error("O Kommo não informou onde guardar o arquivo.");
  const s = await drive(`${base}/v1.0/sessions`, JSON.stringify({ file_name: nome, file_size: bytes.length, content_type: mime, with_preview: true }), "application/json");
  const parte = Number(s.max_part_size) || 131072;
  let url = String(s.upload_url ?? ""), fim: Record<string, unknown> = {};
  for (let i = 0; i < bytes.length; i += parte) {
    fim = await drive(url, bytes.slice(i, i + parte), "application/octet-stream");
    url = String(fim.next_url ?? "");
  }
  if (!fim.uuid || !fim.version_uuid) throw new Error("O Kommo não confirmou o arquivo.");
  return { type: mime.startsWith("video/") ? "video" : mime.startsWith("image/") ? "picture" : "file", drive_uuid: String(fim.uuid), drive_version_uuid: String(fim.version_uuid) };
}
