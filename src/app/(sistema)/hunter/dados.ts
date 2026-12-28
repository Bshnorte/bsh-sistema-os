import "server-only";
import { cache } from "react";
import { reservasDoHunter, type ReservaHunter } from "@/lib/hunter-reservas";
import { clienteAdmin } from "@/lib/supabase/admin";
import { lerLocais } from "@/lib/local-maquina";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { classeTensao, tensaoNoTexto } from "@/lib/biblioteca";
import { montarCatalogo } from "@/lib/catalogo-maquinas";
import { FILTRO_SITUACAO_NA_LOJA, lerTensao, primeiraLinha, prioridadeNaLoja, sugerirPadrao, type Sugestao } from "@/lib/padronizacao";
import {
  chaveModelo, chavePeca, chaveUsada, classificar, diasDesde, familiaModelo, familiaNoTexto, grafiasDoCodigo, maquinaUsaPeca,
  pecaServe, separarPorPeca, tensaoDaPeca, unicas, type Funcao, type MaquinaNaLoja, type PecaOrcada, type UsoNoModelo,
} from "@/lib/hunter";
import { acertarModelo, nomesDasFamilias } from "@/lib/modelo-da-os";
import { chaveDePara, mesmaPeca, type ParDePara } from "@/lib/de-para";

export type PecaDoModelo = { codigo: string; nome: string; vezes: number; valor: number | null };
/** Máquina parada na loja, ainda sem as peças. semPadrao = nome só sugerido; conferir = outro modelo escrito na OS (provável); local = prateleira (vazio = sem local). */
export type Parada = Omit<MaquinaNaLoja, "pecas"> & { funcao: string; modelo: string; marca: string; familia: string; nomeModelo: string; tipo: Funcao; semPadrao: boolean; conferir: string; local: string };

type Padrao = { origem: string | null; os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null };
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
export const carregarParadas = cache(async (): Promise<{ paradas: Parada[]; nomes: Map<string, string> }> => {
  const admin = clienteAdmin();
  const lidas = await lerTudo<OS>((de, ate) =>
    admin.from("os_bling").select("bling_id, numero, situacao_nome, data, total, equipamento").or(FILTRO_SITUACAO_NA_LOJA).order("bling_id").range(de, ate),
  );
  const naLoja = lidas.filter((o) => prioridadeNaLoja(o.situacao_nome) != null);
  const [padroes, locais] = await Promise.all([
    emLotes<Padrao>(naLoja.map((o) => o.bling_id), (lote) =>
      admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca, origem").in("os_bling_id", lote)),
    lerLocais(admin, naLoja.map((o) => o.bling_id)),
  ]);
  const porId = new Map(padroes.map((p) => [p.os_bling_id, p]));
  const sugeridos = await sugerirNomes(admin, naLoja.filter((o) => !porId.has(o.bling_id)));
  const nomes = nomesDasFamilias([...padroes, ...sugeridos.values()].map((p) => p.modelo));
  const paradas = naLoja.map((o) => ({
    os: o.bling_id, numero: o.numero, situacao: o.situacao_nome ?? "", prioridade: prioridadeNaLoja(o.situacao_nome)!, dias: diasDesde(o.data),
    total: o.total == null ? null : Number(o.total), semPadrao: !porId.has(o.bling_id), local: locais.get(o.bling_id) ?? "",
    ...nomeCerto(o, porId.get(o.bling_id) ?? sugeridos.get(o.bling_id)!, nomes),
  }));
  return { paradas: classificar(paradas), nomes };
});

/** O nome para a busca: o que o texto da OS contradiz com certeza é corrigido; o só provável fica marcado. */
function nomeCerto(o: OS, p: Pick<Padrao, "funcao" | "modelo" | "tensao" | "marca" | "origem">, nomes: Map<string, string>) {
  const a = acertarModelo(primeiraLinha(o.equipamento), p, nomes);
  const n = a?.certo ? a : p;
  return { funcao: n.funcao, modelo: n.modelo, marca: n.marca ?? "", tensao: p.tensao ?? "", conferir: a && !a.certo ? a.modelo : "" };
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

/** Junta as peças orçadas e as que já saíram às máquinas escolhidas. A reservada na Lista de compra conta como usada: não é oferecida de novo. */
export async function comPecas<T extends Omit<MaquinaNaLoja, "pecas">>(lista: T[]): Promise<{ maquinas: (T & MaquinaNaLoja)[]; usadas: Set<string>; destino: Map<string, number | null>; reservas: ReservaHunter[]; naoServem: Set<string> }> {
  const admin = clienteAdmin();
  const ids = lista.map((m) => m.os);
  const [itens, usadasLinhas, reservas] = await Promise.all([
    emLotes<{ os_bling_id: number; codigo: string | null; nome: string | null; quantidade: number | null; valor_unitario: number | null }>(ids, (lote) =>
      admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade, valor_unitario").eq("tipo", "peca").in("os_bling_id", lote),
    ),
    emLotes<{ os_bling_id: number; codigo: string; destino_os_bling_id: number | null; nao_serve: boolean }>(ids, (lote) =>
      admin.from("hunter_pecas_usadas").select("os_bling_id, codigo, destino_os_bling_id, nao_serve").in("os_bling_id", lote),
    ),
    reservasDoHunter(ids),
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
    maquinas, naoServem: new Set(usadasLinhas.filter((u) => u.nao_serve).map((u) => chaveUsada(u.os_bling_id, u.codigo))),
    reservas,
    usadas: new Set([...usadasLinhas.map((u) => chaveUsada(u.os_bling_id, u.codigo)), ...reservas.map((r) => chaveUsada(r.doadora, r.codigo))]),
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
  tiradas: { os: number; codigo: string; naoServe: boolean }[];
  /** Prometidas na Lista de compra: máquina e o número da OS que vai receber. */
  reservadas: { os: number; para: string }[];
};
export type BuscaPeca = { resultado: ResultadoPeca | null; sugestoes: { codigo: string; nome: string }[] };

type VersaoVista = { id: string; modelo: string; tensao: string; apelidos: string[] };
type LinhaVista = { versao_id: string; codigo: string; codigo_formatado: string; nome: string };
type LinhaItem = { codigo: string | null; nome: string | null; valor_unitario: number | null; os_bling: { equipamento: string | null; data: string | null } | null };

/** Tensão da vista explodida; bateria e "sem tensão" valem para qualquer máquina do modelo. */
const tensaoDaVista = (t: string) => (["127V", "220V"].includes(classeTensao(t)) ? classeTensao(t) : "");

/** Máquinas paradas que usam a peça: vistas explodidas da Biblioteca + OS em que ela já foi orçada. */
const lerVersoes = () => lerTudo<VersaoVista>((de, ate) => clienteAdmin().from("biblioteca_versoes").select("id, modelo, tensao, apelidos").eq("ativa", true).order("id").range(de, ate));
type BaseDoHunter = { paradas: Parada[]; versoes: VersaoVista[] };
/** O que não muda de uma peça para outra: quem busca várias lê uma vez só. */
export async function baseDoHunter(): Promise<BaseDoHunter> {
  const [{ paradas }, versoes] = await Promise.all([carregarParadas(), lerVersoes()]);
  return { paradas, versoes };
}

export async function buscarPeca(codigo: string, base?: BaseDoHunter): Promise<BuscaPeca> {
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

  const [{ paradas, versoes }, vista, itens] = await Promise.all([
    base ?? baseDoHunter(),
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
  const { maquinas, usadas, reservas, naoServem } = await comPecas(paradas.filter((m) => maquinaUsaPeca(m.tensao, usos.get(m.familia), tensao)));
  const r = separarPorPeca(maquinas, chaves, usadas);
  const codigoUsado = (os: number) => {
    const u = [...usadas].find((x) => x.startsWith(`${os}|`) && chaves.has(chavePeca(x.slice(x.indexOf("|") + 1))));
    return u ? u.slice(u.indexOf("|") + 1) : digitado;
  };
  const reservada = (os: number) => reservas.find((x) => x.doadora === os && chaves.has(chavePeca(x.codigo)));
  return {
    resultado: {
      codigo: doCodigo.find((i) => i.codigo)?.codigo?.trim() || naVista?.codigo_formatado || digitado,
      nome,
      valor: valor == null ? null : Number(valor),
      tambem: [...textos].filter(([k]) => k !== chave).map(([, t]) => t),
      boas: r.boas.map((m) => m.os),
      pedidas: r.pedidas.map((m) => m.os),
      tiradas: r.tiradas.filter((m) => !reservada(m.os)).map((m) => ({ os: m.os, codigo: codigoUsado(m.os), naoServe: naoServem.has(chaveUsada(m.os, codigoUsado(m.os))) })),
      reservadas: r.tiradas.flatMap((m) => { const x = reservada(m.os); return x ? [{ os: m.os, para: x.n }] : []; }),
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

export type PecaDaOs = PecaOrcada & {
  /** Código que substituiu este (de/para), se houver. */
  novo: string | null;
  /** Já tirada de uma doadora para esta OS. */
  tirada: { os: number; numero: string; codigo: string } | null;
};
export type BuscaOs = {
  os: number; numero: string; situacao: string; funcao: string; modelo: string; marca: string; tensao: string; conferir: string;
  pecas: PecaDaOs[];
  /** Peças do orçamento sem código no Bling: não dá para procurar. */
  semCodigo: string[];
  /** Doadoras do mesmo modelo e os códigos (da OS) que cada uma tem bons prováveis. */
  doadoras: { os: number; tem: string[] }[];
};

/** Trocas de código ligadas a estas peças, seguindo a cadeia (A→B→C). */
async function lerTrocas(admin: ReturnType<typeof clienteAdmin>, codigos: string[]): Promise<ParDePara[]> {
  const pares = new Map<string, ParDePara>();
  const vistos = new Set<string>();
  let faltam = codigos;
  for (let volta = 0; volta < 6 && faltam.length; volta++) {
    faltam.forEach((c) => vistos.add(c));
    const lista = faltam.join(",");
    const { data, error } = await admin.from("pecas_de_para").select("fonte, tipo, antigo, novo, antigo_texto, novo_texto, modelo")
      .eq("tipo", "substituido").or(`antigo.in.(${lista}),novo.in.(${lista})`).limit(1000);
    if (error) throw new Error(`Não consegui ler o de/para: ${error.message}`);
    for (const p of (data ?? []) as ParDePara[]) pares.set(`${p.fonte}|${p.antigo}|${p.novo}|${p.modelo ?? ""}`, p);
    faltam = [...new Set((data ?? []).map((p) => p.novo as string))].filter((c) => c && !vistos.has(c)).slice(0, 200);
  }
  return [...pares.values()];
}

/** A máquina de uma OS (em qualquer situação), as peças que ela pede e as doadoras do mesmo modelo. */
export async function buscarOs(numero: string): Promise<BuscaOs | null> {
  const n = numero.replace(/\D/g, "").slice(0, 12);
  if (!n) return null;
  const admin = clienteAdmin();
  const [{ data: achadas, error }, { paradas, nomes }] = await Promise.all([
    // Número repetido no Bling: vale a OS mais nova.
    admin.from("os_bling").select("bling_id, numero, situacao_nome, data, total, equipamento").eq("numero", n).order("bling_id", { ascending: false }).limit(1),
    carregarParadas(),
  ]);
  if (error) throw new Error(`Não consegui ler a OS: ${error.message}`);
  const o = achadas?.[0] as OS | undefined;
  if (!o) return null;
  const [{ data: padrao }, { data: itens, error: erroItens }] = await Promise.all([
    admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca, origem").eq("os_bling_id", o.bling_id).maybeSingle(),
    admin.from("os_bling_itens").select("codigo, nome, quantidade, valor_unitario").eq("tipo", "peca").eq("os_bling_id", o.bling_id).order("ordem"),
  ]);
  if (erroItens) throw new Error(`Não consegui ler as peças da OS: ${erroItens.message}`);
  const nome = nomeCerto(o, (padrao as Padrao | null) ?? (await sugerirNomes(admin, [o])).get(o.bling_id)!, nomes);
  const comCodigo = (itens ?? []).filter((i) => chavePeca(i.codigo ?? ""));
  const pecas = unicas(comCodigo.map((i) => ({ codigo: i.codigo!.trim(), nome: i.nome ?? "", quantidade: Number(i.quantidade) || 1, valor: Number(i.valor_unitario) || 0 })));

  const familia = familiaModelo(nome.modelo);
  const [trocas, { maquinas, usadas, destino }] = await Promise.all([
    lerTrocas(admin, pecas.map((p) => chaveDePara(p.codigo))),
    comPecas(paradas.filter((m) => familia && m.familia === familia && m.os !== o.bling_id)),
  ]);
  const tiradasDe = new Map<number, { chave: string; codigo: string; destino: number | null }[]>();
  for (const u of usadas) {
    const os = Number(u.slice(0, u.indexOf("|")));
    const codigo = u.slice(u.indexOf("|") + 1);
    tiradasDe.set(os, [...(tiradasDe.get(os) ?? []), { chave: chavePeca(codigo), codigo, destino: destino.get(u) ?? null }]);
  }
  const iguais = new Map(pecas.map((p) => [p.codigo, mesmaPeca(p.codigo, trocas, nome.modelo)]));
  return {
    os: o.bling_id, numero: o.numero, situacao: o.situacao_nome ?? "", ...nome,
    pecas: pecas.map((p) => {
      const { chaves, novo } = iguais.get(p.codigo)!;
      const m = maquinas.find((x) => tiradasDe.get(x.os)?.some((t) => t.destino === o.bling_id && chaves.has(t.chave)));
      return { ...p, novo, tirada: m ? { os: m.os, numero: m.numero, codigo: tiradasDe.get(m.os)!.find((t) => t.destino === o.bling_id && chaves.has(t.chave))!.codigo } : null };
    }),
    semCodigo: (itens ?? []).filter((i) => !chavePeca(i.codigo ?? "")).map((i) => i.nome?.trim() || "Peça sem nome"),
    doadoras: maquinas.map((m) => ({
      os: m.os,
      tem: pecas.filter((p) => {
        const { chaves } = iguais.get(p.codigo)!;
        return pecaServe(p.nome, m.tensao, nome.tensao)
          && !m.pecas.some((q) => chaves.has(chavePeca(q.codigo))) && !tiradasDe.get(m.os)?.some((t) => chaves.has(t.chave));
      }).map((p) => p.codigo),
    })),
  };
}

export type DetalheMaquina = { pedidas: { codigo: string; nome: string }[]; boas: { codigo: string; nome: string }[]; tiradas: string[] };

/** Peças pedidas para troca na OS e as mais comuns do modelo que NÃO foram pedidas (boas prováveis). */
export async function detalharMaquina(os: number, modelo: string, tensao: string): Promise<DetalheMaquina> {
  const base = { os, numero: "", situacao: "", prioridade: 0, dias: null, tensao, total: null };
  const [{ maquinas, usadas, reservas }, doModelo] = await Promise.all([comPecas([base]), pecasDoModelo(modelo)]);
  const pedidas = maquinas[0].pecas;
  const fora = new Set(pedidas.map((x) => chavePeca(x.codigo)));
  const tiradas = [...usadas].map((u) => u.slice(u.indexOf("|") + 1)).map((c) => { const x = reservas.find((r) => r.codigo === c); return x ? `${c} (reservada para a OS ${x.n})` : c; });
  [...usadas].map((u) => u.slice(u.indexOf("|") + 1)).forEach((c) => fora.add(chavePeca(c)));
  const serve = (nome: string) => !tensao || !tensaoDaPeca(nome) || tensaoDaPeca(nome) === tensao;
  return {
    pedidas: pedidas.map(({ codigo, nome }) => ({ codigo, nome })),
    boas: doModelo.filter((x) => !fora.has(chavePeca(x.codigo)) && serve(x.nome)).slice(0, 8).map(({ codigo, nome }) => ({ codigo, nome })),
    tiradas,
  };
}
