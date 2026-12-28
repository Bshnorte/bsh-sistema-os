"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { versoesAtivas } from "@/lib/biblioteca-servidor";
import { chaveModelo, type VersaoResumo } from "@/lib/biblioteca";
import { filtrarMaquinas } from "@/lib/busca-maquina";
import { chaveCodigo } from "@/lib/makita";
import { chaveDePara } from "@/lib/de-para";
import {
  CODIGO_COTACAO, bloqueiosPedido, celularValido, corpoPedidoVenda, textoWhatsApp,
  type ClienteCotacao, type ItemCotacao,
} from "@/lib/cotacao";
import { buscarClientes, cadastrarRapido, gravarPedido, type ResultadoPedido } from "@/lib/cotacao-pedido";
import { fecharVendaComPedido, pedidoDaVenda } from "@/lib/fechamento-vendas-servidor";
import { enviarCotacaoPeloKommo } from "@/lib/cotacao-kommo";
import { contatoParaEnvio, pedidoKommo } from "@/lib/kommo-envio";
import { kommoConfigurado } from "@/lib/kommo-api";
import { linkLeadKommo } from "@/lib/kommo";
import { listaExcecao } from "@/lib/orcamento-servidor";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";
import { avisoReserva } from "@/lib/reservas";
import { carregarReservas } from "@/lib/reservas-servidor";
import type { Passo } from "@/lib/kommo-envio-nucleo";
import {
  avisoDoBling, blingConfigurado, codigosAtuais, makitaPorCodigo, makitaPorTexto, montarItem,
  locaisPorId, produtosPorCodigo, produtosPorNome, sitePorCodigo, type LinhaMakitaCot, type ProdutoBling,
} from "@/lib/cotacao-servidor";

// Cotação rápida (Marcus, 21/12/2026). SOMENTE LEITURA: nada aqui grava no
// Bling, cria pedido, OS ou manda mensagem. Só gestor e vendedor (veem custo).

const UUID = /^[0-9a-f-]{36}$/i;

async function exigirVenda() {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor" && eu.perfil !== "vendedor") throw new Error("Sem acesso à cotação.");
  return eu;
}

const tensaoTela = (t: string) => t.replace(/V$/, " V");
export type MaquinaBiblioteca = { id: string; rotulo: string; fabricante: string; etiqueta: string | null };

/** Máquinas da Biblioteca técnica (Bosch e Makita) pelo modelo, apelido ou código do produto. */
export async function maquinasNaBiblioteca(texto: string): Promise<MaquinaBiblioteca[]> {
  await exigirVenda();
  const q = texto.trim().slice(0, 80);
  if (q.length < 2) return [];
  const supabase = await clienteDaSessao();
  const todas = await versoesAtivas(supabase);
  const qModelo = chaveModelo(q);
  const qCodigo = chaveCodigo(q);
  const achadas = new Set(filtrarMaquinas(todas, (v) => `${v.fabricante} ${v.modelo} ${v.tensao} ${(v.apelidos ?? []).join(" ")} ${v.codigo_formatado}`, q));
  const nota = (v: VersaoResumo) => {
    const modelo = chaveModelo(v.modelo);
    const apelidos = (v.apelidos ?? []).map(chaveModelo);
    if (qCodigo.length >= 6 && chaveCodigo(v.codigo_produto).startsWith(qCodigo)) return 4;
    if (modelo === qModelo || apelidos.includes(qModelo)) return 3;
    if (qModelo && (modelo.startsWith(qModelo) || apelidos.some((a) => a.startsWith(qModelo)))) return 2;
    return achadas.has(v) ? 1 : 0;
  };
  return todas
    .map((v) => ({ v, n: nota(v) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.v.modelo.localeCompare(b.v.modelo) || a.v.tensao.localeCompare(b.v.tensao))
    .slice(0, 12)
    .map(({ v }) => ({
      id: v.id,
      rotulo: `${v.fabricante} ${v.modelo} ${tensaoTela(v.tensao)} (${v.codigo_formatado || v.codigo_produto})`,
      fabricante: v.fabricante,
      etiqueta: v.etiqueta ?? null,
    }));
}

export type DadosVista = { itens: Record<string, ItemCotacao>; aviso?: string } | { erro: string };

/**
 * Preço, custo e saldo de cada peça de uma vista explodida, já como item da
 * cotação (chave = código que vale hoje, igual à da vista). Código antigo sem
 * cadastro no Bling: tenta o código novo pelo de/para.
 */
export async function dadosDaVista(versaoId: string): Promise<DadosVista> {
  await exigirVenda();
  if (!UUID.test(versaoId)) return { erro: "Versão inválida." };
  const supabase = await clienteDaSessao();
  const [{ data: v }, { data: pecas }] = await Promise.all([
    supabase.from("biblioteca_versoes").select("fabricante, modelo, tensao").eq("id", versaoId).maybeSingle(),
    supabase.from("biblioteca_pecas").select("codigo, codigo_formatado, substituto_codigo, substituto_formatado, nome, substituto_nome").eq("versao_id", versaoId),
  ]);
  if (!v) return { erro: "Versão não encontrada na biblioteca." };
  const marca = String(v.fabricante) === "Makita" ? "Makita" : "Bosch";
  const origem = `${v.modelo} ${tensaoTela(String(v.tensao))}`;

  type Linha = { chave: string; vale: string; original: string; nome: string; codigos: string[] };
  const linhas = new Map<string, Linha>();
  for (const p of (pecas ?? []) as Record<string, string | null>[]) {
    const vale = p.substituto_formatado || p.substituto_codigo || p.codigo_formatado || p.codigo || "";
    const chave = chaveCodigo(vale);
    if (!chave || linhas.has(chave)) continue;
    const codigos = [...new Set([vale, p.substituto_codigo, p.codigo_formatado, p.codigo].filter(Boolean) as string[])];
    linhas.set(chave, { chave, vale, original: p.codigo_formatado || p.codigo || "", nome: p.substituto_nome || p.nome || "", codigos });
  }
  const todos = [...linhas.values()].flatMap((l) => l.codigos);

  let aviso: string | undefined;
  let bling = new Map<string, ProdutoBling>();
  const novo = new Map<string, string>();
  if (!blingConfigurado()) aviso = "Bling não configurado: só preços estimados.";
  else {
    try {
      bling = await produtosPorCodigo(todos);
      // Sem cadastro com o código da vista: procura o código novo (de/para).
      const faltam = [...linhas.values()].filter((l) => !l.codigos.some((c) => bling.has(chaveCodigo(c))));
      if (faltam.length) {
        const atuais = await codigosAtuais(faltam.map((l) => l.vale));
        for (const l of faltam) { const a = atuais.get(chaveDePara(l.vale)); if (a) novo.set(l.chave, a); }
        if (novo.size) for (const [k, p] of await produtosPorCodigo([...novo.values()])) bling.set(k, p);
      }
    } catch (e) {
      aviso = avisoDoBling(e);
    }
  }
  const makita: Map<string, LinhaMakitaCot> = marca === "Makita"
    ? await makitaPorCodigo(supabase, [...todos, ...novo.values()])
    : new Map();
  const site = marca === "Bosch" ? await sitePorCodigo(supabase, todos) : new Map<string, number>();

  const itens: Record<string, ItemCotacao> = {};
  for (const l of linhas.values()) {
    const achar = <T,>(m: Map<string, T>) => {
      const n = novo.get(l.chave);
      return l.codigos.map((c) => m.get(chaveCodigo(c))).find((x) => x) ?? (n ? m.get(chaveCodigo(n)) : undefined) ?? null;
    };
    const b = achar(bling);
    const item = montarItem({
      codigo: b?.codigo || novo.get(l.chave) || l.vale, nome: l.nome, bling: b, makita: achar(makita),
      site: achar(site), tipo: "Peça", marca, origem,
      codigoAntigo: novo.has(l.chave) ? l.vale : null,
    });
    itens[l.chave] = { ...item, chave: l.chave };
  }
  return { itens, aviso };
}

export type ResultadoBusca = { itens: ItemCotacao[]; aviso?: string; naoAchados?: string[] };

/** Campo 2: máquinas e acessórios pelo nome, no Bling (ao vivo) e na planilha Makita. Makita primeiro. */
export async function buscarItens(texto: string): Promise<ResultadoBusca> {
  await exigirVenda();
  const q = texto.trim();
  if (q.length < 2) return { itens: [] };
  const supabase = await clienteDaSessao();
  let aviso: string | undefined;
  // Nomes da Biblioteca: dizem onde vai o hífen quando o modelo foi digitado todo junto.
  const modelos = (await versoesAtivas(supabase).catch(() => [])).map((v) => v.modelo);
  const [mk, bl] = await Promise.all([
    makitaPorTexto(supabase, q).catch(() => [] as LinhaMakitaCot[]),
    blingConfigurado()
      ? produtosPorNome(q, modelos).catch((e) => { aviso = avisoDoBling(e); return [] as ProdutoBling[]; })
      : Promise.resolve([] as ProdutoBling[]),
  ]);
  // Bling dos itens Makita achados (preço de venda e saldo da loja).
  let blingMk = new Map<string, ProdutoBling>();
  if (mk.length && blingConfigurado() && !aviso) {
    try { blingMk = await produtosPorCodigo(mk.map((m) => m.codigo)); } catch (e) { aviso = avisoDoBling(e); }
  }
  // Custo da planilha Makita para os itens do Bling que são Makita.
  const mkDoBling = await makitaPorCodigo(supabase, bl.map((b) => b.codigo).filter(Boolean)).catch(() => new Map<string, LinhaMakitaCot>());
  const vistos = new Set<string>();
  const itens: ItemCotacao[] = [];
  for (const m of mk) {
    const item = montarItem({ codigo: m.codigo, nome: m.descricao, makita: m, bling: blingMk.get(m.chave) ?? null, origem: "Makita" });
    if (vistos.has(item.chave)) continue;
    vistos.add(item.chave);
    itens.push(item);
  }
  for (const b of bl) {
    const k = chaveCodigo(b.codigo);
    if (k && vistos.has(k)) continue;
    const item = montarItem({ codigo: b.codigo || String(b.id), nome: b.nome, bling: b, makita: mkDoBling.get(k) ?? null, origem: "Bling" });
    vistos.add(item.chave);
    itens.push(item);
  }
  // Máquinas e acessórios primeiro (é o que este campo procura), depois peças.
  const ordem = { "Máquina": 0, "Acessório": 1, "Peça": 2 } as const;
  itens.sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || (a.marca === b.marca ? 0 : a.marca === "Makita" ? -1 : 1));
  return { itens: itens.slice(0, 60), aviso };
}

/** Lê "código [quantidade]" por linha: "GBH 2-24 D 127V" é código; número sozinho no fim é quantidade. */
function lerLinhas(texto: string): { codigo: string; quantidade: number }[] {
  const saida: { codigo: string; quantidade: number }[] = [];
  for (const bruta of texto.split(/[\n;]+/)) {
    const l = bruta.trim().replace(/\s+/g, " ");
    if (!l) continue;
    const m = l.match(/^(.*\S)\s+(?:x\s*)?(\d{1,3})$/i);
    if (m && m[1].length >= 3 && !/\d{3}V$/i.test(l)) saida.push({ codigo: m[1], quantidade: Number(m[2]) || 1 });
    else saida.push({ codigo: l, quantidade: 1 });
  }
  return saida.slice(0, 60);
}

/** Campo 3: código(s) direto. Código antigo vira o atual pelo de/para. */
export async function itensPorCodigo(texto: string): Promise<ResultadoBusca> {
  await exigirVenda();
  const linhas = lerLinhas(texto);
  if (!linhas.length) return { itens: [] };
  const supabase = await clienteDaSessao();
  const atuais = await codigosAtuais(linhas.map((l) => l.codigo));
  const valem = linhas.map((l) => ({ ...l, vale: atuais.get(chaveDePara(l.codigo)) ?? l.codigo }));
  const codigos = [...new Set(valem.flatMap((l) => [l.vale, l.codigo]))];
  let aviso: string | undefined;
  let bling = new Map<string, ProdutoBling>();
  if (!blingConfigurado()) aviso = "Bling não configurado.";
  else {
    try { bling = await produtosPorCodigo(codigos); } catch (e) { aviso = avisoDoBling(e); }
  }
  const [makita, site] = await Promise.all([makitaPorCodigo(supabase, codigos), sitePorCodigo(supabase, codigos)]);
  const itens: ItemCotacao[] = [];
  const naoAchados: string[] = [];
  for (const l of valem) {
    const kv = chaveCodigo(l.vale), ko = chaveCodigo(l.codigo);
    const b = bling.get(kv) ?? bling.get(ko) ?? null;
    const m = makita.get(kv) ?? makita.get(ko) ?? null;
    const s = site.get(kv) ?? site.get(ko) ?? null;
    if (!b && !m && !s) { naoAchados.push(l.codigo); continue; }
    itens.push(montarItem({
      codigo: b?.codigo || m?.codigo || l.vale, bling: b, makita: m, site: s, origem: b ? "Bling" : m ? "Makita" : "site Bosch",
      codigoAntigo: kv !== ko ? l.codigo : null, quantidade: l.quantidade,
    }));
  }
  return { itens, aviso, naoAchados };
}

/** Localização no estoque da loja (Bling) dos itens da cotação. */
export async function locaisNoEstoque(ids: number[]): Promise<{ locais: Record<number, string>; aviso?: string }> {
  await exigirVenda();
  if (!blingConfigurado()) return { locais: {}, aviso: "Bling não configurado." };
  try { return { locais: await locaisPorId(ids.map(Number)) }; }
  catch (e) { return { locais: {}, aviso: avisoDoBling(e) }; }
}

// ---------------------------------------------------------------------------
// Pedaço 3 (Marcus, 22/12/2026 "OK, PODE FAZER"): cliente, pedido de venda e Kommo.
// Escreve no Bling e manda mensagem SÓ depois do Confirmar na prévia.
// ---------------------------------------------------------------------------

const erroTexto = (e: unknown) => (e instanceof Error ? e.message : "erro inesperado");

/** Itens que chegam da tela: confere o mínimo (a tela é de quem negocia o preço). */
function itensValidos(itens: unknown): ItemCotacao[] {
  if (!Array.isArray(itens)) return [];
  return itens.slice(0, 80).filter((i): i is ItemCotacao =>
    Boolean(i) && typeof i.codigo === "string" && typeof i.nome === "string" && Number.isInteger(i.quantidade) && i.quantidade >= 1 && i.quantidade <= 999,
  );
}
const clienteValido = (c: unknown): ClienteCotacao | null => {
  const x = c as ClienteCotacao | null;
  return x && Number.isSafeInteger(x.blingId) && x.blingId > 0 && typeof x.nome === "string" ? { blingId: x.blingId, nome: x.nome.slice(0, 120), celular: String(x.celular ?? "").replace(/\D/g, "") } : null;
};

export async function procurarClientes(termo: string): Promise<{ clientes: ClienteCotacao[]; aviso?: string }> {
  await exigirVenda();
  if (termo.trim().length < 3) return { clientes: [] };
  if (!blingConfigurado()) return { clientes: [], aviso: "Bling não configurado." };
  try { return { clientes: await buscarClientes(termo.trim().slice(0, 80)) }; }
  catch (e) { return { clientes: [], aviso: avisoDoBling(e) }; }
}

export async function cadastrarCliente(nome: string, celular: string): Promise<{ cliente?: ClienteCotacao; achados?: ClienteCotacao[]; aviso?: string }> {
  await exigirVenda();
  if (!blingConfigurado()) return { aviso: "Bling não configurado." };
  try { return await cadastrarRapido(String(nome ?? "").slice(0, 120), String(celular ?? "").slice(0, 30)); }
  catch (e) { return { aviso: e instanceof Error ? e.message : avisoDoBling(e) }; }
}

export type PreviaPedido = { bloqueios: string[]; avisos: string[]; linhas: number; vendedor: string; cliente: string };

export async function previaPedido(itensBrutos: unknown, clienteBruto: unknown, vendedor: number): Promise<PreviaPedido> {
  await exigirVenda();
  const itens = itensValidos(itensBrutos);
  const cliente = clienteValido(clienteBruto);
  const v = VENDEDORES_BLING.find((x) => x.id === Number(vendedor)) ?? null;
  const bloqueios = bloqueiosPedido(itens, cliente, v?.id ?? null);
  if (!blingConfigurado()) bloqueios.push("Bling não configurado.");
  const reservas = await carregarReservas().catch(() => null);
  const avisos = reservas ? itens.map((i) => avisoReserva(i.nome, i.quantidade, i.saldoBling, reservas[chaveCodigo(i.codigo)])).filter(Boolean) : ["Não consegui conferir as sacolas agora."];
  return { bloqueios, avisos, linhas: itens.length, vendedor: v?.nome ?? "", cliente: cliente ? `${cliente.nome} (${cliente.blingId})` : "" };
}

/** Confirmar na prévia: grava o pedido de venda (Em aberto). Repetir não duplica (procura pelo código). */
export async function lancarPedido(itensBrutos: unknown, clienteBruto: unknown, vendedor: number, codigo: string): Promise<ResultadoPedido> {
  const eu = await exigirVenda();
  if (!CODIGO_COTACAO.test(codigo)) return { ok: false, erro: "Código da cotação inválido. Recarregue a página." };
  const itens = itensValidos(itensBrutos);
  const cliente = clienteValido(clienteBruto);
  const v = VENDEDORES_BLING.find((x) => x.id === Number(vendedor))?.id ?? null;
  const b = bloqueiosPedido(itens, cliente, v);
  if (b.length) return { ok: false, erro: b.join(" ") };
  if (!blingConfigurado()) return { ok: false, erro: "Bling não configurado." };
  try {
    const ja = await pedidoDaVenda(codigo);
    if (ja) return { ok: true, ...ja, jaExistia: true };
    const r = await gravarPedido(corpoPedidoVenda(itens, cliente!, v!, codigo, new Date()), codigo);
    if (r.ok) await fecharVendaComPedido(codigo, r, eu.id);
    return r;
  }
  catch (e) { return { ok: false, erro: avisoDoBling(e) }; }
}

export type PreviaKommo = { texto: string; quando: string; para: string; celular: string; bloqueio: string | null };

/** Prévia do envio: o texto exato e para quem vai. Nada é enviado aqui. */
export async function previaKommo(itensBrutos: unknown, clienteBruto: unknown): Promise<PreviaKommo> {
  await exigirVenda();
  const itens = itensValidos(itensBrutos);
  const cliente = clienteValido(clienteBruto);
  const quando = new Date().toISOString();
  const texto = itens.length ? textoWhatsApp(itens, new Date(quando), cliente?.nome ?? null, await carregarReservas().catch(() => ({}))) : "";
  const cel = cliente ? celularValido(cliente.celular) : null;
  let bloqueio: string | null = null;
  if (!cliente) bloqueio = "Escolha ou cadastre o cliente.";
  else if (!itens.length) bloqueio = "A cotação está vazia.";
  else if (!cel) bloqueio = "O cadastro do cliente no Bling não tem celular válido.";
  else if (!kommoConfigurado()) bloqueio = "Kommo não configurado neste endereço do sistema.";
  else if ((await listaExcecao()).has(cliente.blingId)) bloqueio = "Cliente da LISTA DE EXCEÇÃO: não recebe por WhatsApp (só e-mail). Nada será enviado.";
  return { texto, quando, para: cliente?.nome ?? "", celular: cel ?? "", bloqueio };
}

export type ResultadoKommo = { ok: boolean; passos: Passo[]; linkLead?: string };

/** O toque de enviar: refaz o texto, confere que é o mesmo da prévia e manda pelo Kommo. */
export async function enviarKommo(itensBrutos: unknown, clienteBruto: unknown, codigo: string, quando: string, textoVisto: string, reenviar: boolean): Promise<ResultadoKommo> {
  await exigirVenda();
  const falha = (nome: string, detalhe: string): ResultadoKommo => ({ ok: false, passos: [{ nome, ok: false, detalhe }] });
  if (!CODIGO_COTACAO.test(codigo)) return falha("Cotação", "Código da cotação inválido. Recarregue a página.");
  const p = await previaKommo(itensBrutos, clienteBruto);
  if (p.bloqueio) return falha("Prévia", p.bloqueio);
  const itens = itensValidos(itensBrutos);
  const cliente = clienteValido(clienteBruto)!;
  const data = new Date(quando);
  if (Number.isNaN(data.getTime()) || Math.abs(Date.now() - data.getTime()) > 30 * 60_000) return falha("Prévia", "A prévia é velha: abra de novo.");
  const texto = textoWhatsApp(itens, data, cliente.nome, await carregarReservas().catch(() => ({})));
  if (texto !== textoVisto) return falha("Prévia", "A cotação mudou depois da prévia: abra a prévia de novo. Nada enviado.");
  let contato;
  try { contato = await contatoParaEnvio(p.celular, cliente.nome); }
  catch (e) { return falha("Contato no Kommo", erroTexto(e)); }
  if (!contato.contatoId) return falha("Contato no Kommo", contato.motivo ?? "Contato não achado.");
  const passos: Passo[] = [{ nome: "Contato no Kommo", ok: true, detalhe: contato.detalhe }];
  const r = await enviarCotacaoPeloKommo(pedidoKommo, { codigo, contatoKommoId: contato.contatoId, mensagem: texto, reenviar });
  return { ok: r.ok, passos: [...passos, ...r.passos], linkLead: r.leadId ? linkLeadKommo(r.leadId) : undefined };
}
