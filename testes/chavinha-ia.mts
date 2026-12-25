// Chavinha com IA: o que ela aceita da IA (sem chamar a IA).
// Uso: node --experimental-strip-types testes/chavinha-ia.mts
import { INSTRUCOES_CHAVINHA, lerInterpretacao, textoDaPergunta } from "../src/lib/chavinha-ia.ts";
import { entraNaConsulta, fraseDaLista, lerConsulta, SITUACOES } from "../src/lib/chavinha-consultas.ts";
import { dependeDoAnterior, soQuerVerAOs } from "../src/lib/chavinha.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const le = (o: unknown, citado = "") => lerInterpretacao(typeof o === "string" ? o : JSON.stringify(o), citado);

ok(SITUACOES.every((s) => INSTRUCOES_CHAVINHA.includes(`${s.chave} (`)), "instruções listam todas as situações");
const l = le('Claro: {"tipo":"lista","situacoes":["aprovada"],"maquina":"makita","minDias":10,"ordem":"tempo"}');
ok(l?.tipo === "lista" && l.consulta.maquina === "makita" && l.consulta.minDias === 10 && l.consulta.ordem === "tempo", "lista com marca e tempo");
ok(le({ tipo: "lista", situacoes: ["aprovada", "inventada"] }) === null, "situação inventada: recusa, não mostra outra lista");
ok(le({ tipo: "lista", situacoes: ["aprovada"], saida: "mes que vem" }) === null, "saída que o sistema não sabe: recusa");
ok(le({ tipo: "lista", situacoes: [] }) === null, "lista sem filtro nenhum: recusa");
ok(le({ tipo: "lista", situacoes: [], quem: { nome: "Bertolini", papel: "cliente" } })?.tipo === "cliente", "só cliente vira a consulta de cliente");
ok(le({ tipo: "os", numeros: ["95078"] }, "e a 95078?")?.tipo === "os" && le({ tipo: "os", numeros: ["95079"] }, "e a 95078?") === null, "OS que ninguém citou: recusa");
ok(le({ tipo: "fala", texto: "Você quer as prontas para a oficina ou as que o cliente já pode retirar?" })?.tipo === "fala", "pergunta de volta");
ok(le({ tipo: "fala", texto: "Temos 12 aprovadas." }) === null, "fala com número: recusa (a IA não tem o dado)");
ok(le("não sei") === null && le({ tipo: "apagar", os: "95078" }) === null, "lixo ou comando: recusa");
ok(textoDaPergunta("e amanhã?", [{ quem: "pessoa", texto: "o que sai hoje" }], ["Janderson"], "2026-12-25").includes("sexta-feira") && textoDaPergunta("x", [], ["Janderson"], "2026-12-25").includes("Janderson"), "vai com o dia, a oficina e a conversa anterior");

ok(lerConsulta({ situacoes: ["<script>"], quem: { nome: "<b>" } })?.quem?.nome === "b" && lerConsulta(null) === null && lerConsulta({}) === null, "consulta de fora é limpa");
const o = { situacao: "Aprovada", grupos: [], saida: null, maquina: "MARTELETE GBH 2-24 D 220V BOSCH", dias: 12 };
const c = (x: object) => ({ situacoes: ["aprovada"], qualquer: false, saida: null, ...x });
ok(entraNaConsulta(o, c({ maquina: "gbh2 24" }), "2026-12-25") && !entraNaConsulta(o, c({ maquina: "makita" }), "2026-12-25"), "máquina com ou sem hífen");
ok(entraNaConsulta(o, c({ minDias: 10 }), "2026-12-25") && !entraNaConsulta({ ...o, dias: null }, c({ minDias: 10 }), "2026-12-25"), "tempo mínimo");
ok(fraseDaLista(2, c({ maquina: "makita", minDias: 10 }), "2026-12-25", null) === 'São 2 OS em Aprovada, de máquina "makita", há 10 dias ou mais:', "frase diz todos os filtros usados");

ok(["e dessas, quais falta lavar?", "e a do Neto?", "quem é o técnico dela?"].every(dependeDoAnterior), "frase que depende da anterior");
ok(["quais as OS em aprovada?", "o que sai essa semana", "quais estão aprovadas", "como está a 95078"].every((t) => !dependeDoAnterior(t)), "frase completa não depende");
ok(["comom esta a 95078", "fale tudo sobre a OS 95078 e a 95037", "95078"].every(soQuerVerAOs) && !soQuerVerAOs("a peça da 95078 já chegou?") && !soQuerVerAOs("quem é o técnico da 95078"), "pergunta simples de OS não gasta IA");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
