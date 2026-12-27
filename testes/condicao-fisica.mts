// Condição física com notas de 0 a 10 (visual aprovado pelo gestor em 27/12/2026).
// Uso: npm run teste:condicao-fisica   (sem banco nem rede)
import {
  CARACTERISTICAS, NAO_AVALIADO, NAO_SE_APLICA, contagemTexto, defeitosDeSeguranca, ehAvaliacaoNova, faixaDaNota,
  lerCondicao, mediaTexto, preencherEmBranco, resumoCondicao, textoCondicao, valorResposta, type Resposta,
} from "../src/lib/condicao-fisica.ts";
import { CONDICOES, CONDICOES_ANTIGAS } from "../src/lib/atendimento.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

ok(CARACTERISTICAS.length === 6, "6 características");
ok([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(faixaDaNota).join() === "péssima,péssima,ruim,ruim,regular,regular,boa,boa,muito boa,muito boa,excelente", "palavras da escala");

// Zero, N/A e Não avaliado são três coisas diferentes
const r3: Record<string, Resposta> = { cond_carcaca: 0, cond_cabo: NAO_SE_APLICA, cond_metalicos: NAO_AVALIADO };
const s3 = resumoCondicao(r3);
ok(s3.media === 0 && s3.avaliadas === 1 && s3.naoSeAplica === 1 && s3.naoAvaliadas === 1 && s3.semResposta.length === 3, "zero conta como nota; N/A e Não avaliado são contados à parte");
const m = resumoCondicao({ cond_carcaca: 8, cond_cabo: NAO_SE_APLICA, cond_metalicos: NAO_AVALIADO, cond_parafusos: 6 });
ok(m.media === 7 && contagemTexto(m) === "2 de 6 avaliadas · 1 N/A · 1 não avaliada", "N/A e Não avaliado não puxam a média: " + contagemTexto(m));
ok(resumoCondicao({ cond_cabo: NAO_SE_APLICA }).media === null, "sem nenhuma nota não existe média (não vira zero)");
ok(mediaTexto(6.75) === "6,8" && mediaTexto(10) === "10,0", "média com uma casa");

// Gravar e ler de volta
const respostas: Resposta[] = [10, NAO_SE_APLICA, NAO_AVALIADO, 0, 7, 3];
const gravado = [...CARACTERISTICAS.map((c, i) => valorResposta(c.nome, respostas[i])), "Defeito: Cabo remendado", "Defeito: Oxidação"];
const lido = lerCondicao(gravado);
ok(igual(CARACTERISTICAS.map((c) => lido.respostas[c.campo]), respostas) && igual(lido.defeitos, ["Cabo remendado", "Oxidação"]) && !lido.antigas.length, "o que é gravado é lido de volta igual");
ok(gravado.every((v) => CONDICOES.includes(v)), "a gravação aceita todos os valores da escala nova");
ok(!["Carcaça: 11", "Carcaça: -1", "Carcaça: 7,5", "Carcaça: ", "Defeito: inventado"].some((v) => CONDICOES.includes(v)), "valor fora da escala é recusado na gravação");

// Avaliações antigas
const antiga = ["Carcaça: Riscada", "Cabo: Bom", "Partes metálicas: Oxidadas", "Estado geral: Regular"];
const a = lerCondicao(antiga);
ok(!ehAvaliacaoNova(a) && igual(a.antigas, antiga) && resumoCondicao(a.respostas).media === null, "avaliação antiga fica como está: sem nota e sem média");
ok(textoCondicao(antiga) === antiga.join(", "), "texto da avaliação antiga não muda");
ok(CONDICOES_ANTIGAS.every((v) => { const x = lerCondicao([v]); return !ehAvaliacaoNova(x) && x.antigas[0] === v; }), `nenhum dos ${CONDICOES_ANTIGAS.length} valores antigos vira nota ou defeito novo`);
ok(CONDICOES_ANTIGAS.every((v) => CONDICOES.includes(v)), "valores antigos continuam aceitos");

// Preenchimento rápido
const p = preencherEmBranco({ cond_carcaca: 4, cond_cabo: NAO_SE_APLICA, cond_metalicos: NAO_AVALIADO }, ["Parafusos ausentes"], 9);
ok(p.respostas.cond_carcaca === 4 && p.respostas.cond_cabo === NAO_SE_APLICA && p.respostas.cond_metalicos === NAO_AVALIADO, "preenchimento rápido respeita nota, N/A e Não avaliado já marcados");
ok(p.respostas.cond_parafusos === undefined && igual(p.puladas, ["Parafusos e fixações"]) && p.respostas.cond_limpeza === 9 && p.respostas.cond_estetica === 9, "e deixa em branco o item com defeito marcado");

ok(igual(defeitosDeSeguranca(["Oxidação", "Cabo remendado"]), ["Cabo remendado"]) && defeitosDeSeguranca(["Oxidação"]).length === 0, "defeito de segurança é identificado, seja qual for a nota");

const t = textoCondicao(gravado);
ok(t === "notas de 0 a 10, só visual: Carcaça 10, Cabo e plugue N/A, Componentes metálicos externos Não avaliado, Parafusos e fixações 0, Limpeza e contaminação 7, Conservação estética geral 3. Média 5,0 (4 de 6 avaliadas). Defeitos vistos: Cabo remendado, Oxidação", "texto para o Bling: " + t);
ok(!/garantia/i.test(CONDICOES.join()), "nenhum valor tem a palavra garantia (o Make decide por ela)");
ok(textoCondicao([]) === "" && textoCondicao(null) === "", "sem avaliação, sem texto");

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
