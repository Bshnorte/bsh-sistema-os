"use server";

import { usuarioAtual } from "@/lib/usuario";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { doCliente, type OsDoCliente } from "@/lib/chavinha";
import { entenderGelo, maisDias, type CartaoGelo } from "@/lib/chavinha-gelo";
import { MAX_DIAS_GELO, MOTIVOS_GELO, podeCongelar, textoAte } from "@/lib/congelamento";
import { diaDe, diaIso, type Os } from "@/lib/oficina";

// Congelar pela conversa (gestor, 01/01/2027, item 11). Aqui só se lê e se monta o cartão para a pessoa conferir. Quem
// congela, prorroga e descongela são as MESMAS ações da tela do PCP (pcp/acoes.ts), chamadas pelo botão do cartão.

export type RespostaGelo = { texto: string; gelo?: CartaoGelo[]; lista?: OsDoCliente[]; opcoes?: { texto: string }[] };
const MAX_OPCOES = 6;

/** osDaTela: a OS aberta, para "congele esta". */
export async function pedirGelo(texto: string, osDaTela: string | null): Promise<RespostaGelo> {
  const eu = await usuarioAtual(), { of } = await quadroDaOficina(), { agora } = of.entrada, frase = String(texto).slice(0, 1000), p = entenderGelo(frase, agora);
  if (of.semSql || of.erro) return { texto: "Não consegui ler a oficina agora. Tente de novo." };
  if (of.semGelo) return { texto: "Falta rodar o SQL do congelamento no Supabase." };
  if (!p) return { texto: "Diga o número da OS e até quando. Exemplo: congele a OS 95001 até sexta." };
  const todas = of.entrada.os, congeladas = todas.filter((o) => o.gelo), volta = (o: Os) => textoAte(o.gelo!.ate, agora);
  const linha = (o: Os): OsDoCliente => ({ numero: o.n, blingId: o.id, maquina: o.maq, cliente: o.cli, situacao: o.gelo ? volta(o) : o.bling, tempo: "", falta: o.gelo ? o.gelo.motivo : null });
  const naoAchei = (l: string[]) => (l.length ? `Não achei a OS ${l.join(", ")} na oficina. Confira o número e a situação no Bling.` : "");
  const pedidas = p.numeros.map((n) => todas.find((o) => o.n === n)).filter((o): o is Os => Boolean(o)), faltam = p.numeros.filter((n) => !todas.some((o) => o.n === n));

  if (p.acao === "congeladas" || p.acao === "liberacoes") {
    if (p.numeros.length) return {
      texto: [...pedidas.map((o) => (o.gelo ? `A OS ${o.n} está congelada, ${volta(o)}. Motivo: ${o.gelo.motivo}.` : `A OS ${o.n} não está congelada.`)), naoAchei(faltam)].filter(Boolean).join(" "),
      lista: pedidas.length ? pedidas.map(linha) : undefined,
    };
    const comDia = congeladas.filter((o) => o.gelo!.ate).sort((a, b) => a.gelo!.ate!.localeCompare(b.gelo!.ate!)), semDia = congeladas.length - comDia.length;
    if (!congeladas.length) return { texto: "Nenhuma OS congelada agora." };
    const manual = semDia ? `${semDia === 1 ? "1 OS só volta" : `${semDia} OS só voltam`} quando alguém descongelar.` : "";
    if (p.acao === "liberacoes") return { texto: [comDia.length ? "Próximas a voltar para a programação, pela data:" : "Nenhuma congelada tem dia para voltar.", manual].filter(Boolean).join(" "), lista: comDia.map(linha) };
    return { texto: congeladas.length === 1 ? "1 OS congelada:" : `${congeladas.length} OS congeladas:`, lista: [...comDia, ...congeladas.filter((o) => !o.gelo!.ate)].map(linha) };
  }

  if (eu.perfil !== "gestor" && eu.perfil !== "pcp") return { texto: "Congelar e descongelar é com o PCP ou o gestor. Escreva para um deles por aqui, com o número da OS e o motivo." };
  const verbo = { congelar: "congelar", prorrogar: "prorrogar", descongelar: "descongelar" }[p.acao];
  let alvos = pedidas;
  if (!p.numeros.length) {
    const entre = p.acao === "congelar" ? todas.filter((o) => podeCongelar(o.st)) : congeladas;
    const achadas = p.nome ? doCliente(p.nome, entre.map((o) => ({ cliente: o.cli, o }))).map((x) => x.o) : todas.filter((o) => o.n === osDaTela);
    if (!achadas.length) return { texto: p.nome ? `Não achei OS de "${p.nome}" para ${verbo}. Diga o número da OS.` : `Qual OS é para ${verbo}? Diga o número.` };
    if (achadas.length > 1) return { texto: `São ${achadas.length} OS de "${p.nome}". Qual delas é para ${verbo}?`, lista: achadas.map(linha), opcoes: achadas.slice(0, MAX_OPCOES).map((o) => ({ texto: `OS ${o.n}: ${frase}` })) };
    alvos = achadas;
  }

  const avisos = [naoAchei(faltam)], gelo: CartaoGelo[] = [];
  for (const o of alvos) {
    if (p.acao === "descongelar" ? !o.gelo : !o.gelo && !podeCongelar(o.st)) { avisos.push(p.acao === "descongelar" ? `A OS ${o.n} não está congelada.` : `A OS ${o.n} está em "${o.bling}" e não dá para congelar.`); continue; }
    if (p.acao === "prorrogar" && !o.gelo) { avisos.push(`A OS ${o.n} não está congelada. Para congelar, escreva: congele a OS ${o.n} até o dia.`); continue; }
    const ate = p.acao === "descongelar" ? undefined : p.acao === "prorrogar" && p.mais ? maisDias(o.gelo!.ate, p.mais, agora) : p.ate;
    gelo.push({
      id: o.id, n: o.n, maq: o.maq, cli: o.cli, acao: p.acao === "congelar" && o.gelo ? "prorrogar" : p.acao, hoje: o.gelo ? `${volta(o)}. ${o.gelo.motivo}` : "",
      manual: ate === null, dia: ate ?? "", motivo: (p.acao !== "descongelar" && p.motivo) || o.gelo?.motivo || "", min: diaIso(diaDe(agora) + 1), max: diaIso(diaDe(agora) + MAX_DIAS_GELO), motivos: [...MOTIVOS_GELO],
    });
  }
  return { texto: [...avisos, gelo.length && "Confira antes de eu gravar:"].filter(Boolean).join(" "), gelo: gelo.length ? gelo : undefined };
}
