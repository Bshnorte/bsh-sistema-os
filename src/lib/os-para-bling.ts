// Monta a OS que vai ao Bling a partir da entrada feita no balcão (pedaço 5).
// Sem acesso a banco nem rede: só transforma dados, para poder testar
// (testes/os-para-bling.mts) e para mostrar a PRÉVIA ao gestor antes de gravar.
//
// Regras do gestor (spec da recepção v0.12 e decisões de 06/12/2026):
// * a OS nasce "Em aberto" no Bling; o número é o próximo livre do Bling (a API exige);
// * identidade = ID interno (ATD) + ID da OS no Bling;
// * CPF/CNPJ opcional: só o contato do Bling vai na OS (criado pelo sistema se for novo);
// * "Data prevista" = prazo que o cliente precisa (o robô de aprovação troca depois).
// O texto do equipamento segue o padrão das OS da loja: TIPO MODELO TENSÃO MARCA
// (ex.: "MARTELETE HR2470 220V MAKITA"). A 1ª linha vai na etiqueta do Make.

import { ACESSORIOS, type Acessorio } from "./atendimento.ts";
import { textoCondicao } from "./condicao-fisica.ts";
import { categoriaPeloNome, tensaoNoModelo, tipoNaoInformado } from "./categorias-servico.ts";

export type EntradaParaBling = {
  codigo: string;
  tipoAtendimento: "normal" | "retorno" | "garantia_fabricante";
  data: string; // aaaa-mm-dd (dia da entrada, Manaus)
  cliente: { nome: string; blingContatoId: number | null };
  maquina: { tipo: string; marca: string; modelo: string; tensao: string; numeroSerie: string | null };
  defeitosRapidos: string[];
  defeitoRelatado: string | null;
  condicao: string[];
  condicaoObs: string | null;
  acessorios: Acessorio[];
  acessoriosNenhum: boolean;
  acessoriosObs: string | null;
  pedidosCliente: string | null;
  servicoBlingId: number | null;
  servicoDescricao: string | null;
  valorServico: number | null;
  taxaAnalise: number | null;
  taxaDispensada: boolean;
  osAnteriorNumero: string | null;
  /** Retorno: dentro dos 90 dias da conclusão e sem mau uso visível na entrada = garantia da loja EM ANÁLISE. */
  retornoDentroPrazo?: boolean | null;
  mauUso?: boolean | null;
  garantiaFabricante: string | null;
  garantiaLinha: string | null;
  notaFiscal: string | null;
  /** Prazo que o cliente precisa (aaaa-mm-dd), escolhido no calendário do Atendimento. */
  prazoCliente: string | null;
  /** Pessoa de contato que recebe as mensagens (WhatsApp); null = celular do cadastro. */
  mensagensPara?: { nome: string; telefone: string } | null;
  /** Tabela "tipo do catálogo -> nome da loja" (chave maiúscula sem acento). */
  nomesEquipamento?: Record<string, string>;
  /** Vendedor do Bling (obrigatório na OS do Bling). */
  vendedorBlingId: number | null;
  /** Marca de teste nas observações internas (protocolo de teste na conta real). */
  teste: boolean;
  /** Boas-vindas e etiqueta saem pelo sistema: leva a marca BSH FLOW (o Make pula a OS). */
  envioPeloSistema?: boolean;
};

/**
 * Vendedores do Bling com ID conferido (16/12/2026, pela lista de vendedores e
 * pelas OS já lançadas). O app não tem escopo de vendedores, então a lista é fixa.
 */
export const VENDEDORES_BLING: { id: number; nome: string; curto: string }[] = [
  { id: 14125501495, nome: "Marcus Cesar Franchini Olympio", curto: "Marcus" },
  { id: 15596042235, nome: "Caio Polycarpo Franchini", curto: "Caio" },
  { id: 14809709748, nome: "Antonio Aldenilton P Marques", curto: "Antonio" },
  { id: 14131686065, nome: "Jose Oliveira Santos Neto", curto: "Neto" },
];

/** Rodízio quando ninguém escolhe o vendedor (Marcus, 16/12/2026): Marcus e Neto, alternando. */
export const RODIZIO_VENDEDORES = [14125501495, 14131686065];

/** Próximo do rodízio: o contrário do último que o rodízio usou (sem histórico, Marcus). */
export function proximoDoRodizio(ultimoDoRodizio: number | null): number {
  const i = ultimoDoRodizio === null ? -1 : RODIZIO_VENDEDORES.indexOf(ultimoDoRodizio);
  return RODIZIO_VENDEDORES[(i + 1) % RODIZIO_VENDEDORES.length];
}

/** Categoria financeira da OS no Bling (Marcus, 16/12/2026): como a loja já usa. */
export const CATEGORIA_VENDA_SERVICOS = 14023324089; // "Venda de Serviços" (13.414 OS)
export const CATEGORIA_GARANTIA = 14605195286; // "Garantia" (156 OS)

/** Nome curto do vendedor pelo código do Bling (lista fixa acima); null se não for da lista. */
export function nomeVendedorBling(codigo: number | null | undefined): string | null {
  if (codigo == null) return null;
  return VENDEDORES_BLING.find((v) => v.id === Number(codigo))?.curto ?? null;
}

/**
 * Garantia de fábrica: a OS está na categoria "Garantia" do Bling (ou foi aberta como
 * garantia de fábrica no sistema) e a garantia NÃO foi negada. Nela o cliente não paga,
 * então "chance de fechar" e "conferir pagamento" não se aplicam (Marcus, 17/12/2026).
 */
export function ehGarantiaFabrica(o: { categoria?: number | string | null; obsInternas?: string | null; tipoSistema?: string | null }): boolean {
  const garantia = Number(o.categoria) === CATEGORIA_GARANTIA || o.tipoSistema === "garantia_fabricante";
  return garantia && !/GARANTIA\s+NEGADA/i.test(o.obsInternas ?? "");
}

/** Contato novo: ainda não existe no Bling; o ID real entra na hora de gravar. */
export const CONTATO_NOVO = 0;

export type CorpoOsBling = {
  numero?: string;
  data: string;
  vendedor: { id: number };
  contato: { id: number };
  categoria: { id: number };
  equipamento: string;
  numeroSerieEquipamento?: string;
  dataPrevista?: string;
  descricaoProblema: string;
  observacoes: string;
  observacoesInternas: string;
  // Serviço no Bling usa "horas" (não "quantidade"). A API NÃO calcula o total da linha nem da OS:
  // sem valorTotal/totalServicos/total a OS fica R$ 0,00 (OS 95032 e 95033, 16/12/2026).
  // Igual a uma OS feita à mão (95031): horas 1, precoLista, valorUnitario e valorTotal.
  servicos: { produto: { id: number }; horas: number; precoLista: number; valorUnitario: number; valorTotal: number }[];
  totalServicos: number;
  total: number;
};

/** Espaço entre o nº de série e a remessa no campo de série do Bling. */
export const ESPACO_SERIE_REMESSA = "     ";

export const MARCA_TESTE = "OS DE TESTE DO SISTEMA NOVO - CANCELAR";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const limpo = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Maiúsculo e sem acento, como a loja escreve no Bling (e como a chave da tabela de nomes). */
export function semAcentoMaiusculo(t: string): string {
  return limpo(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/**
 * Equipamento no padrão da loja (Marcus, 16/12/2026): TIPO MODELO TENSÃO MARCA,
 * maiúsculo e sem acento, com o tipo do catálogo trocado pelo nome que a loja usa
 * (tabela ajustável nomes_equipamento_bling: "MARTELOS 2-4 KG" -> "MARTELETE").
 */
export function textoEquipamento(m: EntradaParaBling["maquina"], nomes: Record<string, string> = {}): string {
  const tensaoMarcada = m.tensao === "bateria" ? "BATERIA" : m.tensao === "outra" ? "" : m.tensao;
  // Tensão já escrita no modelo não sai repetida ("DWD502-B2 220V 220V", OS 95089).
  const tensao = tensaoMarcada && tensaoNoModelo(m.modelo) === semAcentoMaiusculo(tensaoMarcada) ? "" : tensaoMarcada;
  const tipo = semAcentoMaiusculo(m.tipo);
  const tipoLoja = nomes[tipo] ? semAcentoMaiusculo(nomes[tipo]) : tipo;
  return [tipoLoja, m.modelo, tensao, m.marca].map(semAcentoMaiusculo).filter(Boolean).join(" ").slice(0, 120);
}

export function textoAcessorios(e: Pick<EntradaParaBling, "acessorios" | "acessoriosNenhum" | "acessoriosObs">): string {
  if (e.acessoriosNenhum && e.acessorios.length === 0) return "Nenhum acessório";
  const nomes = e.acessorios.map((a) => {
    if (a.item === "outro") return limpo(a.texto);
    const rot = ACESSORIOS.find((x) => x.valor === a.item)?.rotulo ?? a.item;
    return a.qtd && a.qtd > 1 ? `${rot} (${a.qtd})` : rot;
  }).filter(Boolean);
  const obs = limpo(e.acessoriosObs);
  return [nomes.join(", "), obs].filter(Boolean).join(". ");
}

/** O que falta para poder gravar (o gestor vê na prévia). Vazio = pode gravar. */
export function faltasParaBling(e: EntradaParaBling): string[] {
  const f: string[] = [];
  if (e.cliente.blingContatoId === null) f.push("o cliente ainda não está ligado a um contato do Bling");
  if (!e.servicoBlingId) {
    f.push(categoriaPeloNome(e.servicoDescricao ?? "", [])
      ? `cadastrar no Bling o serviço "${e.servicoDescricao}" (categoria ainda não cadastrada)`
      : "o serviço de mão de obra não é da tabela do Bling");
  }
  // Tipo "Não informado" trava (gestor, 22/12): o Bling receberia "NÃO INFORMADO" no equipamento.
  if (tipoNaoInformado(e.maquina.tipo)) f.push("função da máquina (furadeira, martelete…): está como \"Não informado\"");
  if (e.valorServico === null) f.push("valor do serviço");
  if (!textoEquipamento(e.maquina, e.nomesEquipamento)) f.push("dados da máquina");
  if (!e.vendedorBlingId) f.push("vendedor do Bling");
  return f;
}

/**
 * Marca lida pelos robôs do Make (Marcus, 16/12): as mensagens desta OS vão para
 * este celular em vez do celular do cadastro. Formato fixo, número primeiro:
 * "WHATSAPP: 92999998743 (PEDRO)". Só dígitos, com DDD (10 ou 11).
 */
export const MARCA_WHATSAPP = "WHATSAPP:";
export function linhaWhatsapp(p: { nome: string; telefone: string } | null | undefined): string {
  const fone = String(p?.telefone ?? "").replace(/\D/g, "");
  if (!p || fone.length < 10 || fone.length > 11) return "";
  const nome = semAcentoMaiusculo(p.nome).replace(/[()]/g, "").trim().slice(0, 60);
  return `${MARCA_WHATSAPP} ${fone}${nome ? ` (${nome})` : ""}`;
}

/** Lê a linha "WHATSAPP: 92999998743 (NOME)" das obs internas (pessoa de contato da OS). */
export function pessoaDeContato(obsInternas: string | null | undefined): { celular: string; nome: string } | null {
  const linha = String(obsInternas ?? "").split("\n").find((l) => l.trim().startsWith(MARCA_WHATSAPP));
  if (!linha) return null;
  const m = linha.slice(linha.indexOf(MARCA_WHATSAPP) + MARCA_WHATSAPP.length).match(/^\s*(\d{10,11})\s*(?:\((.*)\))?/);
  return m ? { celular: m[1], nome: (m[2] ?? "").trim() } : null;
}

/**
 * Retorno de serviço que pode ser garantia da loja: dentro dos 90 dias e sem mau uso
 * visível na entrada (Marcus, 17/12/2026: a OS precisa levar a palavra "garantia" para o
 * robô de Boas-vindas do Make mandar a mensagem de garantia, sem o Combinado).
 * Marcus, 21/12/2026: o mau uso é avaliado pelo TÉCNICO, então a garantia nunca é dada na
 * entrada: entra "EM ANÁLISE". Negada, a equipe anota a marca de garantia negada nas obs
 * internas (o Make já trata) e vale o orçamento normal.
 */
/** Toda garantia entra assim no Bling: nunca é garantia confirmada na entrada. */
export const EM_ANALISE = "EM ANÁLISE";

export function retornoEmGarantia(e: Pick<EntradaParaBling, "tipoAtendimento" | "retornoDentroPrazo" | "mauUso">): boolean {
  return e.tipoAtendimento === "retorno" && e.retornoDentroPrazo === true && e.mauUso === false;
}

export function montarCorpoOs(e: EntradaParaBling): CorpoOsBling {
  const faltas = faltasParaBling(e);
  if (faltas.length) throw new Error(`Falta: ${faltas.join("; ")}`);

  // 1ª linha = defeito (o robô de orçamento do Make usa a 1ª linha como "Defeito").
  const defeito = [e.defeitosRapidos.join(", "), limpo(e.defeitoRelatado)].filter(Boolean).join(". ");
  const linhasProblema = [defeito || "Defeito não informado"];
  // A palavra "garantia" só aparece em garantia de fabricante e em retorno que pode ser
  // garantia da loja: os robôs do Make (Boas-vindas, Orçamento, Lembretes) decidem por ela.
  if (e.tipoAtendimento === "garantia_fabricante" && e.garantiaFabricante) {
    const linha = e.garantiaLinha ? ` (linha ${e.garantiaLinha})` : "";
    linhasProblema.push(`GARANTIA ${e.garantiaFabricante.toUpperCase()}${linha}${e.notaFiscal ? ` - NF ${limpo(e.notaFiscal)}` : ""} - ${EM_ANALISE}`);
  }
  const garantiaLoja = retornoEmGarantia(e);
  if (e.tipoAtendimento === "retorno" && e.osAnteriorNumero) {
    linhasProblema.push(garantiaLoja
      ? `GARANTIA DA LOJA - ${EM_ANALISE}: retorno da OS ${limpo(e.osAnteriorNumero)} (mau uso avaliado pelo técnico)`
      : `Retorno de serviço da OS ${limpo(e.osAnteriorNumero)}`);
  }

  const condicao = [textoCondicao(e.condicao), limpo(e.condicaoObs)].filter(Boolean).join(". ");
  const observacoes = [
    `Acessórios: ${textoAcessorios(e) || "não informado"}`,
    condicao ? `Condição na entrada: ${condicao}` : "",
    limpo(e.pedidosCliente) ? `Pedido do cliente: ${limpo(e.pedidosCliente)}` : "",
  ].filter(Boolean).join("\n");

  // Prazo que o cliente precisa (Marcus, 16/12): vai na Data prevista do Bling e numa linha
  // das obs internas, porque o robô de aprovação do Make troca a Data prevista por +3 dias úteis.
  const prazo = /^\d{4}-\d{2}-\d{2}$/.test(e.prazoCliente ?? "") ? e.prazoCliente! : "";
  // Garantia em análise: a taxa fica informada para o caso de a garantia ser negada.
  const emAnalise = garantiaLoja || e.tipoAtendimento === "garantia_fabricante";
  const taxa = e.taxaDispensada
    ? "taxa de análise dispensada"
    : e.taxaAnalise
      ? `taxa de análise informada R$ ${e.taxaAnalise.toFixed(2).replace(".", ",")}${emAnalise ? ", cobrada só se a garantia for negada" : ""}`
      : "";
  const internas = [
    e.teste ? MARCA_TESTE : "",
    `Entrada pelo Sistema de OS (${e.codigo})${taxa ? `; ${taxa}` : ""}`,
    prazo ? `Cliente precisa até ${dataBr(prazo)}` : "",
    linhaWhatsapp(e.mensagensPara),
    e.envioPeloSistema ? MARCA_BSH_FLOW : "",
  ].filter(Boolean).join("\n");

  const corpo: CorpoOsBling = {
    data: e.data,
    vendedor: { id: e.vendedorBlingId! },
    contato: { id: e.cliente.blingContatoId! },
    categoria: { id: e.tipoAtendimento === "garantia_fabricante" || garantiaLoja ? CATEGORIA_GARANTIA : CATEGORIA_VENDA_SERVICOS },
    equipamento: textoEquipamento(e.maquina, e.nomesEquipamento),
    descricaoProblema: linhasProblema.join("\n"),
    observacoes,
    observacoesInternas: internas,
    servicos: [{ produto: { id: e.servicoBlingId! }, horas: 1, precoLista: e.valorServico!, valorUnitario: e.valorServico!, valorTotal: e.valorServico! }],
    totalServicos: e.valorServico!,
    total: e.valorServico!,
  };
  // Nº de série + NF/remessa no mesmo campo, como a loja já escreve no Bling
  // ("... Nº 218 BOSCH REMESSA 8134", 751 OS). Pedido de Marcus (16/12): série, um bom
  // espaço e o nº da remessa. O PDF de orçamento e a busca já acham "REMESSA nnn" aí.
  const serie = limpo(e.maquina.numeroSerie);
  // Em garantia de fábrica o número é a NF de compra e já vai na 2ª linha do problema.
  const nota = e.tipoAtendimento === "garantia_fabricante" ? "" : limpo(e.notaFiscal);
  const campoSerie = [serie, nota ? `REMESSA ${nota}` : ""].filter(Boolean).join(ESPACO_SERIE_REMESSA);
  if (campoSerie) corpo.numeroSerieEquipamento = campoSerie;
  if (prazo) corpo.dataPrevista = prazo;
  return corpo;
}

/**
 * Próximo número de OS livre: o Bling (API) não numera sozinho e recusa número
 * repetido. Pega o maior número conhecido + 1 e pula os que já existem.
 */
export function proximoNumeroLivre(maiorConhecido: number, ocupados: Set<number>): number {
  let n = maiorConhecido + 1;
  while (ocupados.has(n)) n++;
  return n;
}

/**
 * Marca nas observações internas das OS cujas boas-vindas e etiqueta saem pelo próprio sistema
 * (Marcus, 20/12/2026: "marca e filtro no Make"). O robô de Boas-vindas do Make pula a OS que
 * tem esta marca; sem ela (OS aberta direto no Bling = contingência), o Make segue igual.
 */
export const MARCA_BSH_FLOW = "BSH FLOW: boas-vindas e etiqueta pelo sistema";

/** A OS lida do Bling tem a marca? Sem ela (gravada antes da virada ou direto no Bling), é do Make. */
export function temMarcaBshFlow(observacoesInternas: string | null | undefined): boolean {
  return String(observacoesInternas ?? "").includes(MARCA_BSH_FLOW);
}

/**
 * Lista de exceção (Marcus, 13 e 20/12/2026): a empresa não recebe WhatsApp, a não ser que a OS
 * tenha uma PESSOA DE CONTATO com WhatsApp escolhida, que tem prioridade sobre o cadastro.
 */
export function semWhatsappPorExcecao(naLista: boolean, celularPessoa: string | null | undefined): boolean {
  return naLista && !String(celularPessoa ?? "").replace(/\D/g, "");
}

/** Cliente de teste (protocolo de teste na conta real): nome tem "TESTE BSH". */
export function ehClienteTeste(nome: string): boolean {
  return /TESTE\s*BSH/i.test(nome.normalize("NFD").replace(/[̀-ͯ]/g, ""));
}

/** Limite do protocolo de teste: no máximo 3 OS gravadas na conta real. */
export const LIMITE_OS_TESTE = 3;

/**
 * Conferência depois de gravar (gestor, 20/12/2026): compara o que foi enviado ao Bling
 * com a OS relida logo em seguida. Devolve só o que ficou diferente (vazio = confirmada).
 * Texto é comparado sem diferença de espaços/quebras; as observações internas só precisam
 * CONTER o que o sistema mandou (os robôs do Make acrescentam linhas na frente depois).
 */
export type Divergencia = { campo: string; enviado: string; noBling: string };

type OsRelida = {
  numero?: unknown; data?: unknown; dataPrevista?: unknown; equipamento?: unknown; numeroSerieEquipamento?: unknown;
  descricaoProblema?: unknown; observacoes?: unknown; observacoesInternas?: unknown; total?: unknown; totalServicos?: unknown;
  contato?: { id?: unknown } | null; vendedor?: { id?: unknown } | null; categoria?: { id?: unknown } | null;
  situacao?: { nome?: unknown } | null;
  servicos?: { produto?: { id?: unknown } | null; horas?: unknown; quantidade?: unknown; valorUnitario?: unknown; valorTotal?: unknown }[] | null;
  pecas?: unknown[] | null;
};

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v)).replace(/\s+/g, " ").trim();
const dia = (v: unknown) => { const s = txt(v); return /^0000-00-00/.test(s) ? "" : s.slice(0, 10); };
const centavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const reais = (v: unknown) => `R$ ${(centavos(v) / 100).toFixed(2).replace(".", ",")}`;
const ident = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(Number(v)));

export function conferirOsGravada(enviado: CorpoOsBling, lida: OsRelida, situacaoEsperada = "Em aberto"): Divergencia[] {
  const d: Divergencia[] = [];
  const igual = (campo: string, a: string, b: string) => { if (a !== b) d.push({ campo, enviado: a || "(vazio)", noBling: b || "(vazio)" }); };
  igual("Número da OS", txt(enviado.numero), txt(lida.numero));
  igual("Cliente (contato)", ident(enviado.contato?.id), ident(lida.contato?.id));
  igual("Vendedor", ident(enviado.vendedor?.id), ident(lida.vendedor?.id));
  igual("Categoria", ident(enviado.categoria?.id), ident(lida.categoria?.id));
  igual("Data", dia(enviado.data), dia(lida.data));
  igual("Data prevista", dia(enviado.dataPrevista), dia(lida.dataPrevista));
  igual("Equipamento", txt(enviado.equipamento), txt(lida.equipamento));
  igual("Nº de série", txt(enviado.numeroSerieEquipamento), txt(lida.numeroSerieEquipamento));
  igual("Descrição do problema", txt(enviado.descricaoProblema), txt(lida.descricaoProblema));
  igual("Observações", txt(enviado.observacoes), txt(lida.observacoes));
  const obsEnviada = txt(enviado.observacoesInternas);
  if (obsEnviada && !txt(lida.observacoesInternas).includes(obsEnviada)) {
    d.push({ campo: "Observações internas", enviado: obsEnviada, noBling: txt(lida.observacoesInternas) || "(vazio)" });
  }
  const servicos = lida.servicos ?? [];
  if (servicos.length !== enviado.servicos.length) {
    d.push({ campo: "Serviços (quantidade de linhas)", enviado: String(enviado.servicos.length), noBling: String(servicos.length) });
  } else {
    enviado.servicos.forEach((s, i) => {
      const l = servicos[i];
      igual(`Serviço ${i + 1}: produto`, ident(s.produto.id), ident(l?.produto?.id));
      igual(`Serviço ${i + 1}: horas`, String(s.horas), String(Number(l?.horas ?? l?.quantidade ?? 0)));
      igual(`Serviço ${i + 1}: valor`, reais(s.valorUnitario), reais(l?.valorUnitario));
      igual(`Serviço ${i + 1}: total da linha`, reais(s.valorTotal), reais(l?.valorTotal));
    });
  }
  if ((lida.pecas ?? []).length) d.push({ campo: "Peças", enviado: "nenhuma", noBling: `${(lida.pecas ?? []).length} linha(s)` });
  igual("Total dos serviços", reais(enviado.totalServicos), reais(lida.totalServicos));
  igual("Total da OS", reais(enviado.total), reais(lida.total));
  const sit = txt(lida.situacao?.nome);
  if (sit && sit.toLowerCase() !== situacaoEsperada.toLowerCase()) d.push({ campo: "Situação", enviado: situacaoEsperada, noBling: sit });
  return d;
}

/** A OS relida no Bling é a desta entrada? (o código ATD vai nas observações internas). */
export function ehOsDoAtendimento(observacoesInternas: unknown, codigo: string): boolean {
  return Boolean(codigo) && String(observacoesInternas ?? "").includes(`(${codigo})`);
}
