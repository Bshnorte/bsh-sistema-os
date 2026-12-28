import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { saldosBling } from "@/lib/makita-bling";
import { type Reservas, textoEstoqueLivre } from "@/lib/reservas";
import { carregarReservas } from "@/lib/reservas-servidor";
import { chaveCodigo } from "@/lib/makita";
import { acharVersoes, chaveModelo } from "@/lib/biblioteca";
import { versoesAtivas } from "@/lib/biblioteca-servidor";
import { consultarDePara, linhaDePara } from "@/lib/de-para-servidor";
import { chaveDePara, codigosNaPergunta, pecaParecidaNaVista } from "@/lib/de-para";
import { carregarParadas, comPecas } from "@/app/(sistema)/hunter/dados";
import { semDadosPessoais, type Tarefa } from "@/lib/ia-precos";

// Instruções de cada tarefa e os 12 casos reais do teste cego (aprovados pelo gestor
// em 16/12/2026). Os dois provedores recebem EXATAMENTE as mesmas instruções e dados.
// Só leitura: os dados vêm do nosso banco (cópia do Bling), do saldo do Bling na hora
// e do texto público dos catálogos Makita. Celular, CPF e endereço não são enviados.

const BASE = [
  "Você é o assistente interno da BSH Norte, assistência técnica e loja de ferramentas elétricas Makita e Bosch em Manaus.",
  "Quem pergunta é um atendente ou o gestor da loja, não o cliente.",
  "Responda em português do Brasil, curto e direto: no máximo 10 linhas ou uma lista curta.",
  "Use SOMENTE os dados enviados. Se a resposta não estiver nos dados, diga \"Não achei nos dados\" e o que faltaria.",
  "Nunca invente código de peça, preço, prazo, estoque ou especificação.",
  "Cite a fonte de cada informação entre colchetes, por exemplo [OS 94616], [Bling: saldo], [Catálogo de Produtos Makita 2026, p. 83].",
  "Você só lê e sugere: não diga que alterou, gravou ou enviou nada.",
  "Quando um código de peça vier marcado [De/para], recomende o código ATUAL indicado e cite a fonte da troca. Se vier \"conferir\", diga que as fontes divergem.",
  "Quando vier [Vista ...] dizendo que a peça não está na vista da versão, avise que pode ser peça de outra versão da máquina e sugira o código da vista, pedindo ao técnico para confirmar.",
].join("\n");

export const INSTRUCOES: Record<Tarefa, string> = {
  chavinha: `${BASE}

Tarefa: responder consultas sobre ordens de serviço (OS).
Regras da loja: o prazo de conserto é de 4 dias úteis contados da APROVAÇÃO do orçamento pelo cliente.
As situações vêm do Bling. Use as datas do histórico de situações quando houver.`,
  revisao: `${BASE}

Tarefa: revisar uma OS orçada antes de o orçamento ir ao cliente.
Liste só ALERTAS objetivos, cada um com a peça e o motivo, por exemplo:
- peça que parece não servir no modelo ou na tensão da máquina;
- a mesma peça lançada duas vezes ou em duas tensões;
- quantidade estranha;
- peça sem saldo na loja (saldo 0 ou não cadastrada no Bling);
- valor da peça muito diferente do valor de venda do cadastro;
- código antigo ou substituído (marcado [De/para]): diga qual é o código atual;
- peça que não está na vista explodida da versão da máquina (marcada [Vista ...]).
Se não houver alerta, responda "Sem alertas". Termine com uma linha de resumo.`,
  hunter: `${BASE}

Tarefa: sugerir máquinas paradas na loja que podem doar peças ou ser remontadas, para comprar menos.
Ordem de preferência das doadoras pela situação: 1 Montar equipamento, 2 Orçada, 3 Remontado sem conserto,
4 Não aprovada, 5 Aguardando aprovação, 6 Sucata e teste.
Uma peça é "boa provável" numa doadora quando ela NÃO foi orçada para troca naquela OS.
A tensão precisa bater (127V com 127V, 220V com 220V), salvo peça mecânica.
É só sugestão: não dá baixa em estoque.`,
  tecnico: `${BASE}

Tarefa: tirar dúvidas técnicas de máquina, acessório, consumível e peça, a partir de páginas de catálogo.
Para disco: confira diâmetro, furo e rotação máxima do disco (precisa ser maior ou igual à rotação da máquina).
Para broca e cinzel: confira o encaixe (SDS-Plus, SDS-Max, mandril) e a capacidade da máquina.
Se o modelo não aparecer nas páginas, diga que não está no catálogo atual.`,
  // As instruções reais do assistente ficam em src/lib/assistente-gerencia.ts (duas etapas: escolher consulta e escrever).
  gerencia: `${BASE}

Tarefa: responder perguntas do gestor sobre a loja usando só o resultado das consultas prontas do sistema.`,
};

export type Caso = { id: string; tarefa: Tarefa; titulo: string; pergunta: string };

export const CASOS: Caso[] = [
  { id: "chavinha-94616", tarefa: "chavinha", titulo: "Situação da OS 94616", pergunta: "Como está a OS 94616 e qual a previsão de finalização?" },
  { id: "chavinha-95024", tarefa: "chavinha", titulo: "Peças da OS 95024", pergunta: "Temos todas as peças para a OS 95024?" },
  { id: "chavinha-aguardando", tarefa: "chavinha", titulo: "Aguardando aprovação há muito tempo", pergunta: "Quais OS estão aguardando aprovação do cliente há mais de 30 dias? Liste as 10 mais antigas." },
  { id: "revisao-92771", tarefa: "revisao", titulo: "Revisão da OS 92771 (GBH 2-24)", pergunta: "Revise o orçamento da OS 92771." },
  { id: "revisao-94995", tarefa: "revisao", titulo: "Revisão da OS 94995 (HM0871C)", pergunta: "Revise o orçamento da OS 94995." },
  { id: "revisao-95020", tarefa: "revisao", titulo: "Revisão da OS 95020 (HR2470)", pergunta: "Revise o orçamento da OS 95020." },
  { id: "hunter-ga7020", tarefa: "hunter", titulo: "Doadora de induzido GA7020 220V", pergunta: "Preciso de um induzido para uma GA7020 220V. Alguma máquina parada na loja pode doar?" },
  { id: "hunter-gsb13", tarefa: "hunter", titulo: "Doadora de interruptor GSB 13 RE 127V", pergunta: "Preciso de um interruptor para uma GSB 13 RE 127V. Tem doadora na loja?" },
  { id: "hunter-remontar", tarefa: "hunter", titulo: "Paradas que valem remontar", pergunta: "Entre as máquinas paradas há mais tempo, quais 5 valem mais a pena remontar e vender? Explique em uma linha cada." },
  { id: "tecnico-ga7020", tarefa: "tecnico", titulo: "Disco de corte da GA7020", pergunta: "Qual disco de corte serve na esmerilhadeira GA7020 e que cuidados ter na escolha?" },
  { id: "tecnico-hr2470", tarefa: "tecnico", titulo: "Brocas do HR2470", pergunta: "Que brocas SDS-Plus servem no martelete HR2470 e até que diâmetro ele fura concreto?" },
  { id: "tecnico-9557hn", tarefa: "tecnico", titulo: "Ficha da 9557HN", pergunta: "Qual a potência, a rotação, o disco e o peso da esmerilhadeira 9557HN, e o que acompanha?" },
];

export const caso = (id: string) => CASOS.find((c) => c.id === id);

// ---------------- dados das OS ----------------

const hojeManaus = () =>
  new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("/");

type OsLinha = {
  bling_id: number; numero: string; data: string | null; data_conclusao: string | null; situacao_nome: string | null;
  equipamento: string | null; numero_serie: string | null; problema: string | null; observacoes_servico: string | null; total: number | null;
};

async function lerOs(numero: string): Promise<OsLinha | null> {
  const { data } = await clienteAdmin().from("os_bling")
    .select("bling_id, numero, data, data_conclusao, situacao_nome, equipamento, numero_serie, problema, observacoes_servico, total")
    .eq("numero", numero).order("data", { ascending: false }).limit(1);
  return (data?.[0] as OsLinha | undefined) ?? null;
}

type Item = { tipo: string; codigo: string | null; nome: string | null; quantidade: number | null; valor_unitario: number | null };

async function textoOs(numero: string, opcoes: { historico?: boolean; saldos?: boolean }): Promise<string> {
  const os = await lerOs(numero);
  if (!os) return `[OS ${numero}] não encontrada no sistema.`;
  const admin = clienteAdmin();
  const { data: itens } = await admin.from("os_bling_itens")
    .select("tipo, codigo, nome, quantidade, valor_unitario").eq("os_bling_id", os.bling_id).order("tipo").order("ordem");
  const linhas = [
    `[OS ${os.numero}]`,
    `Entrada: ${os.data ?? "?"} | Conclusão: ${os.data_conclusao ?? "—"} | Situação atual no Bling: ${os.situacao_nome ?? "?"}`,
    `Equipamento: ${os.equipamento ?? "?"}${os.numero_serie ? ` | Série: ${os.numero_serie}` : ""}`,
    `Problema relatado: ${semDadosPessoais(os.problema ?? "—")}`,
    `Observações do serviço: ${semDadosPessoais(os.observacoes_servico ?? "—")}`,
    `Total da OS: R$ ${os.total ?? "?"}`,
  ];
  const pecas = ((itens ?? []) as Item[]).filter((i) => i.tipo === "peca");
  const servicos = ((itens ?? []) as Item[]).filter((i) => i.tipo === "servico");
  let saldos: Record<string, { saldo: number; preco: number; nome: string } | null> = {};
  if (opcoes.saldos && pecas.length) {
    try {
      saldos = await saldosBling(pecas.map((p) => p.codigo ?? "").filter(Boolean));
    } catch {
      linhas.push("(Não consegui ler o saldo do Bling agora.)");
    }
  }
  const reservas: Reservas = opcoes.saldos ? await carregarReservas().catch(() => ({})) : {};
  const dePara = await consultarDePara(pecas.map((p) => p.codigo ?? ""), os.equipamento).catch(() => new Map());
  const vista = opcoes.saldos ? await vistaDaMaquina(os.equipamento).catch(() => null) : null;
  if (vista) linhas.push(`[Vista ${vista.nome}]: vista explodida da biblioteca usada para conferir as peças.`);
  linhas.push(`Serviços: ${servicos.map((s) => `${s.nome ?? "?"} (R$ ${s.valor_unitario ?? "?"})`).join("; ") || "nenhum"}`);
  linhas.push("Peças orçadas:");
  if (!pecas.length) linhas.push("- nenhuma");
  for (const p of pecas) {
    let extra = "";
    if (opcoes.saldos) {
      const s = saldos[chaveCodigo(p.codigo ?? "")];
      extra = s === undefined ? "" : s === null ? " | [Bling: código não cadastrado]" : ` | [Bling: saldo ${textoEstoqueLivre(s.saldo, reservas[chaveCodigo(p.codigo ?? "")], String(os.numero))}, preço de venda do cadastro R$ ${s.preco}]`;
    }
    const dp = linhaDePara(dePara, p.codigo);
    if (dp) extra += ` | ${dp}`;
    if (vista && p.codigo) extra += notaVista(vista, p.codigo, p.nome, dePara.get(chaveDePara(p.codigo))?.atual);
    linhas.push(`- ${p.codigo ?? "(sem código)"} ${p.nome ?? ""} | qtd ${p.quantidade ?? 1} | R$ ${p.valor_unitario ?? "?"} cada${extra}`);
  }
  if (opcoes.historico) {
    const { data: hist } = await admin.from("os_bling_situacoes")
      .select("situacao_nome, visto_em").eq("bling_id", os.bling_id).order("visto_em");
    linhas.push("Histórico de situações (hora em que o sistema viu a mudança):");
    for (const h of hist ?? []) linhas.push(`- ${String(h.visto_em).slice(0, 16).replace("T", " ")}: ${h.situacao_nome ?? "?"}`);
    if (!hist?.length) linhas.push("- sem histórico registrado");
  }
  return linhas.join("\n");
}

// Vista explodida da versão da máquina (biblioteca), para achar "peça de outra versão".
type VistaMaquina = { nome: string; codigos: Set<string>; pecas: { codigo: string; codigoTexto: string; nome: string | null }[] };

export async function vistaDaMaquina(equipamento: string | null): Promise<VistaMaquina | null> {
  if (!equipamento) return null;
  const admin = clienteAdmin();
  const { certas } = acharVersoes(await versoesAtivas(admin), { modelo: equipamento });
  // Só com certeza (modelo e tensão batem): várias versões possíveis = não dá para afirmar.
  if (certas.length !== 1) return null;
  const v = certas[0];
  const { data } = await admin.from("biblioteca_pecas").select("codigo, codigo_formatado, substituto_codigo, substituto_formatado, nome").eq("versao_id", v.id).limit(2000);
  const pecas = (data ?? []).map((p) => ({
    codigo: String(p.substituto_codigo || p.codigo), codigoTexto: String(p.substituto_formatado || p.substituto_codigo || p.codigo_formatado || p.codigo), nome: (p.nome as string | null) ?? null,
  }));
  const codigos = new Set((data ?? []).flatMap((p) => [p.codigo as string, p.substituto_codigo as string | null].filter(Boolean) as string[]));
  return { nome: `${v.modelo} ${v.tensao} ${v.codigo_formatado}`.trim(), codigos, pecas };
}

export function notaVista(vista: VistaMaquina, codigo: string, nome: string | null, atual?: string): string {
  const c = chaveDePara(codigo);
  if (vista.codigos.has(c) || (atual && vista.codigos.has(atual))) return "";
  const parecida = pecaParecidaNaVista(nome, vista.pecas);
  return parecida
    ? ` | [Vista ${vista.nome}: este código não está na vista desta versão; para "${parecida.nome}" a vista usa ${parecida.codigoTexto}]`
    : ` | [Vista ${vista.nome}: este código não está na vista desta versão]`;
}

async function textoAguardando(): Promise<string> {
  const { data } = await clienteAdmin().from("os_bling")
    .select("numero, data, equipamento, total, situacao_nome")
    .ilike("situacao_nome", "%aguardando aprova%").order("data", { ascending: true }).limit(60);
  if (!data?.length) return "Nenhuma OS na situação Aguardando aprovação.";
  return ["OS na situação Aguardando aprovação (data de entrada, mais antigas primeiro):",
    ...data.map((o) => `- [OS ${o.numero}] entrada ${o.data ?? "?"} | ${o.equipamento ?? "?"} | R$ ${o.total ?? "?"}`)].join("\n");
}

export async function textoDeParaDaPergunta(pergunta: string): Promise<string> {
  const codigos = codigosNaPergunta(pergunta);
  if (!codigos.length) return "";
  const mapa = await consultarDePara(codigos).catch(() => new Map());
  const linhas = codigos.map((c) => `- ${c}: ${linhaDePara(mapa, c) || "sem troca registrada no de/para"}`);
  return ["De/para dos códigos citados na pergunta:", ...linhas].join("\n");
}

// ---------------- Hunter ----------------

async function textoDoadoras(modelo: string): Promise<string> {
  const { paradas } = await carregarParadas();
  const k = chaveModelo(modelo);
  const doModelo = paradas.filter((p) => {
    const m = chaveModelo(p.modelo);
    return m.length >= 4 && (m.includes(k) || k.includes(m));
  });
  if (!doModelo.length) return `Nenhuma máquina parada na loja com modelo parecido com ${modelo}.`;
  const { maquinas, usadas } = await comPecas(doModelo.slice(0, 30));
  const fora = (os: number) => [...usadas].filter((u) => u.startsWith(`${os}|`)).map((u) => u.slice(u.indexOf("|") + 1)).join(", ");
  const porOs = new Map(doModelo.map((p) => [p.os, p]));
  return [`Máquinas paradas na loja parecidas com ${modelo} (com as peças ORÇADAS para troca em cada uma):`,
    ...maquinas.map((m) => {
      const p = porOs.get(m.os);
      return `- [OS ${m.numero}] ${p?.marca ?? ""} ${p?.modelo ?? ""} ${m.tensao || "tensão?"} | situação ${m.prioridade}. ${m.situacao} | parada há ${m.dias ?? "?"} dias | orçadas: ${m.pecas.map((x) => `${x.codigo} ${x.nome}`).join("; ") || "nenhuma"}${fora(m.os) ? ` | já tiradas ou reservadas para outra OS: ${fora(m.os)}` : ""}`;
    })].join("\n");
}

async function textoRemontar(): Promise<string> {
  const { paradas } = await carregarParadas();
  const lista = [...paradas].sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0)).slice(0, 40);
  return ["Máquinas paradas na loja há mais tempo (total da OS = custo para consertar):",
    ...lista.map((m) => `- [OS ${m.numero}] ${m.marca} ${m.modelo} ${m.tensao || ""} | ${m.prioridade}. ${m.situacao} | ${m.dias ?? "?"} dias | total da OS R$ ${m.total ?? "?"}`)].join("\n");
}

// ---------------- catálogos Makita (texto público do livro digital) ----------------

const LIVROS = [
  { id: "ekca", nome: "Catálogo de Produtos Makita 2026" },
  { id: "ypaa", nome: "Catálogo de Acessórios Makita 2026" },
];
// As páginas dos catálogos já estão gravadas no banco (biblioteca_catalogo_paginas,
// coleta de 16/12). O site da Makita não responde ao servidor da Vercel (SSL), então
// a IA lê só do banco.
async function paginasComModelo(id: string, padrao: string): Promise<{ pagina: number; texto: string }[]> {
  const admin = clienteAdmin();
  // O livro é achado pelo endereço (…/books/<id>/), sem depender do nome do registro.
  const { data: cat } = await admin.from("biblioteca_catalogos").select("id").ilike("url", `%/books/${id}%`).limit(1).maybeSingle();
  if (!cat) throw new Error(`catálogo ${id} não está gravado no banco`);
  const { data, error } = await admin.from("biblioteca_catalogo_paginas")
    .select("pagina, texto").eq("catalogo_id", cat.id).filter("texto", "imatch", padrao).limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({ pagina: p.pagina as number, texto: String(p.texto ?? "") }));
}

async function textoCatalogo(modelo: string): Promise<string> {
  const padrao = modelo.replace(/^([A-Z]*)(\d)/i, "$1 ?$2");
  const partes: string[] = [];
  for (const livro of LIVROS) {
    try {
      const achadas = (await paginasComModelo(livro.id, padrao))
        // Ficha técnica primeiro; o índice (muitos modelos e números de página) por último.
        .map((p) => ({ ...p, nota: (/Potência|Rotaç|Peso|Diâmetro|Capacidade|SDS/i.test(p.texto) ? 2 : 0) - ((p.texto.match(/\b[A-Z]{1,3}\d{3,5}[A-Z]*\b \d{1,3}\b/g)?.length ?? 0) > 15 ? 3 : 0) }))
        .sort((a, b) => b.nota - a.nota || a.pagina - b.pagina)
        .slice(0, 3);
      for (const p of achadas) partes.push(`[${livro.nome}, p. ${p.pagina}]\n${p.texto.slice(0, 4000)}`);
      if (!achadas.length) partes.push(`[${livro.nome}]: o modelo ${modelo} não aparece neste catálogo.`);
    } catch (e) {
      partes.push(`[${livro.nome}]: não consegui ler o catálogo (${e instanceof Error ? e.message : e}).`);
    }
  }
  return partes.join("\n\n");
}

/** Monta os dados que vão junto com a pergunta (iguais para os dois provedores). */
export async function contextoDoCaso(c: Caso): Promise<string> {
  let dados: string;
  switch (c.id) {
    case "chavinha-94616": dados = await textoOs("94616", { historico: true }); break;
    case "chavinha-95024": dados = await textoOs("95024", { saldos: true }); break;
    case "chavinha-aguardando": dados = await textoAguardando(); break;
    case "revisao-92771": dados = await textoOs("92771", { saldos: true }); break;
    case "revisao-94995": dados = await textoOs("94995", { saldos: true }); break;
    case "revisao-95020": dados = await textoOs("95020", { saldos: true }); break;
    case "hunter-ga7020": dados = await textoDoadoras("GA7020"); break;
    case "hunter-gsb13": dados = await textoDoadoras("GSB 13 RE"); break;
    case "hunter-remontar": dados = await textoRemontar(); break;
    case "tecnico-ga7020": dados = await textoCatalogo("GA7020"); break;
    case "tecnico-hr2470": dados = await textoCatalogo("HR2470"); break;
    case "tecnico-9557hn": dados = await textoCatalogo("9557HN"); break;
    default: dados = "";
  }
  const dp = await textoDeParaDaPergunta(c.pergunta);
  if (dp) dados += `\n\n${dp}`;
  return `Hoje é ${hojeManaus()} (Manaus).\n\nPergunta: ${c.pergunta}\n\nDados:\n${dados}`;
}

/** Versão da biblioteca da máquina da OS, só com certeza (mesma regra da revisão): id e nome. */
export type VersaoParaVista = { id: string; nome: string; etiqueta: string | null };

/**
 * Versões da biblioteca para a vista colorida do relatório (gestor, 20/12/2026). Tenta a 1ª
 * linha do equipamento e depois o texto todo. Mais de uma versão certa (ex.: antiga e
 * recente) = mostra todas, a "Mais recente" primeiro, e o consultor troca com um toque.
 * Sem versão certa, oferece as parecidas (aviso na tela). Vazio = não achou a máquina.
 */
export async function versoesParaVista(equipamento: string | null): Promise<{ versoes: VersaoParaVista[]; certa: boolean }> {
  const texto = String(equipamento ?? "").trim();
  if (!texto) return { versoes: [], certa: false };
  const todas = await versoesAtivas(clienteAdmin());
  const primeira = texto.split(/\r?\n/)[0] ?? "";
  let achado = acharVersoes(todas, { modelo: primeira });
  if (!achado.certas.length) {
    const tudo = acharVersoes(todas, { modelo: texto });
    if (tudo.certas.length || !achado.parecidas.length) achado = tudo;
  }
  const lista = achado.certas.length ? achado.certas : achado.parecidas;
  return {
    versoes: lista.slice(0, 6).map((v) => ({ id: v.id, nome: `${v.modelo} ${v.tensao} ${v.codigo_formatado}`.trim(), etiqueta: v.etiqueta ?? null })),
    certa: achado.certas.length > 0,
  };
}
