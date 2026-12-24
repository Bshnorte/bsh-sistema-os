// Chavinha: regras do navegador (gestor, 16/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/chavinha.mts
import { caminhoImagem, fraseDoAviso, recebeFalhaDeEnvio, imagensDe, precisaReduzir, contextoDaTela, horaDeLembrar, osNoTexto, pessoaNoComeco, quando, respostasRapidas, separarAbertas, type Conversa } from "../src/lib/chavinha.ts";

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

// Em aberto: de quem é a vez (pedaço 1, 24/12/2026)
const agoraAb = new Date("2026-12-24T16:00:00Z").getTime();
const ha = (h: number) => new Date(agoraAb - h * 3600000).toISOString();
const fala = (autor_id: string, horas: number, lida = true) => ({ id: autor_id + horas, autor_id, criado_em: ha(horas), lida }) as Conversa["respostas"][number];
const conv = (id: string, x: Partial<Conversa>) => ({ id, autor_id: "outro", para_mim: true, nivel: "normal", criado_em: ha(1), recebido_em: null, resolvido_em: null, lida: true, respostas: [], ...x }) as Conversa;
const nomes = (l: Conversa[]) => l.map((c) => c.id).join(",");
const g = separarAbertas([
  conv("nova", {}),
  conv("antiga", { criado_em: ha(100) }),
  conv("critica", { nivel: "critico" }),
  conv("minha", { autor_id: "eu", para_mim: false }),
  conv("respondi", { recebido_em: ha(1), respostas: [fala("eu", 1)] }),
  conv("responderam", { autor_id: "eu", para_mim: false, recebido_em: ha(1), criado_em: ha(3), respostas: [fala("outro", 1)] }),
  conv("parada", { criado_em: ha(90), recebido_em: ha(80), respostas: [fala("eu", 80)] }),
  conv("paradaNaoLida", { autor_id: "eu", para_mim: false, criado_em: ha(90), recebido_em: ha(80), respostas: [fala("outro", 80, false)] }),
  conv("alheia", { para_mim: false }),
  conv("resolvida", { resolvido_em: ha(1) }),
], "eu", agoraAb);
ok(nomes(g.comVoce) === "critica,antiga,paradaNaoLida,responderam,nova", "com você: crítico, depois o mais antigo; sem resposta nunca é escondido");
ok(nomes(g.esperando) === "minha,respondi", "esperando os outros: a última fala é minha");
ok(nomes(g.foraDoPrazo) === "alheia", "conversa de outras pessoas fora do prazo fica em grupo próprio");
ok(nomes(g.faltaEncerrar) === "parada", "respondida e parada há dias: falta encerrar");
ok(!Object.values(g).flat().some((c) => c.id === "resolvida"), "resolvida não aparece em aberto");
const lidaAgora = separarAbertas([conv("x", { criado_em: ha(90), recebido_em: ha(80), respostas: [fala("outro", 80)] })], "eu", agoraAb, new Set(["x"]));
ok(lidaAgora.comVoce.length === 1, "resposta antiga lida agora não some da frente enquanto o painel está aberto");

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
