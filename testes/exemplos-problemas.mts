// Exemplos de problemas: arquivo aceito, texto, para qual máquina serve. Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/exemplos-problemas.mts
import { conferirArquivo, conferirExemplo, legendaDoExemplo, semTensao, separarExemplos, serveParaMaquina } from "../src/lib/exemplos-problemas.ts";
let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

ok(conferirArquivo({ type: "video/mp4", size: 5e6 }) === null && conferirArquivo({ type: "image/jpeg", size: 1 }) === null, "aceita MP4 e JPG");
ok(/MP4/.test(conferirArquivo({ type: "video/quicktime", size: 5 })!) && /16 MB/.test(conferirArquivo({ type: "video/mp4", size: 2e7 })!) && conferirArquivo({ type: "toString", size: 5 }) !== null && conferirArquivo({ type: "image/svg+xml", size: 5 }) !== null, "recusa MOV, grande e tipos estranhos");
const c = conferirExemplo({ titulo: "  Induzido   queimado ", explicacao: "O motor gira e solta faísca.", modelos: "4100NH, 4100NH; GBH 2-24" });
ok(c.ok && c.exemplo.titulo === "Induzido queimado" && c.exemplo.modelos === "4100NH, GBH 2-24", "limpa espaços e modelo repetido");
ok(!conferirExemplo({ titulo: "", explicacao: "abc" }).ok && !conferirExemplo({ titulo: "abc", explicacao: "" }).ok && !conferirExemplo({ titulo: "abc", explicacao: "abc", modelos: "41" }).ok && !conferirExemplo(null).ok, "pede título, explicação e modelo por inteiro");
ok(serveParaMaquina({ modelos: "GBH 2-24" }, "MARTELETE GBH2-24 D 220V BOSCH") && !serveParaMaquina({ modelos: "4100NH" }, "MARTELETE GBH 2-24 D") && serveParaMaquina({ modelos: "" }, "QUALQUER"), "acha a máquina com ou sem espaço");
ok(semTensao("GBH 2-24 D 220V") === "GBH 2-24 D" && semTensao("9557 127V") === "9557" && semTensao("4100NH") === "4100NH" && semTensao(null) === "", "modelo sem a tensão");
const e = (titulo: string, modelos: string, tipo: "foto" | "video") => ({ titulo, modelos, tipo });
const s = separarExemplos([e("Geral", "", "video"), e("Foto", "4100NH", "foto"), e("Vídeo", "4100NH", "video"), e("Outra", "GWS 7", "foto")], "SERRA MARMORE 4100NH MAKITA");
ok(s.desta.map((x) => x.titulo).join() === "Vídeo,Foto,Geral" && s.outros.map((x) => x.titulo).join() === "Outra", "do modelo primeiro, vídeo na frente, o resto à parte");
ok(/de outra máquina/.test(legendaDoExemplo({ explicacao: "Queimou.", tipo: "foto" })), "legenda diz que é de outra máquina");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
