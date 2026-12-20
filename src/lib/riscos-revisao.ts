// Radar de riscos da revisão (BSH Flow, especificação visual v1.0, seção 3; gestor 20/12/2026).
// Quatro riscos — financeiro, prazo, fechamento e técnico — calculados SEM IA a partir do
// cálculo fixo e do parecer. Cada risco tem nível, motivos (evidência), ação e responsável.
// Os limites são propostas editáveis pelo gestor (parametros_loja 'revisao_ia_riscos');
// sem dado, o nível é "indeterminado" (não se inventa número).

import { chanceDeFechar, LINHAS_PADRAO, type LimitesChance, type LinhasMaquina } from "./chance-fechar.ts";
import { avaliarPrecoPeca, hunterPorPeca, lucratividadeGeral, ondeComprar, REGRA_PRECO_PADRAO, type Calculo, type Parecer } from "./revisao-ia.ts";

export type NivelRisco = "baixo" | "moderado" | "alto" | "critico" | "indeterminado";
export type ChaveRisco = "financeiro" | "prazo" | "fechamento" | "tecnico";

export type Risco = {
  chave: ChaveRisco;
  /** Só no Fechamento: chance de fechar (0-100). */
  chance?: number | null;
  titulo: string;
  nivel: NivelRisco;
  /** Frase curta para o topo (o motivo que mais pesa). */
  principal: string;
  /** Evidências, na ordem de peso. */
  motivos: string[];
  /** Ação que reduz o risco e quem faz. */
  acao: string;
  responsavel: string;
};

/** Limites propostos (aguardam aprovação do gestor; editáveis na tela IA). */
export type LimitesRisco = LimitesChance & {
  /** Margem da OS abaixo disto = financeiro ALTO. */
  margem_alto: number;
  /** Margem da OS abaixo disto = financeiro MODERADO (piso do documento mestre). */
  margem_moderado: number;
  /** Diferença entre itens e total da OS (R$) que conta como divergência. */
  divergencia_reais: number;
  /** Idade da OS (dias desde a entrada) para prazo MODERADO / ALTO. */
  idade_moderado_dias: number;
  idade_alto_dias: number;
  /** Regra por peça (gestor, 20/12/2026): margem mínima da compra local (%). */
  margem_local: number;
  /** Peça Makita: quanto abaixo do preço da planilha (%) ainda é aceito. */
  planilha_tolerancia_pct: number;
  /** Peça pequena (até R$ e até % do total da OS) não eleva o risco financeiro. */
  peca_pequena_reais: number;
  peca_pequena_pct: number;
  /** Modelo com pelo menos estas OS decididas em 24 meses = máquina de giro (peça na praça). */
  giro_min_os: number;
};

export const LIMITES_PADRAO: LimitesRisco = {
  margem_alto: 30,
  margem_moderado: 40,
  divergencia_reais: 1,
  idade_moderado_dias: 15,
  idade_alto_dias: 30,
  peso_cliente: 40,
  peso_maquina: 30,
  peso_financeiro: 30,
  chance_alta: 70,
  chance_media: 50,
  maquina_industria_reais: 1500,
  maquina_hobby_reais: 400,
  hunter_nova_pct: 50,
  margem_local: REGRA_PRECO_PADRAO.margemLocal,
  planilha_tolerancia_pct: REGRA_PRECO_PADRAO.toleranciaPlanilhaPct,
  peca_pequena_reais: REGRA_PRECO_PADRAO.pequenaReais,
  peca_pequena_pct: REGRA_PRECO_PADRAO.pequenaPct,
  giro_min_os: 20,
};

export const ROTULO_LIMITE: Record<keyof LimitesRisco, string> = {
  margem_alto: "Financeiro ALTO: margem da OS abaixo de (%)",
  margem_moderado: "Financeiro MODERADO: margem da OS abaixo de (%)",
  divergencia_reais: "Divergência entre itens e total a partir de (R$)",
  idade_moderado_dias: "Prazo MODERADO: OS com mais de (dias desde a entrada)",
  idade_alto_dias: "Prazo ALTO: OS com mais de (dias desde a entrada)",
  peso_cliente: "Chance de fechar: peso do CLIENTE",
  peso_maquina: "Chance de fechar: peso da MÁQUINA",
  peso_financeiro: "Chance de fechar: peso do FINANCEIRO",
  chance_alta: "Chance ALTA de fechar a partir de (%)",
  chance_media: "Chance MÉDIA de fechar a partir de (%)",
  maquina_industria_reais: "Máquina INDÚSTRIA: nova a partir de (R$), quando a linha não está na lista",
  maquina_hobby_reais: "Máquina HOBBY: nova abaixo de (R$), quando a linha não está na lista",
  hunter_nova_pct: "Hunter sugere baixar o valor quando o conserto passa de (% da nova)",
  margem_local: "Peça de compra LOCAL: margem mínima (%)",
  planilha_tolerancia_pct: "Peça MAKITA: tolerância abaixo do preço da planilha (%)",
  peca_pequena_reais: "Peça pequena (não pesa no risco): valor até (R$)",
  peca_pequena_pct: "Peça pequena (não pesa no risco): até (% do total da OS)",
  giro_min_os: "Máquina de GIRO (peça na praça de Manaus): a partir de (OS do modelo em 24 meses)",
};

/** Lê os limites salvos, completando com o padrão (valor inválido = padrão). */
export function limitesValidos(v: unknown): LimitesRisco {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const saida = { ...LIMITES_PADRAO };
  for (const k of Object.keys(LIMITES_PADRAO) as (keyof LimitesRisco)[]) {
    const n = Number(o[k]);
    if (o[k] !== undefined && o[k] !== null && o[k] !== "" && Number.isFinite(n) && n >= 0 && n <= 100000) saida[k] = n;
  }
  return saida;
}

export const NOME_NIVEL: Record<NivelRisco, string> = {
  baixo: "Baixo", moderado: "Moderado", alto: "Alto", critico: "Crítico", indeterminado: "Indeterminado",
};
/**
 * Rótulo do cartão que nunca contradiz a cor (gestor, 20/12/2026): "BAIXO" no Fechamento soava como
 * pouca chance de fechar. Fechamento mostra a CHANCE de fechar (risco baixo = ALTA chance, verde);
 * os demais dizem "Risco ..." por extenso.
 */
export function rotuloNivel(r: Pick<Risco, "chave" | "nivel"> & { chance?: number | null }): string {
  if (r.nivel === "indeterminado") return r.chave === "fechamento" ? "Chance indeterminada" : "Indeterminado";
  if (r.chave === "fechamento") return ({ baixo: "Alta chance de fechar", moderado: "Chance média de fechar", alto: "Baixa chance de fechar", critico: "Chance muito baixa de fechar" } as const)[r.nivel] + (r.chance != null ? ` (${r.chance}%)` : "");
  return `Risco ${NOME_NIVEL[r.nivel].toLowerCase()}`;
}

const PESO: Record<NivelRisco, number> = { indeterminado: 0, baixo: 1, moderado: 2, alto: 3, critico: 4 };
const pior = (a: NivelRisco, b: NivelRisco): NivelRisco => (PESO[b] > PESO[a] ? b : a);

const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Dias inteiros entre a data de entrada (aaaa-mm-dd) e hoje. null = sem data. */
export function idadeDias(entrada: string | null | undefined, hoje: Date): number | null {
  if (!entrada) return null;
  const t = Date.parse(entrada.slice(0, 10) + "T12:00:00-04:00");
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((hoje.getTime() - t) / 86400000));
}

/** Diferença entre peças + serviços e o total da OS; explicada quando bate com o desconto. */
export function divergenciaTotal(k: Pick<Calculo, "os" | "totais">): { diferenca: number; explicada: boolean } {
  const diferenca = Math.round((k.totais.cobradoPecas + k.totais.servicos - k.totais.total) * 100) / 100;
  const explicada = k.os.desconto > 0 && Math.abs(diferenca - k.os.desconto) < 0.5;
  return { diferenca, explicada };
}

type Entrada = Pick<Calculo, "os" | "pecas" | "servicos" | "totais" | "doadorasInfo"> & Partial<Pick<Calculo, "maquinaNova" | "historico" | "cliente">>;

export function riscoFinanceiro(k: Entrada, L: LimitesRisco): Risco {
  const motivos: string[] = [];
  let nivel: NivelRisco = "baixo";
  const m = lucratividadeGeral(k).comoEsta.margem;
  if (m == null) { nivel = "indeterminado"; motivos.push("Margem indeterminada: as peças não têm custo cadastrado."); }
  else {
    if (m < 0) { nivel = "critico"; motivos.push(`OS dá prejuízo: margem ${num(m)}%.`); }
    else if (m < L.margem_alto) { nivel = "alto"; motivos.push(`Margem da OS ${num(m)}%, abaixo de ${num(L.margem_alto)}%.`); }
    else if (m < L.margem_moderado) { nivel = "moderado"; motivos.push(`Margem da OS ${num(m)}%, abaixo do piso de ${num(L.margem_moderado)}%.`); }
    else motivos.push(`Margem da OS ${num(m)}%.`);
  }
  // Regra por origem (gestor, 20/12/2026): local = margem mínima; Makita = preço da planilha;
  // peça pequena (valor baixo e pequena parte do total) só aparece como informação.
  const regra = { margemLocal: L.margem_local, toleranciaPlanilhaPct: L.planilha_tolerancia_pct, pequenaReais: L.peca_pequena_reais, pequenaPct: L.peca_pequena_pct };
  const av = k.pecas.map((p) => ({ p, a: avaliarPrecoPeca(p, k.totais.total, regra) })).filter((x) => x.a.problema);
  const nomes = (l: typeof av) => l.map((x) => x.p.nome || x.p.codigo).slice(0, 3).join(", ");
  const pesam = av.filter((x) => !x.a.pequena), pequenas = av.filter((x) => x.a.pequena);
  const abaixo = pesam.filter((x) => x.a.problema === "abaixo_custo");
  if (abaixo.length) { nivel = pior(nivel, "alto"); motivos.unshift(`${abaixo.length} peça${abaixo.length > 1 ? "s" : ""} abaixo do custo: ${nomes(abaixo)}.`); }
  const planilha = pesam.filter((x) => x.a.problema === "abaixo_planilha");
  if (planilha.length) { nivel = pior(nivel, "moderado"); motivos.push(`${planilha.length} peça${planilha.length > 1 ? "s" : ""} Makita abaixo do preço da planilha: ${planilha.map((x) => `${x.p.nome || x.p.codigo} ${reais(x.p.unitario)} x ${reais(x.p.makita!.precoSugerido!)}`).slice(0, 3).join(", ")}.`); }
  const locais = pesam.filter((x) => x.a.problema === "margem_baixa");
  if (locais.length) { nivel = pior(nivel, "moderado"); motivos.push(`${locais.length} peça${locais.length > 1 ? "s" : ""} de compra local com margem abaixo de ${num(L.margem_local)}%: ${locais.map((x) => `${x.p.nome || x.p.codigo} ${num(x.p.margem!)}%`).slice(0, 3).join(", ")}.`); }
  if (pequenas.length) motivos.push(`${pequenas.length} peça${pequenas.length > 1 ? "s" : ""} de valor pequeno com preço a ajustar (risco muito baixo, não pesa): ${nomes(pequenas)}.`);
  const semCusto = k.pecas.filter((p) => p.custo == null).length;
  if (semCusto && m != null) motivos.push(`${semCusto} peça${semCusto > 1 ? "s" : ""} sem custo: lucro indeterminado nelas.`);
  const d = divergenciaTotal(k);
  if (Math.abs(d.diferenca) >= L.divergencia_reais) {
    if (d.explicada) motivos.push(`Itens somam ${reais(d.diferenca)} a mais que o total: é o desconto da OS.`);
    else { if (nivel === "baixo") nivel = "moderado"; motivos.push(`Divergência de ${reais(Math.abs(d.diferenca))} entre a soma dos itens e o total da OS: conferir.`); }
  }
  motivos.push("Saldo antes de impostos, comissão e demais custos (não deduzidos).");
  return {
    chave: "financeiro", titulo: "Financeiro", nivel,
    // Com risco, o cartão mostra o motivo do risco, não a margem da OS que está boa.
    principal: nivel === "baixo" || nivel === "indeterminado" ? motivos[0] : (motivos.find((x) => !/^Margem da OS [\d.,]+%\.$/.test(x)) ?? motivos[0]),
    motivos,
    acao: nivel === "baixo" ? "Nada a fazer." : nivel === "indeterminado" ? "Cadastrar o custo das peças no Bling." : "Ajustar preço das peças indicadas ou justificar.",
    responsavel: "Consultor",
  };
}

export function riscoPrazo(k: Entrada, L: LimitesRisco, hoje: Date): Risco {
  const motivos: string[] = [];
  let nivel: NivelRisco = "baixo";
  const fontes = k.pecas.map((p) => ({ p, f: ondeComprar(p).fonte }));
  const n = (f: string) => fontes.filter((x) => x.f === f);
  const mk = n("makita"), local = n("local"), cotar = n("cotar");
  // Regra do gestor (20/12/2026): Makita com saldo na Makita = risco baixo; máquina de giro
  // (modelo frequente nas OS) tem peça na praça de Manaus = compra local com risco baixo.
  const nOs = k.historico ? k.historico.aprovadas + k.historico.recusadas : 0;
  const giro = nOs >= L.giro_min_os;
  const txtGiro = `máquina de giro (${nOs} OS do modelo em 24 meses), peça costuma ter na praça de Manaus`;
  if (cotar.length) {
    nivel = pior(nivel, giro ? "moderado" : "alto");
    motivos.push(`${cotar.length} peça${cotar.length > 1 ? "s" : ""} sem estoque e sem fornecedor (cotar): ${cotar.map((x) => x.p.nome || x.p.codigo).slice(0, 3).join(", ")}. ${giro ? `Prazo a confirmar, mas ${txtGiro}.` : "Prazo indeterminado."}`);
  }
  if (local.length) {
    if (!giro) nivel = pior(nivel, "moderado");
    motivos.push(`${local.length} de fornecedor local: ${giro ? txtGiro : "prazo indeterminado (não confirmado)"}.`);
  }
  if (mk.length) motivos.push(`${mk.length} da Makita com saldo lá: cerca de 24 h (pedido até 11h), risco baixo.`);
  if (!k.pecas.length) motivos.push("OS sem peças: só serviço.");
  else if (!mk.length && !local.length && !cotar.length) motivos.push("Todas as peças na loja: sem espera.");
  const h = k.pecas.length ? hunterPorPeca(k) : [];
  if (h.length) motivos.push(`Hunter pode cobrir ${h.length} peça${h.length > 1 ? "s" : ""} (conferir na máquina parada).`);
  const idade = idadeDias(k.os.entrada, hoje);
  if (idade != null) {
    if (idade > L.idade_alto_dias) { nivel = pior(nivel, "alto"); motivos.push(`OS antiga: ${idade} dias desde a entrada.`); }
    else if (idade > L.idade_moderado_dias) { nivel = pior(nivel, "moderado"); motivos.push(`OS com ${idade} dias desde a entrada.`); }
  }
  return {
    chave: "prazo", titulo: "Prazo", nivel, principal: motivos[0], motivos,
    acao: cotar.length ? "Cotar as peças sem fornecedor antes de prometer data." : nivel === "baixo" ? "Nada a fazer." : "Confirmar prazo com o fornecedor antes de prometer data.",
    responsavel: cotar.length || local.length ? "PCP" : "Consultor",
  };
}

/**
 * Fechamento = CHANCE DE FECHAR (gestor, 20/12/2026): média ponderada das notas do cliente, da
 * máquina e do financeiro (src/lib/chance-fechar.ts). Alta chance = risco baixo (verde).
 * Acima do limite da máquina nova, o Hunter sugere baixar o valor (sugestão; a OS não muda).
 */
export function riscoFechamento(k: Entrada, L: LimitesRisco, linhas: LinhasMaquina = LINHAS_PADRAO): Risco {
  const c = chanceDeFechar(k, linhas, L);
  const nivel: NivelRisco = c.faixa === "alta" ? "baixo" : c.faixa === "media" ? "moderado" : c.faixa === "baixa" ? "alto" : "indeterminado";
  const motivos = c.notas.map((n) => `${n.titulo}: ${n.nota == null ? "sem dado" : `nota ${n.nota}`} · ${n.motivos.join(" ")}`);
  const h = c.hunter;
  if (h) motivos.push(`Sugestão Hunter: ${h.pecas.length} peça${h.pecas.length > 1 ? "s" : ""} de máquina parada (${h.pecas.map((p) => p.nome || p.codigo).slice(0, 3).join(", ")}) cobrada${h.pecas.length > 1 ? "s" : ""} pelo custo: total cairia para ${reais(h.novoTotal)}${h.pctNova != null ? ` (${h.pctNova}% da nova)` : ""}. Só sugestão.`);
  const principal = c.chance == null ? "Sem dado para estimar a chance de fechar." : `Chance de fechar ${c.chance}%: ${c.notas.filter((n) => n.nota != null).map((n) => `${n.titulo.toLowerCase()} ${n.nota}`).join(", ")}.`;
  return {
    chave: "fechamento", titulo: "Fechamento", nivel, principal, motivos: [principal, ...motivos], chance: c.chance,
    acao: h ? `Avaliar a sugestão do Hunter (total ${reais(h.novoTotal)}) antes de enviar.` : nivel === "alto" ? "Oferecer alternativa (conserto menor ou máquina nova) antes de enviar." : nivel === "moderado" ? "Explicar o valor ao cliente com cuidado." : nivel === "indeterminado" ? "Sem dado: decidir pelo conhecimento do cliente." : "Nada a fazer.",
    responsavel: "Consultor",
  };
}

const SEGURANCA = /seguran|choque|isola|aterr|curto|queim|fuma|incênd|incend/i;

export function riscoTecnico(p: Pick<Parecer, "erroTecnico" | "bloqueia" | "confirmar"> | null): Risco {
  if (!p) return { chave: "tecnico", titulo: "Técnico", nivel: "indeterminado", principal: "A IA não respondeu: sem avaliação técnica.", motivos: ["A IA não respondeu: sem avaliação técnica."], acao: "Revisar de novo ou conferir à mão.", responsavel: "Consultor" };
  const motivos: string[] = [];
  let nivel: NivelRisco = "baixo";
  if (p.bloqueia.length) {
    nivel = p.erroTecnico ? "alto" : "moderado";
    if (p.bloqueia.some((b) => SEGURANCA.test(b))) nivel = "critico";
    motivos.push(...p.bloqueia);
  }
  if (p.confirmar.length) { nivel = pior(nivel, "moderado"); motivos.push(...p.confirmar.map((c) => `Confirmar: ${c}`)); }
  if (!motivos.length) motivos.push("Diagnóstico e peças coerentes segundo a IA.");
  return {
    chave: "tecnico", titulo: "Técnico", nivel, principal: motivos[0], motivos,
    acao: nivel === "baixo" ? "Nada a fazer." : nivel === "critico" ? "Não liberar sem validação do técnico (segurança)." : "Esclarecer o diagnóstico com o técnico antes de enviar.",
    responsavel: "Técnico",
  };
}

/** Os quatro riscos. Em garantia, financeiro e fechamento não se aplicam (sem preço/margem). */
export function radarRiscos(k: Entrada, p: Pick<Parecer, "erroTecnico" | "bloqueia" | "confirmar"> | null, limites: LimitesRisco = LIMITES_PADRAO, hoje = new Date(), linhas: LinhasMaquina = LINHAS_PADRAO): Risco[] {
  const tec = riscoTecnico(p);
  if (k.os.garantia) {
    const nao = (chave: ChaveRisco, titulo: string): Risco => ({ chave, titulo, nivel: "indeterminado", principal: "Garantia: não se aplica.", motivos: ["Garantia: sem preço nem margem."], acao: "Nada a fazer.", responsavel: "—" });
    return [nao("financeiro", "Financeiro"), riscoPrazo(k, limites, hoje), nao("fechamento", "Fechamento"), tec];
  }
  return [riscoFinanceiro(k, limites), riscoPrazo(k, limites, hoje), riscoFechamento(k, limites, linhas), tec];
}

/** O risco que domina (maior nível; empate na ordem financeiro, prazo, fechamento, técnico, mas técnico crítico vence). */
export function riscoDominante(rs: Risco[]): Risco | null {
  let melhor: Risco | null = null;
  for (const r of rs) if (!melhor || PESO[r.nivel] > PESO[melhor.nivel]) melhor = r;
  return melhor && PESO[melhor.nivel] >= 2 ? melhor : null;
}

// ───────────── Plano de ação (BSH Flow v1.0, seção 5) ─────────────

export type EstadoAcao = "pendente" | "andamento" | "feito" | "nao_se_aplica";
export const NOME_ESTADO: Record<EstadoAcao, string> = { pendente: "Pendente", andamento: "Em andamento", feito: "Feito", nao_se_aplica: "Não se aplica" };
export type ItemPlano = { chave: string; texto: string; responsavel: string };

/**
 * Passos na ordem da especificação: confirmar diagnóstico (técnico), conciliar valores
 * (financeiro), validar a alternativa, definir prazo, fechamento e, por último, liberar o
 * orçamento após aprovação humana. Só entram os riscos moderado ou pior (e o indeterminado
 * financeiro, que pede cadastro de custo). Nada é marcado como feito sozinho.
 */
export function planoDeAcao(riscos: Risco[], temAlternativa: boolean): ItemPlano[] {
  const r = (c: ChaveRisco) => riscos.find((x) => x.chave === c);
  const pesa = (x: Risco | undefined) => !!x && (PESO[x.nivel] >= 2 || (x.chave === "financeiro" && x.nivel === "indeterminado" && x.principal.includes("custo")));
  const plano: ItemPlano[] = [];
  for (const c of ["tecnico", "financeiro"] as ChaveRisco[]) { const x = r(c); if (pesa(x)) plano.push({ chave: c, texto: x!.acao, responsavel: x!.responsavel }); }
  if (temAlternativa) plano.push({ chave: "alternativa", texto: "Validar a composição alternativa com o técnico.", responsavel: "Consultor" });
  for (const c of ["prazo", "fechamento"] as ChaveRisco[]) { const x = r(c); if (pesa(x)) plano.push({ chave: c, texto: x!.acao, responsavel: x!.responsavel }); }
  plano.push({ chave: "liberar", texto: "Liberar o orçamento após aprovação humana.", responsavel: "Consultor" });
  return plano;
}
