// Chavinha: regras do navegador (gestor, 16/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/chavinha.mts
import { apelido, doCliente, nomesParecidos, ehRobo, entenderPedido, falasDaEquipe, haQuanto, saudacao, caminhoImagem, fraseDoAviso, recebeFalhaDeEnvio, imagensDe, precisaReduzir, contextoDaTela, horaDeLembrar, osNoTexto, pessoaNoComeco, quando, respostasRapidas, separarAbertas, type Conversa } from "../src/lib/chavinha.ts";
import { minutosComerciais } from "../src/lib/horario-comercial.ts";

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

// Conversa: o que ela entende (24/12/2026)
const ped = (t: string) => { const p = entenderPedido(t); return p.tipo + ("numeros" in p ? ":" + p.numeros.join(",") : ""); };
ok(ped("comom esta a 95078") === "os:95078", "caso real: 'comom esta a 95078'");
ok(ped("fale tudo sobre a OS 95078 e a 95037") === "os:95078,95037", "duas OS na mesma pergunta");
ok(ped("a peça da 95078 já foi trocada?") === "os:95078", "'trocada' é pergunta, não comando");
ok(ped("a 95078 tem desconto?") === "os:95078", "pergunta sobre desconto");
ok(ped("avisar quando a os 89544 ficar pronta") === "ainda_nao:89544", "aviso: ainda não");
ok(ped("mude a 95064 para consertar equipamento") === "ainda_nao:95064", "comando: ainda não");
ok(ped("passe a 95101 na frente") === "ainda_nao:95101", "passar na frente: ainda não");
ok(ped("mande ao cliente o link da 95058") === "ainda_nao:95058", "mandar ao cliente: ainda não");
ok(ped("bom dia") === "sem_numero", "sem número");
const cli = (t: string) => { const p = entenderPedido(t); return p.tipo === "cliente" ? p.nome.toLowerCase() : p.tipo; };
ok(cli("consegue me dizer as maquinas o jonathan?") === "jonathan", "caso real: 'as maquinas o jonathan?'");
ok(cli("quais as máquinas do João da Silva") === "joão silva", "nome e sobrenome");
ok(cli("todas as OS não finalizadas da Bertolini") === "bertolini", "não finalizadas de uma empresa");
ok(cli("o que a Amazon Aço tem aqui?") === "amazon aço", "o que a empresa tem aqui");
ok(cli("me mande as maquinas do jonathan") === "jonathan", "'me mande' é para mostrar, não para enviar");
ok(cli("Jonathan Souza") === "jonathan souza", "só o nome também vale");
ok(cli("quanto o jonathan deve") === "jonathan", "quanto o cliente deve");
ok(["bom dia", "obrigado", "vou almoçar e volto mais tarde", "tudo bem?"].every((t) => cli(t) === "sem_numero"), "conversa solta não vira nome de cliente");
ok(cli("quais as máquinas paradas?") === "consulta" && cli("quando sai a máquina do jonathan?") === "jonathan", "paradas é situação do PCP; 'quando sai' não entra no nome");
ok(cli("mande as máquinas do jonathan para o cliente") === "ainda_nao" && cli("me mande um aviso quando a 95078 ficar pronta") === "ainda_nao", "enviar e avisar continuam 'ainda não'");
const base = ["Jhonatan Lima", "JONATHAN SOUZA", "Bertolini da Amazônia LTDA", "Ana Paula", "Anastácia"].map((cliente) => ({ cliente }));
const acha = (n: string) => doCliente(n, base).map((x) => x.cliente).join("|");
ok(acha("jonathan") === "Jhonatan Lima|JONATHAN SOUZA", "Jonathan e Jhonatan: acha os dois");
const parec = (n: string) => nomesParecidos(n, [{ cliente: "JONATHAN LUCAS MENDONCA DA SILVA" }, ...base]).map((x) => x.cliente).join("|");
ok(doCliente("jonathan", [{ cliente: "JONATHAN LUCAS MENDONCA DA SILVA" }]).length === 1, "caso real (25/12): primeiro nome acha o nome completo");
ok(["jonatham", "jonatas", "jonathas", "joanthan"].every((n) => acha(n) === "" && parec(n).startsWith("JONATHAN LUCAS")), "letra trocada: não afirma, só sugere");
ok(parec("ana") === "" && parec("pedro") === "" && parec("jonatham pereira") === "", "nome curto ou diferente não é sugerido");
ok(["procura o jonathan", "procure jonathan", "ache o jonathan", "consegue achar o jonathan?", "busque por jonathan", "tem alguma coisa do jonathan?"].every((t) => cli(t) === "jonathan"), "procurar, achar e buscar também são pergunta de cliente");
ok(["acho que vou almoçar", "achei!"].every((t) => cli(t) === "sem_numero"), "'acho que' é conversa solta");
ok(acha("jonathan souza") === "JONATHAN SOUZA", "sobrenome separa");
ok(acha("ana") === "Ana Paula" && acha("berto") === "Bertolini da Amazônia LTDA", "palavra inteira antes; começo do nome só se não houver");
ok(acha("jonathan pereira") === "" && acha("li") === "", "todas as palavras precisam bater");
const quatro = entenderPedido("95001 95002 95003 95004"); ok(quatro.tipo === "os" && quatro.numeros.length === 3 && quatro.sobraram === 1, "no máximo 3 por vez, e diz que sobrou");
ok(apelido("jose oliveira neto") === "Neto" && apelido("PATRICIA POLICARPO") === "Patricia" && apelido("vendas") === "Vendas" && apelido("Neto") === "Neto", "nome como a loja chama");
ok(pessoaNoComeco("Neto, tem a peça?", [{ id: "9", nome: "jose oliveira neto" }])?.id === "9", "'Neto,' acha jose oliveira neto");
ok(ehRobo({ nome: "robo-revisao-ia" }) && !ehRobo({ nome: "Roberto" }), "robô fora do Para");
ok(saudacao("vendas", 2, new Date("2026-12-24T18:00:00Z")) === "Boa tarde, Vendas. Você tem 2 assuntos esperando você.", "saudação em Manaus");
ok(haQuanto("2026-12-19T13:28:00Z", new Date("2026-12-24T18:00:00Z").getTime()) === "5 dias", "há 5 dias");
const fe = (id: string, em: string, x: object) => ({ id, autor_id: "eu", autor: "Eu", para_usuario: "Neto", para_setor: null, para_mim: false, texto: id, criado_em: em, lida: true, respostas: [], ...x }) as unknown as Conversa;
const agoraF = new Date("2026-12-24T18:00:00Z");
const listaF = falasDaEquipe([
  fe("hoje", "2026-12-24T12:00:00Z", { respostas: [{ id: "r1", autor_id: "n", autor: "Neto", texto: "sim", criado_em: "2026-12-24T13:00:00Z", lida: true }] }),
  fe("velha", "2026-12-19T12:00:00Z", { respostas: [{ id: "r2", autor_id: "n", autor: "Neto", texto: "ok", criado_em: "2026-12-20T13:00:00Z", lida: false }] }),
  fe("dos-outros", "2026-12-24T12:00:00Z", { autor_id: "p" }),
], "eu", new Set(), agoraF).map((f) => f.id).join(",");
ok(listaF === "r2,hoje,r1", "Conversa: hoje + não lidas, por hora, só do que participo: " + listaF);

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

// Horário comercial (gestor, 26/12/2026). 26/12 é sábado; 25/12 é feriado.
const mm = (de: string, ate: string) => minutosComerciais(Date.parse(`${de}:00-04:00`), Date.parse(`${ate}:00-04:00`), new Set(["2026-12-25"]));
ok(mm("2026-12-22T09:00", "2026-12-22T10:00") === 60, "dia normal: 1 hora é 1 hora");
ok(mm("2026-12-22T16:30", "2026-12-23T08:30") === 60, "de um dia para o outro: a noite não conta");
ok(mm("2026-12-26T11:30", "2026-12-28T08:30") === 60, "sábado 11:30 a segunda 8:30: 1 hora");
ok(mm("2026-12-24T16:30", "2026-12-26T08:30") === 60, "feriado de Natal não conta");
ok(mm("2026-12-25T09:00", "2026-12-25T15:00") === 0 && mm("2026-12-27T09:00", "2026-12-27T15:00") === 0, "feriado e domingo: zero");
ok(mm("2026-12-21T00:00", "2026-12-28T00:00") === (4 * 9 + 4) * 60, "semana do Natal: 4 dias de 9 h e sábado de 4 h");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
