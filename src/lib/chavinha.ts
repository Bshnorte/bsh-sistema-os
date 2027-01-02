// Chavinha: regras simples da comunicação interna (sem IA). Puro: roda no
// navegador e nos testes (testes/chavinha.mts).

import type { PecaEstoque } from "./chavinha-estoque.ts";
import { entenderConsulta, type Consulta, type Opcao } from "./chavinha-consultas.ts";
import type { LinhaFin } from "./chavinha-financeiro.ts";
import type { CartaoGelo } from "./chavinha-gelo.ts";

export type Nivel = "normal" | "urgente" | "critico";

export type Resposta = { id: string; autor_id: string; autor: string; texto: string; nivel: Nivel; criado_em: string; lida: boolean; anexos?: string[] };

export type Conversa = {
  id: string;
  autor_id: string;
  autor: string;
  para_usuario_id: string | null;
  para_usuario: string | null;
  para_setor_id: number | null;
  para_setor: string | null;
  nivel: Nivel;
  pergunta: boolean;
  opcoes: string[] | null;
  anexos?: string[];
  texto: string;
  os_numero: string | null;
  os_bling_id: number | null;
  atendimento_id: string | null;
  atendimento_codigo: string | null;
  tela: string | null;
  criado_em: string;
  recebido_em: string | null;
  recebido_por: string | null;
  resolvido_em: string | null;
  resolvido_por: string | null;
  para_mim: boolean;
  escalado: boolean;
  lida: boolean;
  atividade: string;
  respostas: Resposta[];
};

export type Pendente = {
  id: string;
  nivel: Nivel;
  texto: string;
  os_numero: string | null;
  pergunta: boolean;
  opcoes: string[] | null;
  anexos?: string[];
  autor: string;
  para_setor: string | null;
  para_usuario: string | null;
  criado_em: string;
  para_mim: boolean;
  escalado: boolean;
};

export type Parametros = { critico_minutos: number; lembrete_minutos: number; pendente_gestor_minutos: number; /** Loja aberta agora? (SQL de 26/12/2026; sem ele, vale como aberta.) */ aberto?: boolean };

export type Caixa = {
  conversas: Conversa[];
  parametros: Parametros;
  gestor: boolean;
  nao_lidas: number;
  /** Assuntos em aberto (só depois do SQL de 24/12/2026). */
  total_abertas?: number;
  pendentes: Pendente[];
};

export type Setor = { id: number; nome: string; ativo: boolean; pessoas: number; meu: boolean };
export type Pessoa = { id: string; nome: string; setores: number[] };
export type Contatos = { setores: Setor[]; pessoas: Pessoa[] };

export const EVENTO_OS = "chavinha:os";

/** Outras telas avisam qual OS está aberta (ex.: Resumo da OS); a mensagem sai ligada a ela. */
export function avisarOsAberta(numero: string | null) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO_OS, { detail: { numero } }));
}

/** Abas (gestor, 24/12/2026): o que falta resolver na frente; o resolvido no Histórico. */
export type Filtro = "abertas" | "historico" | "todas";

export const NOME_NIVEL: Record<Nivel, string> = { normal: "Normal", urgente: "Urgente", critico: "Crítico" };

/** Respostas de um toque quando quem escreveu não sugeriu nenhuma. */
export function respostasRapidas(c: { pergunta: boolean; opcoes: string[] | null; nivel: Nivel }): string[] {
  if (c.opcoes && c.opcoes.length) return [...c.opcoes, "Recebi, vou ver"];
  if (c.pergunta) return ["Sim", "Não", "Vou ver e já respondo"];
  if (c.nivel === "critico") return ["Recebi, estou indo", "Recebi, já resolvo", "Não posso agora"];
  return ["Recebi 👍", "Feito ✅", "Vou ver e já respondo"];
}

/**
 * Número de OS citado no texto: "OS 98767", "OS98767", "da 98767" (5 a 7 dígitos
 * soltos). Telefone (8+ dígitos) e valores com vírgula/ponto não contam.
 */
export function osNoTexto(texto: string): string | null {
  const t = texto.normalize("NFC");
  const comOs = t.match(/\bO\.?\s?S\.?\s*n?º?\s*(\d{4,8})\b/i);
  if (comOs) return comOs[1];
  const soltos = [...t.matchAll(/(^|[^\d.,/-])(\d{5,7})(?![\d.,/-])/g)].map((m) => m[2]);
  return soltos[0] ?? null;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Pessoa citada no começo da mensagem ("Janderson, por que..."). Compara com o
 * primeiro nome (ou nome completo) das pessoas ativas. Só devolve se houver uma.
 */
export function pessoaNoComeco<T extends { id: string; nome: string }>(texto: string, pessoas: T[]): T | null {
  const m = texto.match(/^\s*([\p{L}][\p{L} ]{1,40}?)\s*[,:!?-]/u);
  if (!m) return null;
  const citado = semAcento(m[1]);
  const achados = pessoas.filter((p) => {
    const nome = semAcento(p.nome);
    return nome === citado || nome.split(/\s+/)[0] === citado || semAcento(apelido(p.nome)) === citado;
  });
  return achados.length === 1 ? achados[0] : null;
}

/** Contexto da tela: atendimento aberto (/atendimentos/<id>) ou OS na URL do Painel. */
export function contextoDaTela(caminho: string, busca: string): { atendimentoId: string | null; os: string | null } {
  const atd = caminho.match(/^\/atendimentos\/([0-9a-f-]{36})/i);
  const q = new URLSearchParams(busca);
  const os = [q.get("c_os"), q.get("q")].map((v) => (v ?? "").trim()).find((v) => /^\d{4,8}$/.test(v)) ?? null;
  return { atendimentoId: atd ? atd[1] : null, os };
}

/** Tempo desde a mensagem, curto: "agora", "3 min", "2 h", "ontem 14:05", "12/12 09:30". */
export function quando(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const seg = Math.max(0, (agora.getTime() - d.getTime()) / 1000);
  if (seg < 60) return "agora";
  if (seg < 3600) return `${Math.floor(seg / 60)} min`;
  const dia = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });
  if (dia(d) === dia(agora)) return `${Math.floor(seg / 3600)} h`;
  const ontem = new Date(agora.getTime() - 86400000);
  if (dia(d) === dia(ontem)) return `ontem ${hora}`;
  return `${d.toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" })} ${hora}`;
}

/**
 * Lembrete das pendências que não travam a tela (normal e urgente): toca de novo
 * a cada X minutos (urgente na metade do tempo). Devolve true se já passou.
 */
export function horaDeLembrar(nivel: Nivel, ultimoAviso: number | undefined, lembreteMin: number, agora = Date.now()): boolean {
  if (nivel === "critico") return false; // crítico trava a tela, não precisa de lembrete
  if (ultimoAviso == null) return true;
  const intervalo = (nivel === "urgente" ? Math.max(1, lembreteMin / 2) : lembreteMin) * 60000;
  return agora - ultimoAviso >= intervalo;
}

/** Para quem foi, em texto curto. */
export function destino(c: { para_setor: string | null; para_usuario: string | null }): string {
  return c.para_setor ? `Setor ${c.para_setor}` : c.para_usuario ?? "—";
}

/** Dias sem movimento para um assunto já respondido ir ao grupo "falta encerrar". */
export const DIAS_SEM_MOVIMENTO = 2;

export type GruposAbertos = { comVoce: Conversa[]; esperando: Conversa[]; foraDoPrazo: Conversa[]; faltaEncerrar: Conversa[] };

/**
 * Separa o que está em aberto por quem tem a vez de falar:
 *  - comVoce: a última fala é de outra pessoa;
 *  - esperando: a última fala é sua;
 *  - foraDoPrazo: conversa de outras pessoas que passou do prazo sem resposta (só gestor);
 *  - faltaEncerrar: já respondido e parado há dias, falta só tocar em Resolvido.
 * recemLidas: lidas agora, com o painel aberto; não mudam de lugar na frente da pessoa.
 * Sem resposta nunca cai em faltaEncerrar. Em cada grupo: crítico e depois o mais antigo.
 */
export function separarAbertas(lista: Conversa[], eu: string, agora = Date.now(), recemLidas: ReadonlySet<string> = new Set()): GruposAbertos {
  const g: GruposAbertos = { comVoce: [], esperando: [], foraDoPrazo: [], faltaEncerrar: [] };
  for (const c of lista) {
    if (c.resolvido_em) continue;
    const participo = c.para_mim || c.autor_id === eu || c.respostas.some((r) => r.autor_id === eu);
    const ultima = c.respostas.at(-1) ?? c;
    const naoLida = recemLidas.has(c.id) || !c.lida || c.respostas.some((r) => !r.lida);
    if (!participo) g.foraDoPrazo.push(c);
    else if (c.recebido_em && !naoLida && agora - new Date(ultima.criado_em).getTime() > DIAS_SEM_MOVIMENTO * 86400000) g.faltaEncerrar.push(c);
    else if (ultima.autor_id === eu) g.esperando.push(c);
    else g.comVoce.push(c);
  }
  const ordem = (a: Conversa, b: Conversa) =>
    Number(b.nivel === "critico") - Number(a.nivel === "critico") || a.criado_em.localeCompare(b.criado_em);
  for (const l of Object.values(g)) l.sort(ordem);
  return g;
}

// ---------- imagens (prints) ----------
export const MAX_IMAGENS = 4;
export const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** Imagens que vieram de um Ctrl+V ou do botão de anexar (ignora o que não é imagem). */
export function imagensDe(lista: ArrayLike<File> | null | undefined): File[] {
  return Array.from(lista ?? []).filter((f) => f.type.startsWith("image/"));
}

/** Precisa reduzir antes de enviar? (tipo não aceito pelo armazenamento ou maior que 1,5 MB). */
export function precisaReduzir(f: { type: string; size: number }): boolean {
  return !TIPOS.includes(f.type) || f.size > 1.5 * 1024 * 1024;
}

/** Caminho no armazenamento: <id da pessoa>/<data>-<sorteio>.<ext>. */
export function caminhoImagem(usuarioId: string, tipo: string, agora = Date.now(), sorteio = Math.random()): string {
  const ext = tipo === "image/jpeg" ? "jpg" : tipo === "image/webp" ? "webp" : tipo === "image/gif" ? "gif" : "png";
  return `${usuarioId}/${agora}-${Math.floor(sorteio * 1e9).toString(36)}.${ext}`;
}

/** Falha de envio ao cliente vai para Marcus (gestor) e Neto (cadastro "jose oliveira neto"). */
export const recebeFalhaDeEnvio = (u: { nome: string; perfil: string }) => u.perfil === "gestor" || /\bneto\b/i.test(u.nome);

/** O que a tela diz sobre o aviso: só quem recebeu de verdade. */
export function fraseDoAviso(avisados: string[]): string {
  if (!avisados.length) return "O aviso na Chavinha NÃO saiu: fale com o gestor.";
  return `Avisados na Chavinha: ${avisados.join(" e ")}.`;
}

// ---------- Conversa com a Chavinha (gestor, 24/12/2026: um campo só, embaixo) ----------

/** Como a loja chama a pessoa: primeiro nome, ou "Neto" quando é o último sobrenome ("jose oliveira neto"). */
export function apelido(nome: string | null | undefined): string {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "—";
  const n = partes.length > 1 && /^neto$/i.test(partes[partes.length - 1]) ? partes[partes.length - 1] : partes[0];
  return n === n.toUpperCase() || n === n.toLowerCase() ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : n;
}

/** Usuário do sistema (revisão da IA): não aparece entre as pessoas para quem escrever. */
export const ehRobo = (p: { nome: string }) => /^rob[oô]\b/i.test(p.nome.trim());

/** Todas as OS citadas, sem repetir, na ordem do texto. */
export function todasOsNoTexto(texto: string): string[] {
  const achadas: string[] = [];
  let resto = texto;
  for (let n = osNoTexto(resto); n; n = osNoTexto(resto)) {
    if (!achadas.includes(n)) achadas.push(n);
    resto = resto.split(n).join(" ");
  }
  return achadas;
}

export const MAX_OS_POR_PERGUNTA = 3;

export type Pedido =
  | { tipo: "os"; numeros: string[]; sobraram: number }
  | { tipo: "cliente"; nome: string }
  | { tipo: "consulta"; consulta: Consulta; nota: string | null }
  | { tipo: "perguntar"; texto: string; opcoes: string[] }
  | { tipo: "ainda_nao"; oQue: string; numeros: string[] }
  | { tipo: "sem_numero" };

// Pedidos que a Chavinha ainda não faz: diz com clareza em vez de responder outra coisa.
const AINDA_NAO: [RegExp, string][] = [
  [/\b(avis\w+|lembr(a|ar|e|ete)|agend\w+|vigi\w+)\b/, "guardar avisos e lembretes"],
  [/\b(cobr(ar|e))\b/, "cobrar alguém por você"],
  [/\b(reimprim\w+|imprim(a|ir|e))\b/, "imprimir por aqui"],
  [/\bmud(a|ar|e)\b|\b(troc(a|ar|que)|pass(a|ar|e)|coloc(a|ar|que))\b.*\b(situacao|status|na frente)\b/, "mudar a OS por aqui"],
  [/\b(mand(a|ar|e)|envi(a|ar|e)|reenvi(a|ar|e))\b/, "enviar nada ao cliente por aqui"],
  [/\b(cancel(a|ar|e)|exclu(a|ir)|apag(a|ar|ue)|fatur(a|ar|e))\b/, "mudar a OS por aqui"],
];

// Assunto que faz de um nome solto uma pergunta sobre cliente ("as maquinas o jonathan").
const FALA_DE_CLIENTE = /\b(maquinas?|os|ordens?|equipamentos?|ferramentas?|servicos?|orcamentos?|clientes?|abert[ao]s?|finalizad[ao]s?|tem|deve|devendo|falta|pagar|procur\w+|busc\w+|busqu\w+|ach(a|ar|e|ou|ei)|encontr\w+|localiz\w+)\b/;
const LIGACAO = new Set("de da do das dos e".split(" "));
// Palavras da pergunta que não são nome de cliente. O que sobra é o nome.
const NAO_E_NOME = new Set((
  "a o as os um uma uns umas ao aos na no nas nos em com por para pra pro que qual quais quanto quanta quantos quantas quando como onde quem cade porque " +
  "eu me mim voce vc ele ela eles elas dele dela deles delas meu minha seu sua este esta esse essa isso isto aquele aquela aqui ai la ja ainda so nao sim tambem mais todo toda todos todas tudo " +
  "consegue conseguir pode poderia posso quero queria gostaria preciso sabe saber dizer diga diz fale fala falar mostre mostra mostrar mostar liste lista listar relacao ver veja traga traz trazer passe passa procure procura procurar procurei busque busca buscar busquei acha achar ache achou achei encontra encontrar encontre localiza localizar localize alguma algum coisa coisas informe informa " +
  "tem ter temos estao esta estar ser e sao foi ficou ficaram deixou deixaram trouxe trouxeram entrou entraram ha existe existem deve devendo falta faltam pagar receber " +
  "maquina maquinas ordem ordens servico servicos equipamento equipamentos ferramenta ferramentas orcamento orcamentos cliente clientes empresa nome chamado chamada situacao status andamento historico loja oficina " +
  "finalizada finalizadas finalizado finalizados aberta abertas aberto abertos pendente pendentes parada paradas atrasada atrasadas pronta prontas concluida concluidas " +
  "sai saem sair saida saindo previsao prevista prazo " +
  "bom boa dia tarde noite oi ola opa obrigado obrigada valeu ok certo beleza blz tudo bem chavinha favor gentileza agora hoje ontem amanha urgente"
).split(" "));

/** O que sobra da frase tirando as palavras comuns, ou null. */
export function nomeQueSobra(texto: string): string | null {
  const nome = texto.split(/[^\p{L}\p{N}&'/.-]+/u).map((p) => p.replace(/^[.'/-]+|[.'/-]+$/g, "")).filter((p) => p && !NAO_E_NOME.has(semAcento(p)) && !LIGACAO.has(semAcento(p)));
  return nome.join("").replace(/[^\p{L}]/gu, "").length >= 3 ? nome.join(" ") : null;
}

/** Nome de cliente citado na pergunta, ou null. Sem assunto de cliente, só vale a mensagem que é apenas um nome curto. */
export function clienteNoTexto(texto: string): string | null {
  const palavras = texto.normalize("NFC").split(/[^\p{L}\p{N}&'/.-]+/u).map((p) => p.replace(/^[.'/-]+|[.'/-]+$/g, "")).filter(Boolean);
  const ehNome = (p: string) => !NAO_E_NOME.has(semAcento(p)) && !LIGACAO.has(semAcento(p));
  const nome = palavras.filter(ehNome);
  if (!nome.length || nome.length > 6 || nome.join("").replace(/[^\p{L}]/gu, "").length < 3) return null;
  const soNome = palavras.length <= 5 && palavras.every((p) => ehNome(p) || LIGACAO.has(semAcento(p)));
  return soNome || FALA_DE_CLIENTE.test(semAcento(texto)) ? nome.join(" ") : null;
}

/** Som parecido: "Jonathan", "Jhonatan" e "Jonatan" viram a mesma palavra. */
const comoSoa = (s: string) =>
  semAcento(s).replace(/ph/g, "f").replace(/h/g, "").replace(/y/g, "i").replace(/w/g, "v").replace(/k/g, "c").replace(/z/g, "s").replace(/(.)\1+/g, "$1");
const partesDoNome = (s: string) => s.split(/[^\p{L}\p{N}]+/u).map(comoSoa).filter(Boolean);

/**
 * Itens cujo cliente tem todas as palavras pedidas. Palavra inteira primeiro; se nenhuma
 * bater, vale o começo da palavra ("berto" acha Bertolini). Letra trocada fica para nomesParecidos().
 */
export function doCliente<T extends { cliente: string }>(nome: string, itens: T[]): T[] {
  const pedido = partesDoNome(nome);
  if (!pedido.length) return [];
  const com = itens.map((i) => ({ i, partes: partesDoNome(i.cliente) }));
  const inteiras = com.filter(({ partes }) => pedido.every((p) => partes.includes(p)));
  const achados = inteiras.length ? inteiras : com.filter(({ partes }) => pedido.every((p) => p.length >= 3 && partes.some((x) => x.startsWith(p))));
  return achados.map(({ i }) => i);
}

/** Uma letra a mais, a menos ou trocada, ou duas vizinhas invertidas. */
export function umaLetra(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/**
 * Nome digitado com um erro de letra ("jonatham", "jonatas"). Só para sugerir quando doCliente()
 * não acha nada: a pessoa confirma o cliente, porque pode ser outro. Palavra curta não vale.
 */
export function nomesParecidos<T extends { cliente: string }>(nome: string, itens: T[]): T[] {
  const pedido = partesDoNome(nome);
  if (!pedido.some((p) => p.length >= 5)) return [];
  return itens.filter((i) => {
    const partes = partesDoNome(i.cliente);
    return pedido.every((p) => partes.some((x) => x === p || (p.length >= 5 && x.length >= 4 && umaLetra(p, x))));
  });
}

/** O que a pessoa quer da Chavinha. Sem IA: OS pelo número, lista por situação/saída/técnico, OS de um cliente, ou "ainda não sei". */
export function entenderPedido(texto: string): Pedido {
  const numeros = todasOsNoTexto(texto);
  // "Me mande as máquinas do Jonathan" é para mostrar aqui, não para enviar a alguém.
  const t = semAcento(texto).replace(/\bme (mand|envi)\w+/g, "me mostre");
  const nao = AINDA_NAO.find(([re]) => re.test(t));
  if (nao) return { tipo: "ainda_nao", oQue: nao[1], numeros: numeros.slice(0, MAX_OS_POR_PERGUNTA) };
  if (!numeros.length) {
    const lista = entenderConsulta(t === semAcento(texto) ? texto : t, nomeQueSobra);
    if (lista) return lista;
    const nome = clienteNoTexto(t === semAcento(texto) ? texto : t);
    return nome ? { tipo: "cliente", nome } : { tipo: "sem_numero" };
  }
  return { tipo: "os", numeros: numeros.slice(0, MAX_OS_POR_PERGUNTA), sobraram: Math.max(0, numeros.length - MAX_OS_POR_PERGUNTA) };
}

/** A frase aponta para o que foi dito antes ("e dessas?", "e a do Neto?"): sozinha ela engana. */
export const dependeDoAnterior = (texto: string) =>
  /^\s*e\s|\b(dess[ae]s?|dest[ae]s?|dela|delas|dele|deles|ela|elas|ele|eles|ess[ae]s?|est[ae]s|outr[ao]s?|mesm[ao]s?)\b/.test(semAcento(texto).replace(/\b(ness[ae]|ess[ae]|est[ae]) (semana|mes)\b/g, ""));

/** Pergunta simples sobre a OS ("como está a 95078"): o cartão já responde, não precisa de IA. */
export function soQuerVerAOs(texto: string): boolean {
  const palavras = semAcento(texto).split(/[^a-z0-9]+/).filter(Boolean);
  return palavras.every((p) => /^\d+$/.test(p) || /^(os|o|a|as|e|da|do|de|me|que|qual|quais|como|comom|esta|estao|ta|tao|anda|andam|situacao|status|andamento|mostre|mostra|mostrar|ver|veja|fale|fala|diga|diz|tudo|sobre|abra|abrir|consulte|informe|numero|n|ordem|servico|chavinha|por|favor|bom|boa|dia|tarde|noite|oi|ola|com|vai|hoje|agora)$/.test(p));
}

/** Resposta da Chavinha sobre uma OS (montada no servidor, com o que a pessoa pode ver). */
export type RespostaOs = {
  numero: string;
  blingId: number;
  frase: string;
  linhas: { rotulo: string; valor: string }[];
  avisos: string[];
};

/** Uma linha de lista de OS. `cliente` e `saida` só nas listas que misturam clientes. */
export type OsDoCliente = { numero: string; blingId: number; maquina: string; situacao: string; tempo: string; falta: string | null; cliente?: string; saida?: string };
/** Cliente com nome parecido, para a pessoa escolher com um toque. */
export type ClienteParecido = { chave: string; nome: string; quantas: number; numeros: string[] };

export type FalaChavinha = {
  id: string; em: string; de: "eu" | "chavinha"; texto: string; os?: RespostaOs[];
  lista?: OsDoCliente[]; escolher?: { nome: string; clientes: ClienteParecido[] };
  /** Botões que perguntam de novo: pelo texto deles, ou já com a consulta pronta. */
  opcoes?: Opcao[];
  /** Congelar, prorrogar ou descongelar, para a pessoa conferir. Sai daqui quando ela decide. */
  gelo?: CartaoGelo[];
  /** A IA ajudou nesta resposta. */
  ia?: boolean;
  /** Resposta de financeiro. Não fica guardada no navegador; `resumo` (sem valores) é o que a IA vê como conversa anterior. */
  /** Peças achadas no estoque; a sacola é lida na hora pela tela. */
  pecas?: PecaEstoque[];
  fin?: { linhas: LinhaFin[]; resumo: string };
};

export function saudacao(nome: string, esperando: number, agora = new Date()): string {
  const h = Number(agora.toLocaleString("en-US", { timeZone: "America/Manaus", hour: "2-digit", hourCycle: "h23" }));
  const oi = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const resto = esperando === 0 ? "Nada esperando você agora." : esperando === 1 ? "Você tem 1 assunto esperando você." : `Você tem ${esperando} assuntos esperando você.`;
  return `${oi}, ${apelido(nome)}. ${resto}`;
}

/** Há quanto tempo, por extenso curto: "35 min", "4 h", "5 dias". */
export function haQuanto(iso: string, agora = Date.now()): string {
  const min = Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${Math.max(1, min)} min`;
  if (min < 1440) return `${Math.floor(min / 60)} h`;
  const d = Math.floor(min / 1440);
  return `${d} ${d === 1 ? "dia" : "dias"}`;
}

/** Fala de uma pessoa da loja, para a aba Conversa. */
export type FalaEquipe = { id: string; em: string; minha: boolean; autor: string; para: string; texto: string; anexos?: string[]; sobre: string | null; conversa: Conversa; ultima: boolean };

/**
 * O que a equipe falou com você hoje (Manaus) e o que ainda não foi lido, na ordem do relógio.
 * mostrar: ids lidos agora, com o painel aberto; não somem da frente da pessoa.
 */
export function falasDaEquipe(lista: Conversa[], eu: string, mostrar: ReadonlySet<string>, agora = new Date()): FalaEquipe[] {
  const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const hoje = dia(agora);
  const falas: FalaEquipe[] = [];
  for (const c of lista) {
    if (!(c.para_mim || c.autor_id === eu || c.respostas.some((r) => r.autor_id === eu))) continue;
    const todas = [{ ...c, raiz: true }, ...c.respostas.map((r) => ({ ...r, raiz: false }))];
    todas.forEach((m, i) => {
      if (dia(new Date(m.criado_em)) !== hoje && m.lida && !mostrar.has(m.id)) return;
      falas.push({
        id: m.id, em: m.criado_em, minha: m.autor_id === eu, autor: m.autor, texto: m.texto, anexos: m.anexos,
        para: m.autor_id === c.autor_id ? (c.para_usuario ?? c.para_setor ?? "") : c.autor,
        sobre: m.raiz ? null : c.texto, conversa: c, ultima: i === todas.length - 1,
      });
    });
  }
  return falas.sort((a, b) => a.em.localeCompare(b.em));
}
