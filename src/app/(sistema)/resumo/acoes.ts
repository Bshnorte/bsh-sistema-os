"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { relerSeAntiga, relerUmaOs, SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { ehGarantiaFabrica, nomeVendedorBling, semAcentoMaiusculo } from "@/lib/os-para-bling";
import { primeiraLinhaTexto } from "@/lib/mensagens-cliente";
import { ACESSORIOS, CATEGORIAS_FOTO, TIPOS_ATENDIMENTO, dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import {
  alocarPagamentos, desdeQuando, diasNaSituacao, faixaDe, lerLimites, LIMITES_INICIAIS, situacaoDoPainel,
  linhaLiberado, taxaNoBling, valorDaOs, type Chance, type Faixa, type Mudanca,
} from "@/lib/painel";
import { filaDaSituacao, escreveObs, lerRegras } from "@/lib/oficina";
import { gravarObs } from "@/lib/revisao-ia-servidor";
import { chanceDaOs } from "../painel/dados";

// Resumo da OS (gestor, 13/12/2026): tudo da OS numa tela só, por cima da página, em
// qualquer situação. Ênfase na OS (cliente só nome e celular). Só leitura, menos a
// liberação da remontagem sem pagamento (25/12/2026), que escreve nas observações internas.

export type LinhaEntrada = { rotulo: string; valor: string; fonte: "Bling" | "Sistema" };
export type ItemResumo = { tipo: "peca" | "servico"; codigo: string | null; nome: string | null; quantidade: number; valor_unitario: number; desconto: number };
export type PassoAndamento = { quando: string; texto: string; fonte: "Bling" | "Sistema" };
export type Resumo =
  | {
      tipo: "ok";
      blingId: number;
      numero: string;
      situacao: string;
      aberta: boolean;
      /** Quando o sistema leu esta OS do Bling pela última vez, já em texto (hora de Manaus). */
      lido: { texto: string; antiga: boolean; segundos: number } | null;
      maquina: string;
      cliente: { id: string | null; nome: string; celular: string | null };
      dados: {
        entrada: string | null; dias: number | null; uteis: boolean; estimado: boolean; faixa: Faixa; prevista: string | null;
        conclusao: string | null; vendedor: string | null; total: number | null; pago: number; falta: number | null;
        conferir: boolean; grupo: string[]; chance: Chance | null;
      };
      /** Recusada, em Montar equipamento, sem a taxa no Bling: o vendedor pode liberar a remontagem. */
      liberarRemontagem: boolean;
      sistema: { codigo: string } | null;
      entrada: LinhaEntrada[];
      itens: ItemResumo[];
      desconto: string | null;
      obs: { os: string; internas: string; tecnico: string };
      fotos: { url: string; categoria: string }[];
      andamento: PassoAndamento[];
    }
  | { tipo: "erro"; mensagem: string };

const dataOk = (d: string | null | undefined) => (d && !d.startsWith("0000") ? d : null);
const sim = (b: boolean | null | undefined) => (b == null ? "—" : b ? "sim" : "não");
const celularBr = (c: string | null | undefined) => {
  const d = String(c ?? "").replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d || null;
};
const horaManaus = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** "Atualizada do Bling às 20:35 (há 3 min)"; antiga = mais de 1 hora. */
function textoLido(iso: string | null): { texto: string; antiga: boolean; segundos: number } | null {
  if (!iso) return null;
  const quando = new Date(iso);
  const min = Math.max(0, Math.round((Date.now() - quando.getTime()) / 60_000));
  const dia = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" });
  const hora = quando.toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });
  const ha = min < 1 ? "agora" : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} dia(s)`;
  const quandoTxt = dia(quando) === dia(new Date()) ? `às ${hora}` : `em ${dia(quando)} às ${hora}`;
  const segundos = Math.max(0, Math.round((Date.now() - quando.getTime()) / 1000));
  return { texto: `Atualizada do Bling ${quandoTxt} (${ha})`, antiga: min > 60, segundos };
}

type LinhaOs = {
  bling_id: number; numero: string; data: string | null; data_conclusao: string | null; data_prevista: string | null;
  situacao_id: number | null; situacao_nome: string | null; equipamento: string | null; numero_serie: string | null;
  problema: string | null; observacoes: string | null; observacoes_internas: string | null; observacoes_servico: string | null;
  total: number | string | null; cliente_id: string | null; lido_em: string | null; vendedor: number | string | null; categoria: number | string | null; contato: string | null;
  desconto: { valor?: number; unidade?: string } | null;
  servicos: { nome?: string; codigo?: string; quantidade?: number; valor?: number | null }[] | null;
  pecas: { nome?: string; codigo?: string; quantidade?: number; valor?: number | null }[] | null;
};

export async function lerResumo(blingId: number): Promise<Resumo> {
  const eu = await usuarioAtual();
  if (!Number.isSafeInteger(blingId)) return { tipo: "erro", mensagem: "OS inválida." };
  const admin = clienteAdmin();
  const sessao = await clienteDaSessao();

  const { data: os, error } = (await admin
    .from("os_bling")
    .select(
      "bling_id, numero, data, data_conclusao, data_prevista, situacao_id, situacao_nome, equipamento, numero_serie, problema, observacoes, observacoes_internas, observacoes_servico, total, cliente_id, lido_em, servicos, pecas, vendedor:bruto->vendedor->id, categoria:bruto->categoria->id, contato:bruto->contato->>nome, desconto:bruto->desconto",
    )
    .eq("bling_id", blingId)
    .maybeSingle()) as unknown as { data: LinhaOs | null; error: unknown };
  if (error || !os) return { tipo: "erro", mensagem: "Não achei esta OS na cópia do Bling. Ela aparece aqui em até 5 minutos depois de lançada." };

  const aberta = !SITUACOES_FINAIS.includes(Number(os.situacao_id));
  const vend = os.vendedor == null || os.vendedor === "" || Number(os.vendedor) === 0 ? null : Number(os.vendedor);

  // Tudo o que não depende de outra leitura vai junto.
  const [hist, params, vendedor, itens, etiquetas, cliente, ordem] = await Promise.all([
    admin.from("os_bling_situacoes").select("situacao_anterior_nome, situacao_nome, visto_em, origem").eq("bling_id", blingId).order("visto_em"),
    admin.from("parametros_loja").select("chave, valor").in("chave", ["painel_limites", "feriados"]),
    vend == null ? Promise.resolve({ data: null }) : admin.from("vendedores_bling").select("nome").eq("codigo", vend).maybeSingle(),
    admin.from("os_bling_itens").select("tipo, codigo, nome, quantidade, valor_unitario, desconto").eq("os_bling_id", blingId).order("tipo", { ascending: false }).order("ordem"),
    admin.from("etiquetas_impressas").select("usuario_nome, criado_em, estado").eq("bling_id", blingId).order("criado_em"),
    os.cliente_id ? sessao.from("clientes").select("id, nome, celular").eq("id", os.cliente_id).maybeSingle() : Promise.resolve({ data: null }),
    sessao
      .from("ordens_servico")
      .select(
        "id, codigo, tipo_atendimento, os_anterior_numero, retorno_dentro_prazo, mau_uso, garantia_fabricante, garantia_linha, garantia_data_compra, garantia_extensao, defeitos_rapidos, defeito_relatado, condicao, condicao_obs, acessorios, acessorios_nenhum, acessorios_obs, pedidos_cliente, prazo_cliente, servico_descricao, valor_servico, taxa_analise, taxa_isenta_motivo, taxa_dispensada, taxa_dispensa_motivo, nota_fiscal, aberta_em, criado_em, aberta_por, maquinas(marca, modelo, tipo, tensao, numero_serie, sem_serie)",
      )
      .eq("bling_os_id", blingId)
      .maybeSingle(),
  ]);

  // ── Dados da OS: tempo na situação, pagamento, chance ──
  const historico = ((hist.data ?? []) as (Mudanca & { situacao_anterior_nome: string | null })[]);
  const p = new Map((params.data ?? []).map((x) => [x.chave as string, x.valor as unknown]));
  const limites = params.error ? LIMITES_INICIAIS : lerLimites(p.get("painel_limites"));
  const feriados = new Set(Array.isArray(p.get("feriados")) ? (p.get("feriados") as string[]).map(String) : []);
  const sit = situacaoDoPainel(os.situacao_nome);
  const limite = aberta && sit.limite ? limites[sit.limite] : null;
  const quando = aberta ? desdeQuando(os, historico) : { desde: null, estimado: false };
  const dias = aberta ? diasNaSituacao(quando.desde, limite, hojeManaus(), feriados) : null;

  const valor = valorDaOs(os.total);
  const citadas = [...new Set([...String(os.observacoes_internas ?? "").matchAll(/\bOS\s*[-:.#nº°]*\s*(\d{4,6})\b/gi)].map((m) => m[1]))].filter((n) => n !== os.numero);
  const { data: outras } = citadas.length
    ? await admin.from("os_bling").select("numero, total").in("numero", citadas)
    : { data: [] as { numero: string; total: number | string | null }[] };
  const pg = alocarPagamentos(
    [{ numero: os.numero, valor, obs: os.observacoes_internas }],
    new Map((outras ?? []).map((o) => [o.numero, valorDaOs(o.total) ?? 0])),
  ).get(os.numero);
  const garantia = ehGarantiaFabrica({ categoria: os.categoria, obsInternas: os.observacoes_internas, tipoSistema: (ordem.data as { tipo_atendimento?: string } | null)?.tipo_atendimento ?? null });
  const chance = aberta && !garantia && sit.grupo === "negociacao" ? await chanceDaOs({ valor, equipamento: os.equipamento, cliente: os.cliente_id }) : null;

  // ── Entrada da máquina ──
  const entrada: LinhaEntrada[] = [];
  const B = (rotulo: string, v: string | null | undefined) => { if (v && v.trim()) entrada.push({ rotulo, valor: v.trim(), fonte: "Bling" }); };
  const S = (rotulo: string, v: string | null | undefined) => { if (v && v.trim()) entrada.push({ rotulo, valor: v.trim(), fonte: "Sistema" }); };
  const o = ordem.data as (Record<string, unknown> & { id: string; codigo: string; maquinas: Record<string, unknown> | null }) | null;
  B("Data de entrada", os.data ? dataCurta(os.data) : null);
  let fotos: { url: string; categoria: string }[] = [];
  if (o) {
    const [quem, listaFotos] = await Promise.all([
      o.aberta_por ? sessao.from("usuarios").select("nome").eq("id", o.aberta_por as string).maybeSingle() : Promise.resolve({ data: null }),
      sessao.from("fotos").select("caminho, categoria").eq("ordem_id", o.id).order("criado_em"),
    ]);
    const m = o.maquinas;
    S("Atendimento", `${o.codigo}${quem.data?.nome ? ` · aberto por ${quem.data.nome}` : ""}${o.aberta_em ? ` em ${horaManaus(o.aberta_em as string)}` : ""}`);
    S("Tipo de atendimento", TIPOS_ATENDIMENTO.find((t) => t.valor === o.tipo_atendimento)?.rotulo ?? String(o.tipo_atendimento ?? ""));
    if (m) {
      S("Máquina", [m.tipo, m.marca, m.modelo].filter(Boolean).join(" "));
      S("Tensão", m.tensao as string | null);
      S("Número de série", m.sem_serie ? "sem número de série" : (m.numero_serie as string | null));
    }
    const defeitos = [...((o.defeitos_rapidos as string[] | null) ?? []), (o.defeito_relatado as string | null) ?? ""].filter((x) => x.trim());
    // O Bling manda (Marcus: os dois sempre iguais). Defeito corrigido lá depois da entrada aparece
    // aqui, e o que foi anotado no balcão fica como histórico. 1ª linha = defeito (montarCorpoOs).
    const defeitoBling = primeiraLinhaTexto(os.problema);
    const anotado = [((o.defeitos_rapidos as string[] | null) ?? []).join(", "), (o.defeito_relatado as string | null) ?? ""].filter((x) => x.trim()).join(". ");
    if (defeitoBling && semAcentoMaiusculo(defeitoBling) !== semAcentoMaiusculo(anotado)) {
      B("Defeito relatado", defeitoBling);
      S("Defeito anotado na entrada", defeitos.join(" · "));
    } else {
      S("Defeito relatado", defeitos.join(" · "));
    }
    S("Pedidos do cliente", o.pedidos_cliente as string | null);
    const acess = ((o.acessorios as { item: string; quantidade?: number }[] | null) ?? []).map((a) => {
      const r = ACESSORIOS.find((x) => x.valor === a.item)?.rotulo ?? a.item;
      return a.quantidade && a.quantidade > 1 ? `${r} (${a.quantidade})` : r;
    });
    S("Acessórios", o.acessorios_nenhum ? "nenhum" : [acess.join(", "), (o.acessorios_obs as string | null) ?? ""].filter(Boolean).join(" · "));
    S("Condição", [((o.condicao as string[] | null) ?? []).join(" · "), (o.condicao_obs as string | null) ?? ""].filter(Boolean).join(" · "));
    S("Serviço da entrada", [o.servico_descricao as string | null, o.valor_servico != null ? reais(Number(o.valor_servico)) : null].filter(Boolean).join(" · "));
    S(
      "Taxa de análise",
      o.taxa_dispensada
        ? `dispensada${o.taxa_dispensa_motivo ? `: ${o.taxa_dispensa_motivo}` : ""}`
        : o.taxa_isenta_motivo
          ? `isenta: ${o.taxa_isenta_motivo}`
          : o.taxa_analise != null ? reais(Number(o.taxa_analise)) : null,
    );
    if (o.tipo_atendimento === "retorno") {
      S("Retorno de serviço", `OS anterior ${o.os_anterior_numero ?? "—"} · dentro do prazo: ${sim(o.retorno_dentro_prazo as boolean | null)} · mau uso: ${o.mau_uso === true ? "visível na entrada" : o.mau_uso === false ? "técnico avalia (garantia em análise)" : "—"}`);
    }
    if (o.garantia_fabricante) {
      S(
        "Garantia de fábrica",
        `${o.garantia_fabricante === "bosch" ? "Bosch" : "Makita"}${o.garantia_linha ? ` (${o.garantia_linha})` : ""}${o.garantia_data_compra ? ` · compra em ${dataCurta(o.garantia_data_compra as string)}` : ""}${o.garantia_extensao ? " · com extensão" : ""}`,
      );
    }
    S("Nota fiscal da máquina", o.nota_fiscal as string | null);
    S("Prazo pedido pelo cliente", o.prazo_cliente ? dataCurta(o.prazo_cliente as string) : null);
    const caminhos = (listaFotos.data ?? []).map((f) => f.caminho as string);
    const { data: assinadas } = caminhos.length ? await sessao.storage.from("fotos-os").createSignedUrls(caminhos, 3600) : { data: [] };
    fotos = (listaFotos.data ?? [])
      .map((f, i) => ({ url: assinadas?.[i]?.signedUrl ?? "", categoria: CATEGORIAS_FOTO[f.categoria as string] ?? String(f.categoria ?? "") }))
      .filter((f) => f.url);
  } else {
    B("Equipamento", os.equipamento);
    B("Número de série", os.numero_serie);
    B("Defeito relatado", os.problema);
  }
  B("Data prevista", dataOk(os.data_prevista) ? dataCurta(os.data_prevista) : null);
  B("Data de conclusão", dataOk(os.data_conclusao) ? dataCurta(os.data_conclusao) : null);

  // ── Peças e serviço (cópia por linha; sem ela, o que veio junto da OS) ──
  let lista: ItemResumo[] = (itens.data ?? []).map((i) => ({
    tipo: i.tipo as "peca" | "servico", codigo: i.codigo, nome: i.nome, quantidade: Number(i.quantidade ?? 0),
    valor_unitario: Number(i.valor_unitario ?? 0), desconto: Number(i.desconto ?? 0),
  }));
  if (!lista.length) {
    const de = (tipo: "peca" | "servico", l: LinhaOs["pecas"]) =>
      (l ?? []).map((i) => {
        const q = Number(i.quantidade ?? 1) || 1;
        return { tipo, codigo: i.codigo || null, nome: i.nome || null, quantidade: q, valor_unitario: i.valor == null ? 0 : Number(i.valor) / q, desconto: 0 };
      });
    lista = [...de("servico", os.servicos), ...de("peca", os.pecas)];
  }
  const d = os.desconto;
  const desconto = d?.valor ? (d.unidade === "PERCENTUAL" || d.unidade === "%" ? `${d.valor}%` : reais(Number(d.valor))) : null;

  // ── Andamento: mudanças de situação vistas pelo sistema + o que o sistema fez ──
  const andamento: (PassoAndamento & { ordem: string })[] = [];
  if (os.data) andamento.push({ ordem: os.data.slice(0, 10), quando: dataCurta(os.data), texto: "OS lançada no Bling (data de entrada)", fonte: "Bling" });
  if (o?.aberta_em) andamento.push({ ordem: String(o.aberta_em), quando: horaManaus(o.aberta_em as string), texto: `Atendimento ${o.codigo} aberto no balcão`, fonte: "Sistema" });
  for (const h of historico) {
    const texto =
      h.origem === "inicio_registro" ? `Já estava em "${h.situacao_nome ?? "—"}" quando o registro de situações começou`
        : h.origem === "nova" ? `Entrou em "${h.situacao_nome ?? "—"}"`
          : `Passou de "${h.situacao_anterior_nome ?? "—"}" para "${h.situacao_nome ?? "—"}"`;
    andamento.push({ ordem: h.visto_em, quando: horaManaus(h.visto_em), texto, fonte: "Sistema" });
  }
  if (dataOk(os.data_conclusao) && !historico.some((h) => /conclu/i.test(String(h.situacao_nome ?? "")))) {
    andamento.push({ ordem: os.data_conclusao!.slice(0, 10), quando: dataCurta(os.data_conclusao), texto: "Serviço concluído (data de conclusão)", fonte: "Bling" });
  }
  const ESTADO: Record<string, string> = { enviando: "enviando", na_fila: "na fila", impressa: "impressa", falhou: "falhou", sem_conexao: "impressora sem conexão" };
  for (const e of etiquetas.data ?? []) {
    andamento.push({ ordem: e.criado_em, quando: horaManaus(e.criado_em), texto: `Etiqueta reimpressa por ${e.usuario_nome} (${ESTADO[e.estado] ?? e.estado})`, fonte: "Sistema" });
  }
  andamento.sort((a, b) => a.ordem.localeCompare(b.ordem));

  const c = cliente.data as { id: string; nome: string; celular: string } | null;
  return {
    tipo: "ok",
    blingId: os.bling_id,
    numero: os.numero,
    situacao: os.situacao_nome ?? "—",
    liberarRemontagem: eu.perfil !== "pcp" && filaDaSituacao(os.situacao_nome ?? "") === "remontar" && !taxaNoBling(os.observacoes_internas),
    aberta,
    lido: textoLido(os.lido_em),
    maquina: String(os.equipamento ?? "").split(/\r?\n/)[0] || "—",
    cliente: { id: c?.id ?? null, nome: c?.nome || os.contato || "Cliente não ligado", celular: celularBr(c?.celular) },
    dados: {
      entrada: os.data ? os.data.slice(0, 10) : null,
      dias,
      uteis: Boolean(limite?.uteis),
      estimado: quando.estimado,
      faixa: faixaDe(dias, limite),
      prevista: dataOk(os.data_prevista),
      conclusao: dataOk(os.data_conclusao),
      vendedor: (vendedor.data as { nome: string } | null)?.nome ?? nomeVendedorBling(vend) ?? (vend != null ? `código ${vend}` : null),
      total: os.total == null ? null : Number(os.total),
      pago: pg?.pago ?? 0,
      falta: pg?.falta ?? valor,
      conferir: garantia ? false : pg?.conferir ?? false,
      grupo: pg?.grupo ?? [],
      chance,
    },
    sistema: o ? { codigo: o.codigo } : null,
    entrada,
    itens: lista,
    desconto,
    obs: { os: os.observacoes ?? "", internas: os.observacoes_internas ?? "", tecnico: os.observacoes_servico ?? "" },
    fotos,
    andamento: andamento.map((a) => ({ quando: a.quando, texto: a.texto, fonte: a.fonte })),
  };
}

/**
 * Botão "Reler do Bling" no Resumo (gestor, 15/12/2026): traz a OS inteira de novo do
 * Bling agora (1 pedido, só leitura) e devolve o Resumo atualizado.
 */
export async function relerResumo(blingId: number): Promise<Resumo> {
  await usuarioAtual();
  if (!Number.isSafeInteger(blingId)) return { tipo: "erro", mensagem: "OS inválida." };
  try {
    const achou = await relerUmaOs(blingId);
    if (!achou) return { tipo: "erro", mensagem: "O Bling não encontrou esta OS (pode ter sido excluída)." };
  } catch (e) {
    return { tipo: "erro", mensagem: `Não consegui reler do Bling: ${mensagemErroBling(e)}` };
  }
  return lerResumo(blingId);
}

/**
 * Ao abrir o Resumo (gestor, 15/12/2026): a tela mostra a cópia na hora e chama esta
 * função em seguida. Relê do Bling se a última leitura tem mais de 1 minuto. Se o Bling
 * falhar, devolve a cópia com um aviso discreto.
 */
export async function atualizarResumoAoAbrir(blingId: number): Promise<{ resumo: Resumo; aviso: string | null }> {
  await usuarioAtual();
  if (!Number.isSafeInteger(blingId)) return { resumo: { tipo: "erro", mensagem: "OS inválida." }, aviso: null };
  const r = await relerSeAntiga(blingId);
  return { resumo: await lerResumo(blingId), aviso: r.erro ? `Não consegui atualizar do Bling agora: ${r.erro} Mostrando a última cópia.` : null };
}

/**
 * O vendedor (ou o gestor) libera a remontagem mesmo sem o pagamento da taxa (gestor, 25/12/2026): escreve
 * "LIBERADO SEM PAGAMENTO POR nome" nas observações internas da OS no Bling. Só escreve sozinho com
 * parametros_loja.oficina.bling_obs = ["remontar"], depois do teste controlado; até lá devolve o texto para copiar.
 */
export async function liberarRemontagem(blingId: number, naRetirada: boolean): Promise<{ erro?: string; copiar?: string; resumo?: Resumo }> {
  const eu = await usuarioAtual();
  if (eu.perfil === "pcp") return { erro: "Só o vendedor ou o gestor libera sem pagamento." };
  if (!Number.isSafeInteger(blingId)) return { erro: "OS inválida." };
  const admin = clienteAdmin();
  const [{ data: os }, { data: par }] = await Promise.all([
    admin.from("os_bling").select("numero, situacao_nome, observacoes_internas").eq("bling_id", blingId).maybeSingle(),
    admin.from("parametros_loja").select("valor").eq("chave", "oficina").maybeSingle(),
  ]);
  if (!os || filaDaSituacao(String(os.situacao_nome ?? "")) !== "remontar") return { erro: "Esta OS não está mais em Montar equipamento. Releia do Bling." };
  if (taxaNoBling(os.observacoes_internas)) return { resumo: await lerResumo(blingId) };
  const linha = linhaLiberado(eu.nome, new Date().toLocaleDateString("pt-BR", { timeZone: "America/Manaus" }), Boolean(naRetirada));
  if (!escreveObs(lerRegras(par?.valor), "remontar", String(os.numero))) return { copiar: linha };
  const erro = await gravarObs(blingId, (a) => (a.includes("LIBERADO SEM PAGAMENTO") ? a : a.trim() ? `${a.replace(/\s+$/, "")}\n${linha}` : linha), "LIBERADO SEM PAGAMENTO");
  if (erro) return { erro: `Não tive a confirmação do Bling (${erro}). Confira as observações internas da OS.` };
  await relerUmaOs(blingId).catch(() => false);
  return { resumo: await lerResumo(blingId) };
}
