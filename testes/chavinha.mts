// Chavinha: regras do navegador (gestor, 16/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/chavinha.mts
import { caminhoImagem, fraseDoAviso, recebeFalhaDeEnvio, imagensDe, precisaReduzir, agruparPendencias, contextoDaTela, horaDeLembrar, osNoTexto, pessoaNoComeco, quando, respostasRapidas, type Conversa } from "../src/lib/chavinha.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Exemplo real do gestor
const exemplo = "Janderson, porque o porta escovas da 98767 foi solicitado, ele esta danificado?";
const pessoas = [
  { id: "1", nome: "Janderson Teste" }, { id: "2", nome: "Neto" }, { id: "3", nome: "Patrícia Souza" }, { id: "4", nome: "Patricia Lima" },
];
ok(pessoaNoComeco(exemplo, pessoas)?.id === "1", "acha a pessoa pelo primeiro nome no começo");
ok(osNoTexto(exemplo) === "98767", "acha a OS sem a palavra OS ('da 98767')");
ok(osNoTexto("ver a OS 95016 hoje") === "95016", "OS 95016");
ok(osNoTexto("os95016") === "95016", "os95016 grudado");
ok(osNoTexto("ligar 92991234567") === null, "telefone não é OS");
ok(osNoTexto("custa R$ 12.500,00") === null, "valor não é OS");
ok(osNoTexto("chegou 2 caixas") === null, "número pequeno não é OS");
ok(pessoaNoComeco("neto: tem a peça?", pessoas)?.id === "2", "minúscula e dois-pontos");
ok(pessoaNoComeco("Patricia, viu?", pessoas) === null, "duas Patricias: não adivinha");
ok(pessoaNoComeco("Patrícia Souza, viu?", pessoas)?.id === "3", "nome completo desempata");
ok(pessoaNoComeco("Tem a peça X?", pessoas) === null, "sem nome no começo");

// Respostas de um toque
ok(respostasRapidas({ pergunta: true, opcoes: ["Danificado", "Desgaste normal"], nivel: "urgente" })[0] === "Danificado", "opções de quem perguntou vêm primeiro");
ok(respostasRapidas({ pergunta: true, opcoes: null, nivel: "normal" }).includes("Sim"), "pergunta sem opções: Sim/Não");
ok(respostasRapidas({ pergunta: false, opcoes: null, nivel: "critico" })[0].startsWith("Recebi"), "crítico: Recebi");

// Contexto da tela
ok(contextoDaTela("/atendimentos/0b8f1c2e-1111-4a2b-9c3d-123456789abc", "").atendimentoId === "0b8f1c2e-1111-4a2b-9c3d-123456789abc", "atendimento aberto");
ok(contextoDaTela("/painel", "?c_os=98767").os === "98767", "OS no filtro do Painel");
ok(contextoDaTela("/painel", "?q=fulano").os === null, "busca por nome não é OS");

// Lembretes
const agora = Date.now();
ok(horaDeLembrar("normal", undefined, 10, agora), "primeiro aviso sai logo");
ok(!horaDeLembrar("normal", agora - 5 * 60000, 10, agora), "normal: espera 10 min");
ok(horaDeLembrar("normal", agora - 10 * 60000, 10, agora), "normal: lembra com 10 min");
ok(horaDeLembrar("urgente", agora - 5 * 60000, 10, agora), "urgente: lembra na metade");
ok(!horaDeLembrar("critico", undefined, 10, agora), "crítico não usa lembrete (trava a tela)");

// Quando
const ref = new Date("2026-12-16T15:00:00Z");
ok(quando("2026-12-16T14:59:30Z", ref) === "agora", "agora");
ok(quando("2026-12-16T14:50:00Z", ref) === "10 min", "10 min");
ok(quando("2026-12-15T15:00:00Z", ref).startsWith("ontem"), "ontem");

// Pendências por destino
const c = (id: string, setor: string | null, pessoa: string | null, criado: string) => ({ id, para_setor: setor, para_usuario: pessoa, criado_em: criado }) as Conversa;
const g = agruparPendencias([c("a", "Oficina", null, "2"), c("b", null, "Neto", "1"), c("c", "Oficina", null, "1")]);
ok(g[0].destino === "Setor Oficina" && g[0].itens.length === 2 && g[0].itens[0].id === "c", "agrupa por destino, mais antigas primeiro");

// Prints
const arq = (type: string, size = 1000) => ({ type, size }) as File;
ok(imagensDe([arq("image/png"), arq("text/plain"), arq("image/jpeg")]).length === 2, "só imagens entram");
ok(!precisaReduzir(arq("image/png", 800000)), "print pequeno vai como está");
ok(precisaReduzir(arq("image/png", 3000000)), "print grande é reduzido");
ok(precisaReduzir(arq("image/heic", 1000)), "formato não aceito é convertido");
ok(caminhoImagem("u1", "image/jpeg", 1, 0.5).startsWith("u1/1-") && caminhoImagem("u1", "image/jpeg", 1, 0.5).endsWith(".jpg"), "caminho na pasta da pessoa");

// Falha de envio ao cliente (23/12/2026): gestor e Neto, e a tela só cita quem recebeu
const equipe = [{ nome: "vendas", perfil: "gestor" }, { nome: "jose oliveira neto", perfil: "vendedor" }, { nome: "Caio Teste", perfil: "vendedor" }, { nome: "Netolino", perfil: "vendedor" }];
ok(equipe.filter(recebeFalhaDeEnvio).map((u) => u.nome).join() === "vendas,jose oliveira neto", "aviso de falha vai ao gestor e ao Neto");
ok(fraseDoAviso(["vendas", "jose oliveira neto"]) === "Avisados na Chavinha: vendas e jose oliveira neto.", "diz quem foi avisado");
ok(/NÃO saiu/.test(fraseDoAviso([])), "ninguém avisado: a tela diz que não saiu");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
