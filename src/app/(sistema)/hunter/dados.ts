import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { classeTensao, tensaoNoTexto } from "@/lib/biblioteca";
import { montarCatalogo } from "@/lib/catalogo-maquinas";
import { FILTRO_SITUACAO_NA_LOJA, lerTensao, primeiraLinha, prioridadeNaLoja, sugerirPadrao, type Sugestao } from "@/lib/padronizacao";
import {
  chaveModelo, chavePeca, chaveUsada, classificar, diasDesde, familiaModelo, familiaNoTexto, grafiasDoCodigo, maquinaUsaPeca,
  separarPorPeca, tensaoDaPeca, type Funcao, type MaquinaNaLoja, type PecaOrcada, type UsoNoModelo,
} from "@/lib/hunter";

export type PecaDoModelo = { codigo: string; nome: string; vezes: number; valor: number | null };
/** Máquina parada na loja, ainda sem as peças. semPadrao = nome só sugerido, a conferir em "Nome padrão". */
export type Parada = Omit<MaquinaNaLoja, "pecas"> & { funcao: string; modelo: string; marca: string; familia: string; nomeModelo: string; tipo: Funcao; semPadrao: boolean };

type Padrao = { os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null };
type OS = { bling_id: number; numero: string; situacao_nome: string | null; data: string | null; total: number | null; equipamento: string | null };
type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

async function emLotes<T>(ids: number[], ler: (lote: number[]) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await ler(ids.slice(i, i + 200));
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
  }
  return todas;
}

/**
 * Todas as máquinas paradas na loja. As que ainda não têm nome padrão aplicado entram com o nome
 * sugerido (semPadrao), senão a máquina nova só apareceria depois de passar por "Nome padrão".
 * Lido após exigirGestor.
 */
export async function carregarParadas(): Promise<{ paradas: Parada[] }> {
  const admin = clienteAdmin();
  const lidas = await lerTudo<OS>((de, ate) =>
    admin.from("os_bling").select("bling_id, numero, situacao_nome, data, total, equipamento").or(FILTRO_SITUACAO_NA_LOJA).order("bling_id").range(de, ate),
  );
  const naLoja = lidas.filter((o) => prioridadeNaLoja(o.situacao_nome) != null);
  const padroes = await emLotes<Padrao>(naLoja.map((o) => o.bling_id), (lote) =>
    admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca").in("os_bling_id", lote),
  );
  const porId = new Map(padroes.map((p) => [p.os_bling_id, p]));
  const sugeridos = await sugerirNomes(admin, naLoja.filter((o) => !porId.has(o.bling_id)));
  const paradas = naLoja.map((o) => {
    const p = porId.get(o.bling_id) ?? sugeridos.get(o.bling_id)!;
    return {
      os: o.bling_id, numero: o.numero, situacao: o.situacao_nome ?? "", prioridade: prioridadeNaLoja(o.situacao_nome)!, dias: diasDesde(o.data),
      tensao: p.tensao ?? "", total: o.total == null ? null : Number(o.total),
      funcao: p.funcao, modelo: p.modelo, marca: p.marca ?? "", semPadrao: !porId.has(o.bling_id),
    };
  });
  return { paradas: classificar(paradas) };
}

/** Nome sugerido (não grava nada) para as máquinas que ainda não passaram pelo "Nome padrão". */
async function sugerirNomes(admin: ReturnType<typeof clienteAdmin>, lista: OS[]): Promise<Map<number, Sugestao>> {
  if (!lista.length) return new Map();
  const [itens, { data: servicos }] = await Promise.all([
    emLotes<{ os_bling_id: number; produto_bling_id: number | null; nome: string | null }>(lista.map((o) => o.bling_id), (lote) =>
      admin.from("os_bling_itens").select("os_bling_id, produto_bling_id, nome").eq("tipo", "servico").in("os_bling_id", lote)),
    admin.from("servicos_bling").select("bling_id, nome, preco").eq("ativo", true),
  ]);
  const catalogo = montarCatalogo(servicos ?? [], { genericos: true });
  return new Map(lista.map((o) => [o.bling_id, sugerirPadrao({
    equipamento: o.equipamento,
    servicos: itens.filter((i) => i.os_bling_id === o.bling_id).map((i) => ({ id: i.produto_bling_id, nome: i.nome })),
  }, catalogo)]));
}

/** Junta as peças orçadas e as peças já usadas às máquinas escolhidas. */
export async function comPecas<T extends Omit<MaquinaNaLoja, "pecas">>(lista: T[]): Promise<{ maquinas: (T & MaquinaNaLoja)[]; usadas: Set<string>; destino: Map<string, number | null> }> {
  const admin = clienteAdmin();
  const ids = lista.map((m) => m.os);
  const [itens, usadasLinhas] = await Promise.all([
    emLotes<{ os_bling_id: number; codigo: string | null; nome: string | null; quantidade: number | null; valor_unitario: number | null }>(ids, (lote) =>
      admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade, valor_unitario").eq("tipo", "peca").in("os_bling_id", lote),
    ),
    emLotes<{ os_bling_id: number; codigo: string; destino_os_bling_id: number | null }>(ids, (lote) =>
      admin.from("hunter_pecas_usadas").select("os_bling_id, codigo, destino_os_bling_id").in("os_bling_id", lote),
    ),
  ]);
  const pecas = new Map<number, PecaOrcada[]>();
  for (const it of itens) {
    const codigo = String(it.codigo ?? "").trim();
    if (!codigo) continue;
    const l = pecas.get(it.os_bling_id) ?? [];
    l.push({ codigo, nome: it.nome ?? "", quantidade: Number(it.quantidade) || 1, valor: Number(it.valor_unitario) || 0 });
    pecas.set(it.os_bling_id, l);
  }
  const maquinas = lista.map((m) => ({ ...m, pecas: pecas.get(m.os) ?? [] }));
  return {
    maquinas,
    usadas: new Set(usadasLinhas.map((u) => chaveUsada(u.os_bling_id, u.codigo))),
    destino: new Map(usadasLinhas.map((u) => [chaveUsada(u.os_bling_id, u.codigo), u.destino_os_bling_id])),
  };
}

/** Peças já lançadas em OS do modelo (todo o histórico), mais usadas primeiro. */
export async function pecasDoModelo(modelo: string): Promise<PecaDoModelo[]> {
  if (chaveModelo(modelo).length < 3) return [];
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("hunter_pecas_do_modelo", { p_modelo: modelo });
  if (error) throw new Error(`Não consegui ler as peças do modelo: ${error.message}`);
  return (data ?? []).map((p: { codigo: string; nome: string | null; vezes: number; valor: number | null }) => ({
    codigo: p.codigo, nome: p.nome ?? "", vezes: Number(p.vezes), valor: p.valor == null ? null : Number(p.valor),
  }));
}

export type ResultadoPeca = {
  /** Código como está no Bling (ou na vista), usado em "Usei esta peça". */
  codigo: string;
  nome: string;
  valor: number | null;
  /** Outros códigos da mesma peça (antigo/substituto) incluídos na busca. */
  tambem: string[];
  /** Números internos das OS, já na ordem das doadoras. */
  boas: number[];
  pedidas: number[];
  tiradas: { os: number; codigo: string }[];
};
export type BuscaPeca = { resultado: ResultadoPeca | null; sugestoes: { codigo: string; nome: string }[] };

type VersaoVista = { id: string; modelo: string; tensao: string; apelidos: string[] };
type LinhaVista = { versao_id: string; codigo: string; codigo_formatado: string; nome: string };
type LinhaItem = { codigo: string | null; nome: string | null; valor_unitario: number | null; os_bling: { equipamento: string | null; data: string | null } | null };

/** Tensão da vista explodida; bateria e "sem tensão" valem para qualquer máquina do modelo. */
const tensaoDaVista = (t: string) => (["127V", "220V"].includes(classeTensao(t)) ? classeTensao(t) : "");

/** Máquinas paradas que usam a peça: vistas explodidas da Biblioteca + OS em que ela já foi orçada. */
export async function buscarPeca(codigo: string): Promise<BuscaPeca> {
  const digitado = codigo.trim().slice(0, 60);
  const chave = chavePeca(digitado);
  if (chave.length < 4) return { resultado: null, sugestoes: [] };
  const admin = clienteAdmin();

  // Mesma peça com outro código (troca oficial). A vista Makita só vale no modelo dela: fica de fora aqui.
  const { data: trocas } = await admin.from("pecas_de_para").select("antigo, novo, antigo_texto, novo_texto")
    .eq("tipo", "substituido").neq("fonte", "vista_makita").or(`antigo.eq.${chave},novo.eq.${chave}`).limit(200);
  const textos = new Map<string, string>([[chave, digitado]]);
  for (const t of trocas ?? []) {
    if (!textos.has(t.antigo)) textos.set(t.antigo, t.antigo_texto || t.antigo);
    if (!textos.has(t.novo)) textos.set(t.novo, t.novo_texto || t.novo);
  }
  const chaves = new Set(textos.keys());

  const [{ paradas }, versoes, vista, itens] = await Promise.all([
    carregarParadas(),
    lerTudo<VersaoVista>((de, ate) => admin.from("biblioteca_versoes").select("id, modelo, tensao, apelidos").eq("ativa", true).order("id").range(de, ate)),
    lerTudo<LinhaVista>((de, ate) =>
      admin.from("biblioteca_pecas").select("versao_id, codigo, codigo_formatado, nome").in("codigo", [...chaves])
        .order("versao_id").order("pagina").order("ordem").range(de, ate)),
    lerTudo<LinhaItem>((de, ate) =>
      admin.from("os_bling_itens").select("codigo, nome, valor_unitario, os_bling!inner(equipamento, data)").eq("tipo", "peca")
        .in("codigo", grafiasDoCodigo([...textos.values()])).order("os_bling_id").order("ordem").range(de, ate) as unknown as Resposta<LinhaItem>),
  ]);
  if (!vista.length && !itens.length) return { resultado: null, sugestoes: await sugerirCodigos(digitado, chave) };

  const familias = new Set(paradas.map((m) => m.familia));
  const usos = new Map<string, UsoNoModelo>();
  const uso = (f: string) => {
    const u = usos.get(f) ?? { comPeca: new Set<string>(), vistas: new Set<string>(), orcada: new Set<string>() };
    usos.set(f, u);
    return u;
  };
  const comPeca = new Set(vista.map((v) => v.versao_id));
  for (const v of versoes) {
    for (const f of new Set([v.modelo, ...v.apelidos].map(familiaModelo))) {
      if (!familias.has(f)) continue;
      uso(f).vistas.add(tensaoDaVista(v.tensao));
      if (comPeca.has(v.id)) uso(f).comPeca.add(tensaoDaVista(v.tensao));
    }
  }
  for (const it of itens) {
    const texto = primeiraLinha(it.os_bling?.equipamento);
    const f = familiaNoTexto(texto, familias);
    if (f) uso(f).orcada.add(tensaoNoTexto(texto) ?? lerTensao(texto));
  }

  // Nome e preço: do Bling (o mais novo, de preferência no código digitado); sem OS, o nome da vista.
  const doCodigo = itens.filter((i) => chavePeca(i.codigo ?? "") === chave);
  const recentes = [...(doCodigo.length ? doCodigo : itens)].sort((a, b) => (b.os_bling?.data ?? "").localeCompare(a.os_bling?.data ?? ""));
  const naVista = vista.find((v) => v.codigo === chave) ?? vista[0];
  const nome = recentes.find((i) => i.nome)?.nome ?? naVista?.nome ?? "";
  const valor = recentes.find((i) => Number(i.valor_unitario) > 0)?.valor_unitario;

  const tensao = tensaoDaPeca(nome);
  const { maquinas, usadas } = await comPecas(paradas.filter((m) => maquinaUsaPeca(m.tensao, usos.get(m.familia), tensao)));
  const r = separarPorPeca(maquinas, chaves, usadas);
  const codigoUsado = (os: number) => {
    const u = [...usadas].find((x) => x.startsWith(`${os}|`) && chaves.has(chavePeca(x.slice(x.indexOf("|") + 1))));
    return u ? u.slice(u.indexOf("|") + 1) : digitado;
  };
  return {
    resultado: {
      codigo: doCodigo.find((i) => i.codigo)?.codigo?.trim() || naVista?.codigo_formatado || digitado,
      nome,
      valor: valor == null ? null : Number(valor),
      tambem: [...textos].filter(([k]) => k !== chave).map(([, t]) => t),
      boas: r.boas.map((m) => m.os),
      pedidas: r.pedidas.map((m) => m.os),
      tiradas: r.tiradas.map((m) => ({ os: m.os, codigo: codigoUsado(m.os) })),
    },
    sugestoes: [],
  };
}

/** Código ainda incompleto: até 8 códigos que começam com o que foi digitado. */
async function sugerirCodigos(digitado: string, chave: string): Promise<{ codigo: string; nome: string }[]> {
  const admin = clienteAdmin();
  const comeco = digitado.replace(/[^A-Za-z0-9 .\-/]/g, "");
  const [{ data: itens }, { data: vista }] = await Promise.all([
    admin.from("os_bling_itens").select("codigo, nome").eq("tipo", "peca").ilike("codigo", `${comeco}%`).order("codigo").limit(200),
    admin.from("biblioteca_pecas").select("codigo, codigo_formatado, nome").like("codigo", `${chave}%`).order("codigo").limit(200),
  ]);
  const achados = new Map<string, { codigo: string; nome: string }>();
  for (const x of [...(itens ?? []), ...(vista ?? []).map((v) => ({ codigo: v.codigo_formatado || v.codigo, nome: v.nome }))]) {
    const k = chavePeca(x.codigo ?? "");
    if (k && !achados.has(k)) achados.set(k, { codigo: String(x.codigo).trim(), nome: x.nome ?? "" });
  }
  return [...achados.values()].slice(0, 8);
}

export type DetalheMaquina = { pedidas: { codigo: string; nome: string }[]; boas: { codigo: string; nome: string }[]; tiradas: string[] };

/** Peças pedidas para troca na OS e as mais comuns do modelo que NÃO foram pedidas (boas prováveis). */
export async function detalharMaquina(os: number, modelo: string, tensao: string): Promise<DetalheMaquina> {
  const base = { os, numero: "", situacao: "", prioridade: 0, dias: null, tensao, total: null };
  const [{ maquinas, usadas }, doModelo] = await Promise.all([comPecas([base]), pecasDoModelo(modelo)]);
  const pedidas = maquinas[0].pecas;
  const fora = new Set(pedidas.map((x) => chavePeca(x.codigo)));
  const tiradas = [...usadas].map((u) => u.slice(u.indexOf("|") + 1));
  tiradas.forEach((c) => fora.add(chavePeca(c)));
  const serve = (nome: string) => !tensao || !tensaoDaPeca(nome) || tensaoDaPeca(nome) === tensao;
  return {
    pedidas: pedidas.map(({ codigo, nome }) => ({ codigo, nome })),
    boas: doModelo.filter((x) => !fora.has(chavePeca(x.codigo)) && serve(x.nome)).slice(0, 8).map(({ codigo, nome }) => ({ codigo, nome })),
    tiradas,
  };
}
