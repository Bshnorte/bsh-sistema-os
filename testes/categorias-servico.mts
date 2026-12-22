// Serviço por categoria no Atendimento (gestor, 22/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/categorias-servico.mts
import {
  CATEGORIAS_SERVICO, avisosTensao, categoriaPeloNome, familiaDoTipo, nomeCategoria, sugerirCategorias,
  tensaoNoModelo, tipoNaoInformado, todasCategorias,
} from "../src/lib/categorias-servico.ts";
import { calcularTaxa } from "../src/lib/atendimento.ts";
import { faltasParaBling, textoEquipamento, type EntradaParaBling } from "../src/lib/os-para-bling.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

// Família pelo tipo
igual("furadeira de impacto", familiaDoTipo("Furadeira de impacto"), "FURADEIRA");
igual("furadeira/parafusadeira", familiaDoTipo("Furadeira /parafusadeira"), "FURADEIRA");
igual("martelos 2-4 kg", familiaDoTipo("Martelos 2-4 kg"), "MARTELO");
igual("esmerilha", familiaDoTipo("Esmerilha"), "ESMERILHADEIRA");
igual("esmerilhadeira angular", familiaDoTipo("Esmerilhadeira angular"), "ESMERILHADEIRA");
igual("esmeril reto", familiaDoTipo("Esmeril reto"), "ESMERIL");
igual("serra mármore (acento)", familiaDoTipo("Serra mármore"), "SERRA");
igual("lavadora: sem categoria", familiaDoTipo("Lavadora de alta pressão"), null);
igual("não informado: sem categoria", familiaDoTipo("Não informado"), null);

// Sugestão: 3 opções, sugerida marcada, preço da tabela
const vazio: { id: number; nome: string; preco: number }[] = [];
const fur = sugerirCategorias("Furadeira de impacto", "220V", vazio);
igual("furadeira: 3 opções", fur.map((o) => [o.categoria.ref, o.preco, o.sugerida]), [["GSB 13 RE", 40, true], ["GSB 18V-50", 45, false], ["GSR 7-14 E", 50, false]]);
igual("furadeira: nome", fur[0].nome, "SERVIÇO DE MANUTENÇÃO – CATEGORIA FURADEIRA (REF. GSB 13 RE)");
igual("furadeira: ainda não cadastrada", fur[0].servicoId, null);
igual("furadeira bateria sugere GSB 18V-50", sugerirCategorias("Furadeira", "bateria", vazio).find((o) => o.sugerida)?.categoria.ref, "GSB 18V-50");
const mar = sugerirCategorias("Martelos 2-4 kg", "127V", vazio);
igual("martelete: GBH 2-24 D sugerido no meio", mar.map((o) => [o.categoria.ref, o.sugerida]), [["GBH 180-LI", false], ["GBH 2-24 D", true], ["GBH 5-40 DCE", false]]);
igual("demolição sugere GSH 27", sugerirCategorias("Martelo de demolição", "220V", vazio).filter((o) => o.sugerida).map((o) => o.categoria.ref), ["GSH 27"]);
igual("serra circular sugere GKS 150", sugerirCategorias("Serra circular", "127V", vazio).find((o) => o.sugerida)?.categoria.ref, "GKS 150");
igual("policorte: 1 opção", sugerirCategorias("Policorte", "220V", vazio).length, 1);
igual("tipo desconhecido: nada", sugerirCategorias("Lavadora", "220V", vazio), []);

// Cadastrada no Bling: usa id e preço do Bling (nome casa sem acento/traço)
const bling = [{ id: 777, nome: "SERVICO DE MANUTENCAO - CATEGORIA FURADEIRA (REF. GSB 13 RE)", preco: 42 }];
const fb = sugerirCategorias("Furadeira", "127V", bling)[0];
igual("cadastrada: id do Bling", fb.servicoId, 777);
igual("cadastrada: preço do Bling", fb.preco, 42);
igual("taxa 70% de 40 = 30 (múltiplo de 5 acima)", calcularTaxa(40), 30);
igual("taxa 70% de 80 = 60", calcularTaxa(80), 60);

// Reabrir pela descrição gravada
igual("pelo nome", categoriaPeloNome(nomeCategoria({ rotulo: "SERRA MÁRMORE", ref: "GDC 150" }), vazio)?.preco, 40);
igual("nome qualquer", categoriaPeloNome("Manutenção furadeira", vazio), null);

// Lista: nomes únicos, sem "OUTRAS", uma padrão por família
const nomes = CATEGORIAS_SERVICO.map(nomeCategoria);
igual("nomes únicos", new Set(nomes).size, nomes.length);
igual("todas", todasCategorias(vazio).length, CATEGORIAS_SERVICO.length);
const familias = [...new Set(CATEGORIAS_SERVICO.map((c) => c.familia))];
igual("uma padrão por família", familias.filter((f) => CATEGORIAS_SERVICO.filter((c) => c.familia === f && c.padrao).length !== 1), []);
igual("nome cabe no Bling (120)", nomes.filter((n) => n.length > 120), []);

// Tipo "Não informado" trava; tensão só avisa
igual("tipo vazio", tipoNaoInformado(""), true);
igual("tipo Não informado", tipoNaoInformado("Não informado"), true);
igual("tipo Outras maquinas", tipoNaoInformado("Outras maquinas"), true);
igual("tipo furadeira", tipoNaoInformado("Furadeira"), false);
igual("tensão no modelo", tensaoNoModelo("DWD502-B2 220V"), "220V");
igual("tensão no modelo 127 V", tensaoNoModelo("GSB 13 RE 127 V"), "127V");
igual("modelo com 18V não é tensão de tomada", tensaoNoModelo("GSB 18V-50"), null);
igual("sem tensão no modelo", tensaoNoModelo("GDC 150"), null);
igual("avisos: sem tensão", avisosTensao("GDC 150", "").length, 1);
igual("avisos: outra + no modelo", avisosTensao("DWD502 220V", "outra").length, 2);
igual("avisos: tudo certo", avisosTensao("GDC 150", "127V"), []);

// Bling: tensão não sai repetida; tipo não informado trava a gravação
const maq = { tipo: "Furadeira de impacto", marca: "DeWalt", modelo: "DWD502-B2 220V", tensao: "220V", numeroSerie: "" };
igual("equipamento sem 220V 220V", textoEquipamento(maq), "FURADEIRA DE IMPACTO DWD502-B2 220V DEWALT");
const base = {
  codigo: "ATD-000001", tipoAtendimento: "normal", data: "2026-12-22", cliente: { nome: "Fulano", blingContatoId: 1 }, nomesEquipamento: {},
  maquina: { ...maq, tipo: "Não informado" }, defeitosRapidos: [], defeitoRelatado: "", condicao: [], condicaoObs: "", acessorios: [],
  acessoriosNenhum: true, acessoriosObs: "", pedidosCliente: "", servicoBlingId: 1, servicoDescricao: null, valorServico: 40,
  taxaAnalise: 30, taxaDispensada: false, osAnteriorNumero: "", retornoDentroPrazo: null, mauUso: null, garantiaFabricante: "",
  garantiaLinha: "", notaFiscal: "", prazoCliente: null, mensagensPara: null, vendedorBlingId: 1, teste: false, envioPeloSistema: false,
};
igual("Bling trava tipo não informado", faltasParaBling(base as unknown as EntradaParaBling).some((f) => f.includes("função da máquina")), true);
igual("Bling aceita tipo certo", faltasParaBling({ ...base, maquina: maq } as unknown as EntradaParaBling), []);
igual("categoria não cadastrada trava com aviso claro", faltasParaBling({ ...base, maquina: maq, servicoBlingId: null, servicoDescricao: nomes[0] } as unknown as EntradaParaBling).some((f) => f.includes("cadastrar")), true);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
