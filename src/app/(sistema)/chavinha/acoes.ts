"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { atualizarResumoAoAbrir } from "../resumo/acoes";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { carregarPainel } from "../painel/dados";
import { doCliente, nomesParecidos, umaLetra, MAX_OS_POR_PERGUNTA, type ClienteParecido, type OsDoCliente, type RespostaOs } from "@/lib/chavinha";
import { entraNaConsulta, fraseDaLista, lerConsulta, situacaoParecida, situacaoPorChave, type Consulta, type Opcao } from "@/lib/chavinha-consultas";
import { INSTRUCOES_CHAVINHA, INSTRUCOES_SOBRE_OS, lerInterpretacao, LIMITE_CHAVINHA_USD, PADRAO_CHAVINHA, textoDaPergunta, type Interpretacao, type Turno } from "@/lib/chavinha-ia";
import { combinaNome, dataCurta, fraseDasContas, intervaloDaConsulta, lerConsultaFin, pedidoEmPalavras, textoDoIntervalo, type ConsultaFin, type LinhaFin } from "@/lib/chavinha-financeiro";
import { darNomes, lerCaixa, lerContas, lerDetalhes, lerVendas, MuitasLinhas } from "@/lib/financeiro-bling";
import { filtroSemAcento, MAX_PECAS, palavrasDaPeca, servePeca, type RespostaEstoque } from "@/lib/chavinha-estoque";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { chaveCodigo } from "@/lib/makita";
import { podeVerFinanceiro } from "@/lib/financeiro-acesso";
import { ErroBling } from "@/lib/bling";
import { travarNumeros } from "@/lib/assistente-gerencia";
import { perguntarIA } from "@/lib/ia-porta";
import { inicioDoMesManaus, semDadosPessoais } from "@/lib/ia-precos";
import { hojeManaus } from "@/lib/atendimento";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { NOME_TIPO, nomeDia, diaDe, diaDoIso, quando } from "@/lib/oficina";
import { verOs } from "@/lib/oficina-visao";

// Chavinha responde sobre uma OS pelo número (gestor, 24/12/2026). Sem IA e só leitura:
// usa o mesmo Resumo da OS, relido do Bling se a cópia tem mais de 1 minuto. Nada é gravado
// no Bling e nada vai ao cliente. PCP não vê valores.

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const curto = (t: string, max: number) => {
  const limpo = t.replace(/\s+/g, " ").trim();
  return limpo.length > max ? `${limpo.slice(0, max).replace(/\s+\S*$/, "")}…` : limpo;
};

export type RespostaChavinha = { os: RespostaOs[]; naoAchei: string[]; falhou: string[] };

export async function consultarOs(numeros: string[]): Promise<RespostaChavinha> {
  const usuario = await usuarioAtual();
  const verValores = usuario.perfil !== "pcp";
  const pedidos = [...new Set((Array.isArray(numeros) ? numeros : []).map(String))].filter((n) => /^\d{4,8}$/.test(n)).slice(0, MAX_OS_POR_PERGUNTA);
  const saida: RespostaChavinha = { os: [], naoAchei: [], falhou: [] };
  if (!pedidos.length) return saida;

  const { data, error } = await clienteAdmin().from("os_bling").select("bling_id, numero").in("numero", pedidos).order("bling_id", { ascending: false });
  if (error) return { ...saida, falhou: pedidos };

  await Promise.all(pedidos.map(async (numero) => {
    const iguais = (data ?? []).filter((o) => String(o.numero) === numero);
    if (!iguais.length) { saida.naoAchei.push(numero); return; }
    try {
      const { resumo: r, aviso } = await atualizarResumoAoAbrir(Number(iguais[0].bling_id));
      if (r.tipo !== "ok") { saida.falhou.push(numero); return; }
      const d = r.dados;
      // Sem registro da mudança de situação, não afirma há quanto tempo: mostra a data de entrada.
      const ha = r.aberta && !d.estimado && d.dias
        ? ` há ${d.dias} ${d.uteis ? (d.dias === 1 ? "dia útil" : "dias úteis") : d.dias === 1 ? "dia" : "dias"}` : "";
      const pecas = r.itens.filter((i) => i.tipo === "peca").map((i) => `${i.quantidade > 1 ? `${i.quantidade} ` : ""}${curto(i.nome ?? i.codigo ?? "peça", 60)}`);
      const linhas = [
        { rotulo: "Máquina", valor: r.maquina },
        { rotulo: "Cliente", valor: r.cliente.nome },
        ...(d.entrada ? [{ rotulo: "Entrada", valor: d.entrada.split("-").reverse().join("/") }] : []),
        { rotulo: "Técnico", valor: curto(r.obs.tecnico, 280) || "Ainda não escreveu nada" },
        { rotulo: "Peças", valor: pecas.length ? `${pecas.slice(0, 6).join(", ")}${pecas.length > 6 ? ` e mais ${pecas.length - 6}` : ""}` : "Nenhuma na OS" },
      ];
      if (verValores && r.aberta) linhas.push({ rotulo: "Falta receber", valor: d.falta == null ? "Sem valor na OS" : reais(d.falta) });
      const avisos: string[] = [];
      if (verValores && r.aberta && d.conferir) avisos.push("As observações falam em pagamento sem um valor claro. Confira antes de cobrar.");
      if (iguais.length > 1) avisos.push(`O Bling tem ${iguais.length} OS com este número. Mostrei a mais nova.`);
      if (aviso) avisos.push(aviso);
      saida.os.push({ numero, blingId: r.blingId, frase: `A ${numero} está em ${r.situacao}${ha}.`, linhas, avisos });
    } catch {
      saida.falhou.push(numero);
    }
  }));
  saida.os.sort((a, b) => pedidos.indexOf(a.numero) - pedidos.indexOf(b.numero));
  return saida;
}

// ---------- OS não finalizadas de um cliente (gestor, 25/12/2026) ----------

const MAX_CLIENTES = 8;

export type RespostaCliente =
  | { tipo: "lista"; cliente: string; os: OsDoCliente[] }
  | { tipo: "escolher"; clientes: ClienteParecido[]; total: number; parecido: boolean }
  /** O nome é de alguém da oficina: a pergunta segue para consultarLista(). */
  | { tipo: "oficina"; nome: string }
  | { tipo: "nada" };

type Aberta = { bling_id: number; numero: string; data: string | null; data_prevista: string | null; situacao_nome: string | null; equipamento: string | null; cliente_id: string | null; contato: string | null };

/** Todas as não finalizadas da cópia do Bling, com o nome do contato (vale para OS sem cliente ligado). */
async function lerAbertas(): Promise<Aberta[]> {
  const todas: Aberta[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await clienteAdmin()
      .from("os_bling")
      .select("bling_id, numero, data, data_prevista, situacao_nome, equipamento, cliente_id, contato:bruto->contato->>nome")
      .not("situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`)
      .order("bling_id")
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    todas.push(...((data ?? []) as unknown as Aberta[]));
    if (!data || data.length < 1000) return todas;
  }
}

/** As não finalizadas da cópia do Bling com o cálculo do Painel e o nome do cliente de cada uma. */
async function juntarAbertas() {
  const [painel, abertas] = await Promise.all([carregarPainel(), lerAbertas()]);
  const noPainel = new Map(painel.lista.map((o) => [Number(o.bling_id), o]));
  return abertas.map((o) => {
    const p = noPainel.get(Number(o.bling_id));
    const cliente = (p?.cliente_id && p.cliente !== "Cliente não ligado" ? p.cliente : o.contato)?.trim() || "";
    return { o, p, cliente, chave: o.cliente_id ?? `contato:${cliente.toLowerCase()}` };
  });
}
type Item = Awaited<ReturnType<typeof juntarAbertas>>[number];

function linhaDaOs({ o, p }: Item): Omit<OsDoCliente, "falta"> {
  const entrada = o.data ? `entrou em ${o.data.slice(0, 10).split("-").reverse().join("/")}` : "";
  // Sem registro da mudança de situação, não afirma há quanto tempo: mostra a data de entrada.
  const tempo = p && !p.estimado && p.dias ? `há ${p.dias} ${p.dias === 1 ? "dia" : "dias"}${p.uteis ? (p.dias === 1 ? " útil" : " úteis") : ""}` : entrada;
  return { numero: o.numero, blingId: Number(o.bling_id), maquina: p?.maquina ?? curto(o.equipamento ?? "", 80), situacao: p?.situacao ?? o.situacao_nome ?? "Sem situação", tempo };
}

/** Nomes da oficina (Janderson, Adayan...), do cadastro da equipe. */
async function nomesDaOficina(): Promise<string[]> {
  const { data } = await clienteAdmin().from("oficina_equipe").select("nome").eq("ativo", true);
  return (data ?? []).map((x) => String(x.nome));
}
const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const mesmaPessoa = (nome: string, pedido: string) => limpo(nome) === limpo(pedido) || limpo(nome).split(/\s+/)[0] === limpo(pedido);

/**
 * Lista as OS não finalizadas do cliente, com o mesmo cálculo do Painel. Só leitura.
 * Nome que serve para mais de um cliente nunca mistura: devolve os nomes para escolher (chave).
 */
export async function consultarCliente(nome: string, chave?: string): Promise<RespostaCliente> {
  const usuario = await usuarioAtual();
  const verValores = usuario.perfil !== "pcp";
  const pedido = String(nome ?? "").slice(0, 120);
  const daOficina = chave ? undefined : (await nomesDaOficina()).find((n) => mesmaPessoa(n, pedido));
  if (daOficina) return { tipo: "oficina", nome: daOficina };
  const itens = await juntarAbertas();
  const exatas = doCliente(pedido, itens);
  // Só parecido (letra trocada): nunca responde direto, a pessoa confirma o cliente.
  const parecido = !exatas.length;
  const achadas = parecido ? nomesParecidos(pedido, itens) : exatas;
  const porCliente = new Map<string, typeof achadas>();
  for (const i of achadas) porCliente.set(i.chave, [...(porCliente.get(i.chave) ?? []), i]);
  if (!porCliente.size) return { tipo: "nada" };

  const escolhido = chave ? porCliente.get(chave) : porCliente.size === 1 && !parecido ? achadas : undefined;
  if (chave && !escolhido) return { tipo: "nada" };
  if (!escolhido) {
    const clientes = [...porCliente].map(([c, l]) => ({ chave: c, nome: l[0].cliente, quantas: l.length, numeros: l.slice(-3).reverse().map((i) => i.o.numero) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return { tipo: "escolher", clientes: clientes.slice(0, MAX_CLIENTES), total: clientes.length, parecido };
  }

  const os = escolhido
    .sort((a, b) => (a.o.data ?? "9").localeCompare(b.o.data ?? "9") || Number(a.o.bling_id) - Number(b.o.bling_id))
    .map((i): OsDoCliente => {
      const { p } = i;
      const falta = !verValores || !p ? null : p.conferirPagamento ? "Conferir pagamento" : p.falta == null ? "Sem valor na OS" : p.falta > 0 ? `Falta receber ${reais(p.falta)}` : p.valor ? "Pago" : "Sem valor na OS";
      return { ...linhaDaOs(i), falta };
    });
  return { tipo: "lista", cliente: escolhido[0].cliente, os };
}

// ---------- Lista de OS por situação, saída, oficina, máquina e cliente (gestor, 25/12/2026) ----------

const MAX_LISTA = 100;

export type RespostaLista =
  | { tipo: "lista"; texto: string; os: OsDoCliente[] }
  /** O nome serve a mais de um: a pessoa escolhe. */
  | { tipo: "escolher"; texto: string; opcoes: Opcao[] }
  | { tipo: "sem_nome"; texto: string; opcoes: Opcao[] }
  | { tipo: "erro"; texto: string };

/**
 * Roda o filtro com as regras que já existem: situação do Bling, botões do Painel de OS do PCP (verOs) e
 * programação da oficina. Só leitura e sem valores. Todo filtro usado aparece na frase da resposta.
 */
export async function consultarLista(pedido: Consulta): Promise<RespostaLista> {
  await usuarioAtual();
  const c = lerConsulta(pedido);
  if (!c) return { tipo: "erro", texto: "Não entendi o que procurar. Escreva de outro jeito." };
  const hoje = hojeManaus();
  const [itens, { of, q }] = await Promise.all([juntarAbertas(), quadroDaOficina()]);
  const porId = new Map(of.entrada.os.map((o) => [o.id, verOs(o, q)]));
  // Sem os dados da oficina, "nenhuma" seria mentira.
  if ((of.erro || of.semSql) && (c.quem?.papel === "oficina" || c.situacoes.some((x) => "grupo" in situacaoPorChave(x)!))) {
    return { tipo: "erro", texto: "Não consegui ler o Painel da oficina agora. Tente de novo." };
  }

  let daPessoa: Map<number, string> | null = null, base = itens, de: string | null = null;
  if (c.quem) {
    const { nome, papel, chave } = c.quem;
    const pessoa = papel === "cliente" ? undefined : of.entrada.equipe.find((p) => mesmaPessoa(p.nome, nome));
    const clientes = pessoa && papel === "oficina" ? [] : chave ? itens.filter((i) => i.chave === chave) : doCliente(nome, itens);
    const porCliente = new Map(clientes.map((i) => [i.chave, i.cliente]));
    if (pessoa && porCliente.size) {
      return { tipo: "escolher", texto: `${pessoa.nome} da oficina ou um cliente com esse nome?`, opcoes: [
        { texto: `${pessoa.nome}, da oficina`, consulta: { ...c, quem: { nome: pessoa.nome, papel: "oficina" } } },
        { texto: `Cliente ${nome}`, consulta: { ...c, quem: { nome, papel: "cliente" } } },
      ] };
    }
    if (pessoa) {
      daPessoa = new Map((q.pl.por[pessoa.id] ?? []).map((s) => [s.id, `${NOME_TIPO[s.t]} ${s.fazendo ? "agora" : quando(s.s, of.entrada.agora)}`]));
      base = itens.filter((i) => daPessoa!.has(Number(i.o.bling_id)));
      de = `na programação de ${pessoa.nome}`;
    } else if (porCliente.size > 1) {
      const l = [...porCliente].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
      return { tipo: "escolher", texto: `Achei ${l.length} clientes com esse nome e OS não finalizada. Qual deles?${l.length > MAX_CLIENTES ? ` Mostro ${MAX_CLIENTES}. Se não for nenhum destes, escreva também o sobrenome.` : ""}`,
        opcoes: l.slice(0, MAX_CLIENTES).map(([k, n]) => ({ texto: n, consulta: { ...c, quem: { nome: n, papel: "cliente", chave: k } } })) };
    } else if (porCliente.size === 1) {
      base = clientes;
      de = `de ${clientes[0].cliente}`;
    } else {
      const parecida = situacaoParecida(nome, umaLetra);
      const sem: Consulta = { ...c, quem: null };
      const resta = lerConsulta(sem);
      return { tipo: "sem_nome", texto: `Não reconheci "${nome}" como cliente com OS não finalizada nem como alguém da oficina.${parecida ? " Seria isto?" : resta ? " Quer ver a lista sem essa parte?" : ""}`,
        opcoes: parecida ? [{ texto: parecida }] : resta ? [{ texto: fraseDaLista(2, resta, hoje, null).replace(/^São 2 OS/, "OS").replace(/:$/, ""), consulta: resta }] : [] };
    }
  }

  const dataBoa = (d: string | null) => (d && !d.startsWith("0000") ? d.slice(0, 10) : null);
  const achadas = base.map((i) => ({ i, saida: dataBoa(i.o.data_prevista) })).filter(({ i, saida }) => entraNaConsulta({
    situacao: i.o.situacao_nome ?? "", grupos: porId.get(Number(i.o.bling_id))?.grupos ?? [], saida,
    maquina: `${i.p?.maquina ?? ""} ${i.p?.marca ?? ""} ${i.o.equipamento ?? ""}`, dias: i.p?.dias ?? null,
  }, c, hoje));
  const ordemPessoa = daPessoa ? [...daPessoa.keys()] : [];
  achadas.sort((a, b) =>
    (c.ordem === "tempo" ? (b.i.p?.dias ?? -1) - (a.i.p?.dias ?? -1) : daPessoa ? ordemPessoa.indexOf(Number(a.i.o.bling_id)) - ordemPessoa.indexOf(Number(b.i.o.bling_id)) : 0)
    || (a.saida ?? "9").localeCompare(b.saida ?? "9") || Number(a.i.o.bling_id) - Number(b.i.o.bling_id));
  const dia = diaDe(of.entrada.agora);
  const os = achadas.slice(0, MAX_LISTA).map(({ i, saida }): OsDoCliente => ({
    ...linhaDaOs(i), falta: null, cliente: i.cliente || "Cliente sem nome",
    saida: [daPessoa?.get(Number(i.o.bling_id)), saida ? `sai ${nomeDia(diaDoIso(saida), dia)}` : "sem data de saída"].filter(Boolean).join(" · "),
  }));
  const estimadas = c.minDias || c.ordem === "tempo" ? achadas.filter(({ i }) => i.p?.estimado).length : 0;
  const nota = estimadas ? ` Em ${estimadas} delas não há registro de quando mudou de situação: contei da entrada na loja.` : "";
  return { tipo: "lista", texto: fraseDaLista(achadas.length, c, hoje, de, os.length).replace(/:$/, nota ? `.${nota}` : ":"), os };
}

/** Peça pelo código ou pelo nome: a cópia do cadastro acha, o Bling diz o saldo de agora. Só leitura, sem preço. */
export async function consultarEstoque(peca: string): Promise<RespostaEstoque> {
  await usuarioAtual();
  const palavras = palavrasDaPeca(String(peca ?? "").slice(0, 120)), codigo = palavras.length === 1 && /\d/.test(palavras[0]) ? palavras[0].toUpperCase() : null;
  if (!palavras.length) return { texto: "Qual peça? Escreva o nome ou o código.", pecas: [] };
  let q = clienteAdmin().from("estoque_pecas").select("codigo, nome, saldo, local").neq("codigo", "");
  for (const p of palavras) q = codigo ? q.or(`codigo.ilike.${filtroSemAcento(p)},nome.ilike.${filtroSemAcento(p)}`) : q.ilike("nome", filtroSemAcento(p));
  const { data, error } = await q.order("saldo", { ascending: false }).limit(400);
  if (error && !codigo) return { texto: "Não consegui procurar no estoque agora. Tente de novo.", pecas: [] };
  const achadas = (data ?? []).map((x) => ({ codigo: String(x.codigo), nome: String(x.nome), saldo: Number(x.saldo), local: String(x.local ?? "").trim() }))
    .filter((x) => servePeca(x, palavras) || (codigo && chaveCodigo(x.codigo) === chaveCodigo(codigo)))
    .sort((a, b) => Number(b.saldo > 0) - Number(a.saldo > 0) || a.nome.length - b.nome.length);
  const pecas = achadas.slice(0, MAX_PECAS), nomes = `"${palavras.join(" ")}"`;
  let aviso = "";
  try {
    const agora = await produtosPorCodigo(pecas.length ? pecas.map((p) => p.codigo) : codigo ? [codigo] : []);
    // Cadastrada hoje no Bling: ainda não está na cópia.
    if (!pecas.length) for (const p of agora.values()) pecas.push({ codigo: p.codigo, nome: p.nome, saldo: p.saldo, local: "" });
    else for (const p of pecas) p.saldo = agora.get(chaveCodigo(p.codigo))?.saldo ?? p.saldo;
  } catch {
    aviso = " O Bling não respondeu: o saldo é o da última leitura do dia.";
  }
  if (!pecas.length) return { texto: `Não achei ${nomes} no cadastro do Bling. Tente o código ou menos palavras.`, pecas };
  return { texto: `${achadas.length > pecas.length ? `Achei ${achadas.length === 400 ? "muitas peças" : `${achadas.length} peças`} com ${nomes}. Mostro ${pecas.length}, primeiro as que têm saldo.` : `Achei ${pecas.length === 1 ? "esta peça" : `${pecas.length} peças`} com ${nomes}:`}${aviso}`, pecas };
}

// ---------- Financeiro: só o gestor e quem ele liberou (gestor, 25/12/2026) ----------

const MAX_LINHAS_FIN = 60, COM_HISTORICO = 10, MAX_DETALHES = 30, MAX_DESCRICAO = 45;
const somaReais = (l: number[]) => reais(l.reduce((s, v) => s + Math.round(v * 100), 0) / 100);

export type RespostaFin = { ok: true; texto: string; linhas: LinhaFin[]; resumo: string } | { ok: false; texto: string };

/** A permissão é conferida aqui, antes de qualquer leitura. A IA nunca passa por esta função. */
export async function consultarFinanceiro(pedido: ConsultaFin): Promise<RespostaFin> {
  const usuario = await usuarioAtual();
  if (!(await podeVerFinanceiro(usuario))) return { ok: false, texto: "Informação de financeiro só aparece para o gestor e para quem ele liberou." };
  const c = lerConsultaFin(pedido);
  if (!c) return { ok: false, texto: "Não entendi o que procurar no financeiro. Escreva de outro jeito." };
  const hoje = hojeManaus();
  const i = intervaloDaConsulta(c, hoje);
  if (i.de > i.ate) return { ok: false, texto: "Conta com vencimento daqui para a frente ainda não está atrasada. Pergunte pelas contas em aberto." };
  const pronta = (texto: string, linhas: LinhaFin[]): RespostaFin => ({
    ok: true, texto: linhas.length > MAX_LINHAS_FIN ? `${texto} Mostro as ${MAX_LINHAS_FIN} primeiras.` : texto, linhas: linhas.slice(0, MAX_LINHAS_FIN), resumo: pedidoEmPalavras(c, hoje),
  });
  const de = c.nome ? ` de "${c.nome}"` : "";
  try {
    if (c.assunto === "os") {
      const abertas = (await juntarAbertas()).filter((x) => x.p && (!c.nome || combinaNome(x.cliente, c.nome)));
      // Recusada não é dinheiro a receber: o valor da OS é o do orçamento que o cliente não quis.
      const RECUSADAS = ["nao_aprovada", "montar", "remontado", "inviavel"], CERTAS = ["servico_concluido", "aprovada", "em_andamento", "aguardando_peca", "aguardando_componentes"];
      const comSaldo = abertas.filter((x) => (x.p!.falta ?? 0) > 0 && !RECUSADAS.includes(x.p!.chave));
      const certas = comSaldo.filter((x) => CERTAS.includes(x.p!.chave)), talvez = comSaldo.filter((x) => !CERTAS.includes(x.p!.chave));
      const somaFalta = (l: typeof comSaldo) => somaReais(l.map((x) => x.p!.falta!));
      const linhas = (l: typeof comSaldo) => {
        const por = new Map<string, typeof comSaldo>();
        for (const x of l) por.set(x.p!.situacao, [...(por.get(x.p!.situacao) ?? []), x]);
        return [...por].map(([titulo, y]) => ({ titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), detalhe: `${y.length} OS`, valor: somaFalta(y), t: y.reduce((s, x) => s + x.p!.falta!, 0) }))
          .sort((m, n) => n.t - m.t).map(({ titulo, detalhe, valor }): LinhaFin => ({ titulo, detalhe, valor }));
      };
      const conferir = certas.filter((x) => x.p!.conferirPagamento).length;
      return pronta([
        certas.length ? `Falta receber ${somaFalta(certas)} em ${certas.length} OS${de} já ${certas.length === 1 ? "aprovada ou pronta" : "aprovadas ou prontas"}.` : `Nenhuma OS aprovada ou pronta${de} com valor a receber.`,
        talvez.length && `Orçamentos ainda sem aprovação (${talvez.length} OS) somam ${somaFalta(talvez)}.`,
        "As recusadas ficam fora.", conferir && `Em ${conferir} das aprovadas ou prontas, o pagamento precisa ser conferido.`,
      ].filter(Boolean).join(" "), [...linhas(certas), ...linhas(talvez)]);
    }
    if (c.assunto === "vendas") {
      const l = (await lerVendas(i)).filter((v) => !c.nome || combinaNome(v.cliente, c.nome)).sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);
      return pronta(l.length ? `${l.length} ${l.length === 1 ? "pedido" : "pedidos"} de venda${de} ${textoDoIntervalo(i)}, total de ${somaReais(l.map((v) => v.total))}. Sem os cancelados e sem as OS.` : `Nenhum pedido de venda${de} ${textoDoIntervalo(i)}. As OS não entram nesta conta.`,
        l.map((v) => ({ titulo: v.cliente || "Sem nome", detalhe: `Pedido ${v.numero} · ${dataCurta(v.data)}`, valor: reais(v.total) })));
    }
    if (c.assunto === "caixa") {
      const l = (await lerCaixa(i)).filter((x) => !c.nome || combinaNome(`${x.nome} ${x.descricao}`, c.nome)).sort((a, b) => b.data.localeCompare(a.data));
      const soma = (entrada: boolean) => somaReais(l.filter((x) => x.entrada === entrada).map((x) => x.valor));
      return pronta(l.length ? `Caixas e bancos ${textoDoIntervalo(i)}${de}: entraram ${soma(true)} e saíram ${soma(false)}. Transferência entre contas da loja conta nos dois lados, e isto não é o saldo do banco.` : `Nenhum lançamento${de} em caixas e bancos ${textoDoIntervalo(i)}.`,
        l.map((x) => ({ titulo: x.nome || x.descricao || "Sem descrição", detalhe: [x.entrada ? "Entrada" : "Saída", dataCurta(x.data), x.conta, x.nome && x.descricao ? curto(x.descricao, 60) : ""].filter(Boolean).join(" · "), valor: `${x.entrada ? "" : "− "}${reais(x.valor)}` })));
    }

    const quitadas = c.situacao === "quitado";
    let contas = (await lerContas(c.assunto, quitadas, i)).sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.id - b.id);
    if (contas.length) await darNomes(contas);
    // "aluguel" e "salário" costumam estar na descrição, que só vem no detalhe de cada conta.
    let porDescricao = new Map<number, { saldo?: number; historico?: string }>(), procurouDescricao = true;
    if (c.nome) {
      const peloNome = contas.filter((x) => combinaNome(x.nome, c.nome!));
      if (peloNome.length) contas = peloNome;
      else if (contas.length <= MAX_DESCRICAO) {
        porDescricao = await lerDetalhes(c.assunto, contas.map((x) => x.id));
        contas = contas.filter((x) => combinaNome(porDescricao.get(x.id)?.historico ?? "", c.nome!));
      } else { contas = []; procurouDescricao = false; }
    }
    // Paga em parte: só o saldo ainda é devido, e ele só vem no detalhe da conta.
    const parciais = contas.filter((x) => x.parcial).map((x) => x.id);
    const ids = [...new Set([...parciais.slice(0, MAX_DETALHES), ...contas.slice(0, COM_HISTORICO).map((x) => x.id)])].filter((id) => !porDescricao.has(id));
    const det = new Map([...porDescricao, ...await lerDetalhes(c.assunto, ids)]);
    let semSaldo = 0;
    for (const x of contas) if (x.parcial) { const s = det.get(x.id)?.saldo; if (typeof s === "number") x.valor = s; else semSaldo++; }
    const nota = semSaldo ? ` ${semSaldo} já ${semSaldo === 1 ? "teve" : "tiveram"} pagamento em parte e ${semSaldo === 1 ? "entra" : "entram"} aqui pelo valor cheio.` : "";
    const semNome = procurouDescricao ? "" : " Procurei só pelo nome de quem recebe ou paga. Para eu olhar também a descrição, pergunte por um período menor, como este mês.";
    return pronta(fraseDasContas(c, contas, hoje) + nota + semNome, contas.map((x) => ({
      titulo: x.nome || "Sem nome no Bling",
      detalhe: [curto(det.get(x.id)?.historico ?? "", 60), `vence ${dataCurta(x.vencimento)}`, x.parcial ? "paga em parte" : ""].filter(Boolean).join(" · "),
      valor: reais(x.valor), atrasada: !quitadas && x.vencimento < hoje,
    })));
  } catch (e) {
    if (e instanceof MuitasLinhas) return { ok: false, texto: "Tem conta demais nesse período para somar de uma vez. Pergunte por um período menor." };
    if (e instanceof ErroBling && (e.status === 401 || e.status === 403)) {
      return { ok: false, texto: `O Bling ainda não liberou ${c.assunto === "pagar" ? "Contas a Pagar" : "esta consulta"} para o sistema. O gestor libera no aplicativo do Bling e conecta de novo no Diagnóstico.` };
    }
    console.error("chavinha financeiro", e instanceof Error ? e.message : e);
    return { ok: false, texto: "Não consegui ler o financeiro no Bling agora. Tente de novo em instantes." };
  }
}

// ---------- IA: só quando as regras não entendem a frase ----------

const lerTurnos = (h: unknown): Turno[] => (Array.isArray(h) ? h : []).slice(-6).map((t) => ({
  quem: t?.quem === "chavinha" ? "chavinha" as const : "pessoa" as const, texto: semDadosPessoais(String(t?.texto ?? "")).slice(0, 300),
}));

/** Chama a porta de IA dentro do limite próprio da Chavinha. null = sem IA agora; quem chama segue com as regras. */
async function chamarIA(instrucoes: string, texto: string, usuarioId: string): Promise<string | null> {
  try {
    const admin = clienteAdmin();
    // Soma em páginas: a leitura do banco vem de 1000 em 1000.
    let gasto = 0;
    for (let de = 0; ; de += 1000) {
      const { data, error } = await admin.from("ia_chamadas").select("custo_usd").eq("tarefa", "chavinha").eq("origem", "uso").gte("criado_em", inicioDoMesManaus()).order("id").range(de, de + 999);
      if (error) return null;
      gasto += (data ?? []).reduce((s, x) => s + (Number(x.custo_usd) || 0), 0);
      if (!data || data.length < 1000) break;
    }
    if (gasto >= LIMITE_CHAVINHA_USD) return null;
    const r = await perguntarIA({ tarefa: "chavinha", instrucoes, texto, usuarioId, padrao: PADRAO_CHAVINHA, tempoMs: 20_000 });
    return r.ok ? r.texto : null;
  } catch (e) {
    console.error("chavinha ia", e instanceof Error ? e.message : e);
    return null;
  }
}

/** A IA lê a frase e escolhe a consulta. Não vê dado nenhum do sistema, só a frase e o fim da conversa. */
export async function interpretar(pergunta: string, historico: Turno[]): Promise<Interpretacao | null> {
  const usuario = await usuarioAtual();
  const texto = semDadosPessoais(String(pergunta ?? "").trim()).slice(0, 600);
  if (!texto) return null;
  const turnos = lerTurnos(historico);
  const bruto = await chamarIA(INSTRUCOES_CHAVINHA, textoDaPergunta(texto, turnos, await nomesDaOficina(), hojeManaus()), usuario.id);
  return bruto ? lerInterpretacao(bruto, [texto, ...turnos.map((t) => t.texto)].join(" ")) : null;
}

/** Pergunta específica sobre OS: o cartão de sempre e, se a IA puder, uma frase que responde só com o que está nele. */
export async function perguntarSobreOs(pergunta: string, numeros: string[]): Promise<RespostaChavinha & { frase: string | null }> {
  const usuario = await usuarioAtual();
  const r = await consultarOs(numeros);
  if (!r.os.length) return { ...r, frase: null };
  // O nome do cliente não vai para a IA: não é preciso para responder.
  const dados = r.os.map((o) => [o.frase, ...o.linhas.filter((l) => l.rotulo !== "Cliente").map((l) => `${l.rotulo}: ${semDadosPessoais(l.valor)}`), ...o.avisos].join("\n")).join("\n\n");
  const texto = semDadosPessoais(String(pergunta ?? "").trim()).slice(0, 600);
  const bruto = await chamarIA(INSTRUCOES_SOBRE_OS, `Dados do sistema:\n${dados}\n\nPergunta: ${texto}`, usuario.id);
  return { ...r, frase: bruto ? travarNumeros(bruto.slice(0, 600), `${texto}\n${dados}`).texto.trim() || null : null };
}
