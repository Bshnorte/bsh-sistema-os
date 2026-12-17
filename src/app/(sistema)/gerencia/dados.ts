import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { hojeManaus } from "@/lib/atendimento";
import { carregarPainel, type OsPainel } from "../painel/dados";
import { diaManaus, semAcento, valorDaOs, valorEstadia, type Estadia } from "@/lib/painel";
import {
  ALERTAS_DESDE, ESTACOES, desviosDaOs, destinoRecusada, estacaoDe, lerMetas, mediana, metaFaturamento, ritmoDaMeta,
  aprovacoesNoMes, cascataDaDiferenca, ehPassivo, fluxoDasEstacoes, situacaoSemConserto, GARGALO_SALDO,
  type Cascata, type ChaveEstacao, type Desvio, type FluxoEstacao, type Metas, type MudancaMapa, type RegistroSituacao, type Ritmo,
} from "@/lib/gerencia";

// Página Gerência, pedaço 1 (aprovado pelo gestor em 17/12/2026). Só leitura:
// usa a cópia das OS do Bling e o histórico de situações; nada vai ao Bling.

export type OsGerencia = OsPainel & { estacao: ChaveEstacao | null; desvios: Desvio[]; dataPrevista: string | null };
export type CaixaEstacao = { chave: ChaveEstacao; qtd: number; valor: number; atrasadas: number; fora: number; semana: FluxoEstacao; gargalo: boolean };
export type Central = {
  /** G1: aprovado no mês pela data da aprovação (decisão do gestor, 17/12/2026). */
  aprovado: { valor: number; qtd: number; estimadas: number; ritmo: Ritmo };
  alavancas: {
    entradas: { real: number; esperado: number };
    aprovacao: { real: number | null; decididas: number; semDecisao: number };
    ticket: { real: number | null };
  };
  cascata: Cascata;
  /** G2: semana = últimos 7 dias (hoje incluído). */
  semanaDesde: string;
  saidaSemana: { qtd: number; valor: number };
  semConsertoSemana: { qtd: number; taxa: number };
  estados: { negociacao: { qtd: number; valor: number }; aprovado: { qtd: number; valor: number }; aReceber: { qtd: number; valor: number } };
  passivo: { lista: OsGerencia[]; conferidas: Set<number>; valor: number };
};
export type DadosGerencia = {
  hoje: string;
  metas: Metas;
  metasNoBanco: boolean;
  lista: OsGerencia[];
  caixas: CaixaEstacao[];
  saidasMes: number;
  mes: {
    entrada: Ritmo;
    faturamento: Ritmo;
    aprovacao: number | null;
    decididas: number;
    ticket: number | null;
    tempoMediano: number | null;
    concluidasMes: number;
    recusadas: { total: number; devolvidas: number; repositorio: number; naLoja: number };
  };
  dinheiro: { prontas: number; producao: number; negociacao: number; potencial: number; estadia: number };
  semParametros: boolean;
  central: Central;
};

type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler as OS da Gerência: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

const menosDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const semAcentoMin = (t: string | null | undefined) => semAcento(String(t ?? "")).toLowerCase();

const PRODUCAO = new Set(["aprovada", "em_andamento", "aguardando_peca", "aguardando_componentes"]);
const soma = <T,>(l: T[], f: (o: T) => number | null) => l.reduce((s, o) => s + (f(o) ?? 0), 0);

export async function carregarGerencia(): Promise<DadosGerencia> {
  const admin = clienteAdmin();
  const hoje = hojeManaus();
  const inicioMes = `${hoje.slice(0, 7)}-01`;

  const [painel, { data: params }] = await Promise.all([
    carregarPainel(),
    admin.from("parametros_loja").select("chave, valor").in("chave", ["metas_gerencia", "feriados", "passivo_conferidas"]),
  ]);
  const p = new Map((params ?? []).map((x) => [x.chave as string, x.valor as unknown]));
  const metas = lerMetas(p.get("metas_gerencia"));
  const feriados = new Set(Array.isArray(p.get("feriados")) ? (p.get("feriados") as string[]).map(String) : []);

  // OS abertas que entram nos alertas do mapa: data prevista, conclusão e histórico de situações.
  const novas = painel.lista.filter((o) => (o.data ?? "").slice(0, 10) >= ALERTAS_DESDE).map((o) => o.bling_id);
  const extra = new Map<number, { data_prevista: string | null; data_conclusao: string | null; obs: string | null }>();
  const historico = new Map<number, MudancaMapa[]>();
  for (let i = 0; i < novas.length; i += 200) {
    const lote = novas.slice(i, i + 200);
    const [{ data: os }, { data: hist }] = await Promise.all([
      admin.from("os_bling").select("bling_id, data_prevista, data_conclusao, observacoes_internas").in("bling_id", lote),
      admin.from("os_bling_situacoes").select("bling_id, situacao_nome, visto_em, origem").in("bling_id", lote).order("visto_em"),
    ]);
    for (const o of os ?? []) extra.set(Number(o.bling_id), { data_prevista: o.data_prevista, data_conclusao: o.data_conclusao, obs: o.observacoes_internas });
    for (const h of hist ?? []) {
      const l = historico.get(Number(h.bling_id)) ?? [];
      l.push(h as MudancaMapa);
      historico.set(Number(h.bling_id), l);
    }
  }

  const lista: OsGerencia[] = painel.lista.map((o) => {
    const e = extra.get(o.bling_id);
    return {
      ...o,
      estacao: estacaoDe(o.situacao)?.chave ?? null,
      dataPrevista: e?.data_prevista ?? null,
      desvios: desviosDaOs(
        { situacao: o.situacao, data: o.data, data_prevista: e?.data_prevista ?? null, data_conclusao: e?.data_conclusao ?? null, obs: e?.obs ?? null, dias: o.dias, faixa: o.faixa },
        historico.get(o.bling_id) ?? [],
        hoje,
      ),
    };
  });

  // OS que entraram no mês (decisão e destino) e OS concluídas no mês (tempo e saídas).
  const [entradas, concluidas] = await Promise.all([
    lerTudo<{ bling_id: number; data: string | null; situacao_nome: string | null; total: number | string | null }>((de, ate) =>
      admin.from("os_bling").select("bling_id, data, situacao_nome, total").gte("data", inicioMes).order("bling_id").range(de, ate),
    ),
    lerTudo<{ data: string | null; data_conclusao: string | null; situacao_nome: string | null }>((de, ate) =>
      admin.from("os_bling").select("data, data_conclusao, situacao_nome").gte("data_conclusao", inicioMes).lte("data_conclusao", hoje).order("bling_id").range(de, ate),
    ),
  ]);
  // Aprovadas = estações Peças, Oficina, Pronta ou Finalizada (mapa v1); não aprovadas pelo destino (devolvida,
  // repositório = Sucata, ainda na loja), para comparar com as metas 90% / 10%.
  const comValor = entradas.map((m) => ({ id: Number(m.bling_id), data: m.data, valor: valorDaOs(m.total), sit: m.situacao_nome })).filter((m) => m.valor != null);
  const aprovadas = comValor.filter((m) => {
    const e = estacaoDe(m.sit)?.chave;
    return e === "pecas" || e === "oficina" || e === "pronta" || /^finalizad[ao]s?$/i.test(String(m.sit ?? "").trim());
  });
  const recusadas = comValor.map((m) => destinoRecusada(m.sit)).filter((d) => d != null);
  const decididas = aprovadas.length + recusadas.length;
  const faturado = soma(aprovadas, (m) => m.valor);
  const tempos = concluidas
    .filter((c) => c.data && c.data_conclusao && !c.data_conclusao.startsWith("0000"))
    .map((c) => Math.max(0, Math.round((Date.parse(c.data_conclusao!.slice(0, 10)) - Date.parse(c.data!.slice(0, 10))) / 86400000)));
  const saidasMes = concluidas.filter((c) => /^finalizad[ao]s?$/i.test(String(c.situacao_nome ?? "").trim())).length;


  // ───── Central Gerencial G1 + G2 ─────
  const semanaDesde = menosDias(hoje, 6);
  const lerDesde = (semanaDesde < inicioMes ? semanaDesde : inicioMes);
  const registros = (await lerTudo<RegistroSituacao>((de, ate) =>
    admin.from("os_bling_situacoes").select("bling_id, situacao_nome, situacao_anterior_nome, visto_em, origem")
      .gte("visto_em", `${menosDias(lerDesde, 1)}T00:00:00Z`).order("id").range(de, ate),
  )).map((r) => ({ ...r, bling_id: Number(r.bling_id) }));
  const ids = [...new Set(registros.map((r) => r.bling_id))];
  const osDosRegistros = new Map<number, { data: string | null; total: number | null; situacao: string | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: lote, error } = await admin.from("os_bling").select("bling_id, data, total, situacao_nome").in("bling_id", ids.slice(i, i + 200));
    if (error) throw new Error(`Não consegui ler as OS da Gerência: ${error.message}`);
    for (const o of lote ?? []) osDosRegistros.set(Number(o.bling_id), { data: o.data, total: valorDaOs(o.total), situacao: o.situacao_nome });
  }
  const entradasPorOs = new Map([...osDosRegistros].map(([id, o]) => [id, o.data] as const));
  const comRegistro = new Set(registros.map((r) => r.bling_id));
  const aprovacoes = [
    ...aprovacoesNoMes(registros, inicioMes, hoje, entradasPorOs).filter((a) => !situacaoSemConserto(osDosRegistros.get(a.bling_id)?.situacao)),
    // Entraram no mês e já tinham saído aprovadas antes do registro começar (11/12/2026): sem nenhuma
    // linha no histórico, foram aprovadas entre a entrada e o início do registro (data estimada).
    ...aprovadas.filter((m) => !comRegistro.has(m.id)).map((m) => ({ bling_id: m.id, dia: String(m.data ?? "").slice(0, 10), estimada: true })),
  ];
  for (const m of aprovadas) if (!osDosRegistros.has(m.id)) osDosRegistros.set(m.id, { data: m.data, total: m.valor, situacao: m.sit });
  const valorAprovado = soma(aprovacoes, (a) => osDosRegistros.get(a.bling_id)?.total ?? 0);
  const ritmoAprovado = ritmoDaMeta(Math.round(valorAprovado), metaFaturamento(metas), hoje, feriados);
  const ritmoEntradas = ritmoDaMeta(entradas.length, metas.entrada, hoje, feriados);
  const cascata = cascataDaDiferenca({
    entradasEsperadas: ritmoEntradas.esperadoAteHoje, entraram: entradas.length, decididas, aprovadasSafra: aprovadas.length,
    valorSafra: faturado, aprovadoNoMes: valorAprovado, metas,
  });

  const fluxo = fluxoDasEstacoes(registros, semanaDesde, hoje);
  const naSemana = registros.filter((r) => r.origem === "mudanca" && diaManaus(r.visto_em) >= semanaDesde && diaManaus(r.visto_em) <= hoje && estacaoDe(r.situacao_nome)?.chave === "saida");
  const saiuConsertada = [...new Set(naSemana.filter((r) => !situacaoSemConserto(r.situacao_nome)).map((r) => r.bling_id))];
  const saiuSem = [...new Set(naSemana.filter((r) => /sem con[cs]erto/i.test(semAcentoMin(r.situacao_nome))).map((r) => r.bling_id))];

  const conferidasBruto = p.get("passivo_conferidas");
  const conferidas = new Set<number>(Array.isArray(conferidasBruto) ? conferidasBruto.map(Number).filter(Number.isFinite) : []);
  const passivo = lista.filter((o) => ehPassivo(o, hoje));
  const grupoEst = (chaves: ChaveEstacao[], f: (o: OsGerencia) => number | null) => {
    const l = lista.filter((o) => o.estacao && chaves.includes(o.estacao) && !ehPassivo(o, hoje));
    return { qtd: l.length, valor: soma(l, f) };
  };
  const central: Central = {
    aprovado: { valor: Math.round(valorAprovado), qtd: aprovacoes.length, estimadas: aprovacoes.filter((a) => a.estimada).length, ritmo: ritmoAprovado },
    alavancas: {
      entradas: { real: entradas.length, esperado: ritmoEntradas.esperadoAteHoje },
      aprovacao: { real: decididas ? aprovadas.length / decididas : null, decididas, semDecisao: entradas.length - decididas },
      ticket: { real: aprovadas.length ? faturado / aprovadas.length : null },
    },
    cascata,
    semanaDesde,
    saidaSemana: { qtd: saiuConsertada.length, valor: soma(saiuConsertada, (id) => osDosRegistros.get(id)?.total ?? 0) },
    semConsertoSemana: { qtd: saiuSem.length, taxa: soma(saiuSem, (id) => osDosRegistros.get(id)?.total ?? 0) },
    estados: {
      negociacao: grupoEst(["orcamento", "consultor", "negociacao"], (o) => o.valor),
      aprovado: grupoEst(["pecas", "oficina"], (o) => o.valor),
      aReceber: grupoEst(["pronta"], (o) => o.falta ?? o.valor),
    },
    passivo: { lista: passivo, conferidas, valor: soma(passivo, (o) => o.falta ?? o.valor) },
  };

  // Estações: passivo antigo fica fora (pista separada); valor da Pronta = o que falta receber.
  const caixas: CaixaEstacao[] = ESTACOES.filter((e) => e.chave !== "saida").map((e) => {
    const l = lista.filter((o) => o.estacao === e.chave && !ehPassivo(o, hoje));
    const semana = fluxo.get(e.chave) ?? { entrou: 0, saiu: 0 };
    return {
      chave: e.chave,
      qtd: l.length,
      valor: soma(l, (o) => (e.chave === "pronta" ? o.falta ?? o.valor : o.valor)),
      atrasadas: l.filter((o) => o.faixa === "vermelho").length,
      fora: l.filter((o) => o.desvios.length > 0).length,
      semana,
      gargalo: e.chave !== "sem_conserto" && semana.entrou - semana.saiu >= GARGALO_SALDO,
    };
  });

  const prontas = lista.filter((o) => o.chave === "servico_concluido");
  const producao = lista.filter((o) => PRODUCAO.has(o.chave));
  const estadia: Estadia = painel.estadia;

  return {
    hoje,
    metas,
    metasNoBanco: p.has("metas_gerencia"),
    lista,
    caixas,
    saidasMes,
    mes: {
      entrada: ritmoDaMeta(entradas.length, metas.entrada, hoje, feriados),
      faturamento: ritmoDaMeta(Math.round(faturado), metaFaturamento(metas), hoje, feriados),
      aprovacao: decididas ? aprovadas.length / decididas : null,
      decididas,
      ticket: aprovadas.length ? faturado / aprovadas.length : null,
      tempoMediano: mediana(tempos),
      concluidasMes: concluidas.length,
      recusadas: {
        total: recusadas.length,
        devolvidas: recusadas.filter((d) => d === "devolvida").length,
        repositorio: recusadas.filter((d) => d === "repositorio").length,
        naLoja: recusadas.filter((d) => d === "na_loja").length,
      },
    },
    dinheiro: {
      prontas: soma(prontas, (o) => o.falta),
      producao: soma(producao, (o) => o.falta),
      negociacao: soma(lista.filter((o) => o.grupo === "negociacao"), (o) => o.valor),
      potencial: soma([...prontas, ...producao], (o) => o.falta),
      estadia: soma(prontas, (o) => (o.dias == null ? 0 : valorEstadia(o.dias, estadia))),
    },
    semParametros: painel.semParametros,
    central,
  };
}
