// Chavinha: congelar pela conversa. Roda com: npm run teste:chavinha
import assert from "node:assert/strict";
import { entenderGelo, falaDeGelo, maisDias } from "../src/lib/chavinha-gelo.ts";
import { diaDoIso } from "../src/lib/oficina.ts";
let n = 0;
const agora = diaDoIso("2027-01-04") * 1440 + 600; // segunda
const t = (frase: string, quer: object | null) => { const r = entenderGelo(frase, agora); if (quer === null) assert.equal(r, null, frase); else assert.deepEqual(Object.fromEntries(Object.keys(quer).map((k) => [k, (r as Record<string, unknown>)?.[k]])), quer, `${frase} => ${JSON.stringify(r)}`); n++; console.log(`OK ${frase}`); };

t("Congele a OS 95001 até sexta porque o cliente viajou", { acao: "congelar", numeros: ["95001"], ate: "2027-01-08", motivo: "O cliente viajou" });
t("chavinha, congela a 95001 até dia 15/01, cliente pediu para esperar", { acao: "congelar", ate: "2027-01-15", motivo: "Cliente pediu para esperar" });
t("congelar 95001 até o dia 3", { ate: "2027-02-03", motivo: "" });
t("congele a 95001 até 20 de janeiro", { ate: "2027-01-20" });
t("congele a 95001 até 31/02", { ate: undefined });
t("congele a 95001 por 3 dias, aguardando pagamento", { ate: "2027-01-07", motivo: "Aguardando pagamento" });
t("congele a 95001 por uma semana", { ate: "2027-01-11" });
t("congele a 95001 até liberação manual", { ate: null });
t("congele a OS 95001 até eu avisar", { ate: null });
t("congele a 95001 até segunda ordem", { ate: null });
t("congele a 95001 até segunda", { ate: "2027-01-11" });
t("congele a 95001 até amanhã", { ate: "2027-01-05" });
t("congele a 95001 porque o cliente vem na segunda", { ate: undefined, motivo: "O cliente vem na segunda" });
t("congele a 95001 porque o cliente viajou, até sexta", { ate: "2027-01-08", motivo: "O cliente viajou" });
t("congele a 95001", { acao: "congelar", ate: undefined, motivo: "" });
t("congele a máquina do Bertolini até sexta", { acao: "congelar", numeros: [], nome: "bertolini", ate: "2027-01-08" });
t("descongele a 95001", { acao: "descongelar", numeros: ["95001"] });
t("tire o congelamento da 95001", { acao: "descongelar", numeros: ["95001"] });
t("prorrogue a 95001 até 20/01", { acao: "prorrogar", ate: "2027-01-20" });
t("prorrogar o congelamento da 95001 por mais 3 dias", { acao: "prorrogar", mais: 3 });
t("quais OS estão congeladas?", { acao: "congeladas", numeros: [] });
t("a 95001 está congelada?", { acao: "congeladas", numeros: ["95001"] });
t("por que a 95001 está congelada", { acao: "congeladas", numeros: ["95001"] });
t("não congele a 95001", { acao: "congeladas" });
t("quais as próximas liberações?", { acao: "liberacoes" });
t("quando a 95001 descongela?", { acao: "liberacoes", numeros: ["95001"] });
t("como está a 95001", null);
t("quais estão liberadas?", null);
assert.equal(falaDeGelo("máquinas do Jonathan"), false); assert.equal(maisDias("2027-01-10", 3, agora), "2027-01-13"); assert.equal(maisDias(null, 3, agora), "2027-01-07");
console.log(`\n${n + 3} OK`);
