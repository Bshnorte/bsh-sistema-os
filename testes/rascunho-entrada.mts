// "Novo atendimento" começa zerado e pergunta antes de perder o que foi preenchido (gestor, 15/12).
// Uso: node --experimental-strip-types testes/rascunho-entrada.mts
import { entradaPreenchida, geracaoAtual, lerCampos, novaGeracao, ouvirGeracao, outroClienteNaEntrada } from "../src/lib/rascunho-entrada.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const form = (pares: [string, unknown][]) => ({ entries: () => pares[Symbol.iterator]() });

const vazio = lerCampos(form([["id", ""], ["prazo_cliente", "2026-12-21"], ["tipo_atendimento", "normal"]]));
const comDefeito = lerCampos(form([["id", ""], ["prazo_cliente", "2026-12-21"], ["tipo_atendimento", "normal"], ["defeito", "não liga"]]));
const comArquivo = lerCampos(form([["id", ""], ["prazo_cliente", "2026-12-21"], ["tipo_atendimento", "normal"], ["arquivo", { name: "x.jpg" }]]));

ok(lerCampos(null) === null, "sem formulário na tela: nada para comparar");
ok(!entradaPreenchida(null, vazio, false), "ninguém mexeu na tela: não pergunta");
ok(!entradaPreenchida(vazio, vazio, false), "mexeu mas deixou igual (só clicou): não pergunta");
ok(entradaPreenchida(vazio, comDefeito, false), "escreveu o defeito: pergunta");
ok(!entradaPreenchida(vazio, comArquivo, false), "campo de arquivo não conta (as fotos contam pela fila)");
ok(entradaPreenchida(null, vazio, true), "tirou foto (esperando para subir): pergunta");

let avisos = 0;
const parar = ouvirGeracao(() => avisos++);
const g0 = geracaoAtual();
ok(!outroClienteNaEntrada(null), "cliente novo (sem cadastro): não zera");
ok(!outroClienteNaEntrada("cli-A"), "escolheu o cliente A depois de começar: mantém o preenchido");
ok(!outroClienteNaEntrada("cli-A"), "continua no cliente A (ida e volta de outra tela): mantém");
ok(outroClienteNaEntrada("cli-B"), "aparece o cliente B: é outro atendimento, zera");
novaGeracao("cli-B");
ok(geracaoAtual() === g0 + 1 && avisos === 1, "nova vez do atendimento avisa a tela (monta de novo, vazia)");
ok(!outroClienteNaEntrada("cli-B"), "depois de zerar, o cliente B é o desta vez");
novaGeracao();
ok(!outroClienteNaEntrada("cli-A"), "\"Novo atendimento\" esquece o cliente: o próximo escolhido não zera de novo");
novaGeracao(null, "cli-A");
ok(!outroClienteNaEntrada("cli-A"), "\"Novo atendimento\" saindo do cliente A: a tela ainda mostra A por um instante e não conta");
ok(!outroClienteNaEntrada(null) && !outroClienteNaEntrada("cli-C"), "começou como cliente novo e escolheu C: mantém o preenchido");
ok(outroClienteNaEntrada("cli-D"), "depois aparece D: zera");
parar();
novaGeracao();
ok(avisos === 3, "tela que saiu não recebe mais aviso");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
