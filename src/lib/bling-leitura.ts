import "server-only";
import { cache } from "react";
import { blingGet, clienteAdmin, ErroBling } from "@/lib/bling";

// Leituras do Bling usadas nas telas (só GET). O resultado é copiado
// para as tabelas servicos_bling, contatos_bling e os_bling pela chave
// secreta; as telas leem dessas cópias.

type Lista<T> = { data?: T[] };
const pausa = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const so = (s?: string | null) => (s ?? "").replace(/\D/g, "");
/** O Bling devolve "0000-00-00" para data vazia. */
const data = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) && !s.startsWith("0000") ? s.slice(0, 10) : null);

// ---------------- contatos ----------------

export type ContatoApi = {
  id: number;
  nome?: string;
  fantasia?: string;
  tipo?: string;
  numeroDocumento?: string;
  celular?: string;
  telefone?: string;
  situacao?: string;
};

export type ContatoBling = {
  bling_id: number;
  nome: string;
  fantasia: string;
  documento: string;
  celular: string;
  telefone: string;
};

export function paraLinha(c: ContatoApi) {
  return {
    bling_id: c.id,
    nome: (c.nome || c.fantasia || "(sem nome)").trim(),
    tipo: c.tipo ?? null,
    documento: so(c.numeroDocumento) || null,
    celular: c.celular || null,
    telefone: c.telefone || null,
    lido_em: new Date().toISOString(),
  };
}

/** Minúsculo, sem acento e sem espaço sobrando (como normalizar_texto no banco). */
export function normalizar(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Busca no Bling. Conferido em 07/12/2026: `pesquisa` acha pelo começo do
 * nome (nome + sobrenome junto não acha); telefone só pelo parâmetro
 * `telefone`, com os dígitos completos. Com mais de uma palavra, pede ao
 * Bling pela primeira e filtra aqui por TODAS as palavras, em qualquer
 * parte do nome, sem acento e sem maiúscula.
 */
export async function buscarContatosBling(termo: string): Promise<ContatoBling[]> {
  const digitos = so(termo);
  const porTelefone = digitos.length >= 10 && digitos.length === termo.replace(/[\s().+-]/g, "").length;
  const palavras = normalizar(termo).split(" ").filter((w) => w.length >= 2);
  let lista: ContatoApi[] = [];
  if (porTelefone) {
    lista = (await blingGet<Lista<ContatoApi>>("/contatos", { telefone: digitos, limite: 20, pagina: 1 })).data ?? [];
  } else if (palavras.length > 1) {
    for (let pagina = 1; pagina <= 3; pagina++) {
      const parte = (await blingGet<Lista<ContatoApi>>("/contatos", { pesquisa: palavras[0], limite: 100, pagina })).data ?? [];
      lista.push(...parte);
      if (parte.length < 100) break;
      await pausa();
    }
    lista = lista.filter((c) => {
      const nome = normalizar(`${c.nome ?? ""} ${c.fantasia ?? ""}`);
      return palavras.every((w) => nome.includes(w));
    });
  } else {
    lista = (await blingGet<Lista<ContatoApi>>("/contatos", { pesquisa: termo.trim(), limite: 20, pagina: 1 })).data ?? [];
  }
  lista = lista.filter((c) => c.situacao !== "E").slice(0, 20); // E = excluído
  if (lista.length) {
    const { error } = await clienteAdmin().from("contatos_bling").upsert(lista.map(paraLinha));
    if (error) throw new ErroBling("BANCO", "Não consegui guardar a busca do Bling.");
  }
  return lista.map((c) => ({
    bling_id: c.id,
    nome: (c.nome || c.fantasia || "(sem nome)").trim(),
    fantasia: c.fantasia ?? "",
    documento: so(c.numeroDocumento),
    celular: c.celular ?? "",
    telefone: c.telefone ?? "",
  }));
}

export type OsBlingAchada = { bling_id: number; numero: string; situacao: string; contato: ContatoBling | null };

/**
 * Procura uma OS do Bling pelo número (só leitura). Confere o número aqui,
 * porque o filtro `numero` da lista de OS ainda não foi conferido no Bling real.
 */
export async function buscarOsBlingPorNumero(numero: string): Promise<OsBlingAchada[]> {
  const alvo = so(numero).replace(/^0+/, "");
  if (!alvo) return [];
  const lista = (await blingGet<Lista<OsLista & { contato?: { id?: number } }>>("/ordens/servico", { numero: alvo, limite: 100, pagina: 1 })).data ?? [];
  const achadas = lista.filter((o) => so(String(o.numero ?? "")).replace(/^0+/, "") === alvo).slice(0, 3);
  const r: OsBlingAchada[] = [];
  for (const o of achadas) {
    let contatoId = o.contato?.id;
    if (!contatoId) {
      await pausa();
      contatoId = (await blingGet<{ data?: OsDetalhe }>(`/ordens/servico/${o.id}`)).data?.contato?.id;
    }
    let contato: ContatoBling | null = null;
    if (contatoId) {
      await pausa();
      const c = (await blingGet<{ data?: ContatoApi }>(`/contatos/${contatoId}`)).data;
      if (c) {
        const { error } = await clienteAdmin().from("contatos_bling").upsert([paraLinha(c)]);
        if (error) throw new ErroBling("BANCO", "Não consegui guardar a busca do Bling.");
        contato = {
          bling_id: c.id, nome: (c.nome || c.fantasia || "(sem nome)").trim(), fantasia: c.fantasia ?? "",
          documento: so(c.numeroDocumento), celular: c.celular ?? "", telefone: c.telefone ?? "",
        };
      }
    }
    r.push({ bling_id: o.id, numero: String(o.numero ?? ""), situacao: o.situacao?.nome ?? "", contato });
  }
  return r;
}

// ---------------- serviços ----------------

type ProdutoApi = { id: number; nome?: string; codigo?: string; preco?: number; situacao?: string; tipo?: string };

/** Copia todos os serviços (produtos tipo S) do Bling. Devolve quantos. */
export async function sincronizarServicos(): Promise<number> {
  const todos: ProdutoApi[] = [];
  for (let pagina = 1; pagina <= 30; pagina++) {
    const r = await blingGet<Lista<ProdutoApi>>("/produtos", { tipo: "S", limite: 100, pagina });
    const parte = r.data ?? [];
    todos.push(...parte);
    if (parte.length < 100) break;
    await pausa();
  }
  const servicos = todos.filter((p) => !p.tipo || p.tipo === "S");
  const agora = new Date().toISOString();
  const admin = clienteAdmin();
  if (servicos.length) {
    const { error } = await admin.from("servicos_bling").upsert(
      servicos.map((p) => ({
        bling_id: p.id,
        codigo: p.codigo || null,
        nome: (p.nome || `Serviço ${p.id}`).trim(),
        preco: Number(p.preco ?? 0),
        ativo: p.situacao === undefined || p.situacao === "A",
        atualizado_em: agora,
      })),
    );
    if (error) throw new ErroBling("BANCO", "Não consegui guardar os serviços do Bling.");
  }
  // O que sumiu do Bling fica inativo (não apaga: pode estar em OS antiga).
  await admin.from("servicos_bling").update({ ativo: false, atualizado_em: agora }).lt("atualizado_em", agora);
  return servicos.length;
}

/** Atualiza a cópia dos serviços se ela tiver mais de 12 horas (ou estiver vazia). */
/** Uma conferência por página, mesmo quando várias partes da tela pedem. */
export const servicosEmDia = cache(async (): Promise<void> => {
  const { data: linha } = await clienteAdmin()
    .from("servicos_bling")
    .select("atualizado_em")
    .order("atualizado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  const velho = !linha || Date.now() - new Date(linha.atualizado_em).getTime() > 12 * 3600 * 1000;
  if (velho) await sincronizarServicos();
});

// ---------------- OS do contato ----------------

type OsLista = { id: number; numero?: string | number; data?: string; situacao?: { id?: number; nome?: string } };
type ItemApi = { produto?: { id?: number; nome?: string; codigo?: string }; quantidade?: number; horas?: number; valorUnitario?: number; valorTotal?: number };
type OsDetalhe = OsLista & {
  dataConclusao?: string;
  equipamento?: string;
  numeroSerieEquipamento?: string;
  descricaoProblema?: string;
  observacoesServico?: string;
  total?: number;
  contato?: { id?: number };
  servicos?: ItemApi[];
  pecas?: ItemApi[];
};

const item = (i: ItemApi) => ({
  nome: i.produto?.nome ?? "",
  codigo: i.produto?.codigo ?? "",
  quantidade: i.quantidade ?? i.horas ?? 1,
  valor: i.valorTotal ?? i.valorUnitario ?? null,
});

/**
 * Lê as OS de um contato do Bling (as 10 mais recentes, com detalhe:
 * data de conclusão, serviços e peças) e guarda em os_bling.
 * O detalhe já lido há menos de 1 hora não é pedido de novo.
 */
export async function lerOsDoContato(contatoBlingId: number, limite = 10): Promise<void> {
  // Lido há menos de 10 minutos: usa a cópia (cada tela salva recarrega).
  const { data: ultima } = await clienteAdmin()
    .from("os_bling")
    .select("lido_em")
    .eq("contato_bling_id", contatoBlingId)
    .order("lido_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (ultima && Date.now() - new Date(ultima.lido_em).getTime() < 10 * 60 * 1000) return;
  const r = await blingGet<Lista<OsLista>>("/ordens/servico", { idContato: contatoBlingId, limite: 100, pagina: 1 });
  const lista = (r.data ?? [])
    .sort((a, b) => String(b.data ?? "").localeCompare(String(a.data ?? "")))
    .slice(0, limite);
  if (!lista.length) return;
  const admin = clienteAdmin();
  const { data: jaLidas } = await admin
    .from("os_bling")
    .select("bling_id, lido_em")
    .in("bling_id", lista.map((o) => o.id));
  const recente = new Set(
    (jaLidas ?? []).filter((x) => Date.now() - new Date(x.lido_em).getTime() < 3600 * 1000).map((x) => x.bling_id),
  );
  for (const o of lista) {
    if (recente.has(o.id)) continue;
    await pausa();
    const d = (await blingGet<{ data?: OsDetalhe }>(`/ordens/servico/${o.id}`)).data;
    if (!d) continue;
    const { error } = await admin.from("os_bling").upsert({
      bling_id: d.id,
      numero: String(d.numero ?? o.numero ?? d.id),
      contato_bling_id: d.contato?.id ?? contatoBlingId,
      data: data(d.data),
      data_conclusao: data(d.dataConclusao),
      situacao_id: d.situacao?.id ?? o.situacao?.id ?? null,
      situacao_nome: o.situacao?.nome ?? d.situacao?.nome ?? null,
      equipamento: d.equipamento || null,
      numero_serie: d.numeroSerieEquipamento || null,
      problema: d.descricaoProblema || null,
      observacoes_servico: d.observacoesServico || null,
      servicos: (d.servicos ?? []).map(item),
      pecas: (d.pecas ?? []).map(item),
      total: d.total ?? null,
      lido_em: new Date().toISOString(),
    });
    if (error) throw new ErroBling("BANCO", "Não consegui guardar as OS do Bling.");
  }
}

export function mensagemErroBling(e: unknown): string {
  if (e instanceof ErroBling) {
    if (e.codigo === "DESCONECTADO" || e.codigo === "RECONECTAR") return "O sistema não está conectado ao Bling (o gestor conecta no Diagnóstico).";
    return e.message;
  }
  return "Não consegui ler o Bling agora.";
}
