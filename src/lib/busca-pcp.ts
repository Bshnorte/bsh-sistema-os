// Busca e perguntas da Programação (gestor, 26/12/2026). Tudo sai dos registros e da conta da programação: a pergunta só
// escolhe a consulta, sem IA e sem custo. "E se" é simulação e não muda nada. Valores nunca aparecem no PCP.
// Teste: npm run teste:programacao
import {
  cadeados, chaveTrab, clienteVem, completa, dataVelha, diaDe, diaDoIso, duracao, encaixa, faltam, FOLGA_MIN, hora, minutoManaus, naSacola, NOME_TIPO, porSaida, prontaParaOficina, quando, semVer, tempoDe, tipoNaJanela, atrasoDias,
  type Os, type Quadro,
} from "./oficina.ts";
import { textoAte } from "./congelamento.ts";
import { aplicar, carga, dependePeca, efeito, ficaLivre, ficaPronta, maiuscula, NOME_SINAL, plural, segura, semAcento, sinal, situacaoCurta, slotDe, slotsDe, textoPronta, textoSlot, vemTx, type LinhaOs } from "./programacao.ts";

export type ItemResposta = { id: number | null; n: string; titulo: string; texto: string; /** Pergunta pronta deste item. */ pergunta?: string; mandar?: boolean };
export type Resposta = { titulo: string; itens: ItemResposta[]; nota: string; simulacao: boolean; /** Mostra a ficha desta OS embaixo da frase. */ ficha: number | null; liberar: number | null; /** Escrita pela IA a partir dos registros. */ ia?: boolean; texto?: string };
/** Pronta e testada, esperando o cliente retirar. */
export type Pronta = { id: number; n: string; maq: string; cli: string; local: string; dias: number | null };
export const SUGESTOES = ["O que posso mandar para a oficina?", "Quais prazos estão em risco?", "Quais OS têm impedimento?", "Quem fica sem serviço primeiro?", "Qual peça segura mais consertos?", "Se a peça chegar hoje às 15h, dá tempo?"];

/** Busca comum, na tela: número, cliente, máquina, local, sacola ou peça. */
export function achar<T extends Pick<LinhaOs, "busca" | "sacola" | "ordem" | "n">>(linhas: T[], texto: string): T[] {
  const f = semAcento(texto), sc = f.match(/^(?:sacola )?s ?-?0*(\d{1,3})$/) ?? f.match(/^sacola 0*(\d{1,3})$/), partes = f.split(/\s+/).filter(Boolean);
  if (!f) return [];
  return linhas.filter((l) => (sc ? l.sacola === Number(sc[1]) : partes.every((p) => l.busca.includes(p)))).sort((a, b) => a.ordem - b.ordem);
}
/** Busca dentro de "A separar": só dígitos é número de OS, e não código de peça; o resto é a busca comum. Mantém a ordem da lista. */
export function acharOs<T extends Pick<LinhaOs, "busca" | "sacola" | "ordem" | "n">>(linhas: T[], texto: string): T[] {
  const f = texto.trim();
  if (!f) return linhas;
  if (/^\d+$/.test(f)) return linhas.filter((l) => l.n.includes(f));
  const s = new Set(achar(linhas, f));
  return linhas.filter((l) => s.has(l));
}
/** Frase com jeito de pergunta: não adianta procurar como nome. */
export const ehPergunta = (texto: string): boolean => { const f = semAcento(texto); return f.includes("?") || (/^(o que|quais|qual|quem|quando|quanto|quantas|onde|por que|porque|como|se |posso|da para|tem |existe|depois|mostre|mostra|liste)\b/.test(f) && f.includes(" ")); };

const r = (titulo: string, itens: ItemResposta[] = [], vazio = "", nota = ""): Resposta => ({ titulo: itens.length || !vazio ? titulo : vazio, itens, nota, simulacao: false, ficha: null, liberar: null });
const it = (o: Os, texto: string, m: Partial<ItemResposta> = {}): ItemResposta => ({ id: o.id, n: o.n, titulo: `${o.maq}, ${o.cli}`, texto, ...m });
const solto = (titulo: string, texto = ""): ItemResposta => ({ id: null, n: "", titulo, texto });

/** "Se a peça chegar hoje às 15h": a montagem no primeiro horário depois da chegada, e o efeito nas outras. */
export function sePeca(q: Quadro, o: Os, t: number): Resposta | null {
  const { x } = q, ini = t + (o.limpa ? 0 : tempoDe("l", o, x.regras)), k = chaveTrab("m", o.id);
  const op = x.equipe.filter((p) => p.papel === "tecnico").flatMap((p) => {
    const e = encaixa(p, ini, tempoDe("m", o, x.regras), x.cal, tipoNaJanela(p, "m"));
    const novo = aplicar({ ...x, os: x.os.map((y) => (y.id === o.id ? { ...y, semPecaOk: true, limpa: true, st: "oficina" as const } : y)) }, { travas: { [k]: { q: p.id, s: e.s, ate: null } } }), ef = efeito(q, novo), s = slotsDe(ef.q2).find((y) => y.k === k);
    return s ? [{ p, ef, s }] : [];
  }).sort((a, b) => a.ef.espera.length - b.ef.espera.length || a.s.e - b.s.e || a.ef.folga.length - b.ef.folga.length)[0];
  if (!op) return null;
  const v = dataVelha(o, x.agora) ? null : clienteVem(o, diaDe(x.agora)), da = v == null || op.s.e <= v - FOLGA_MIN, outros = op.ef.espera.filter((y) => y.o.id !== o.id);
  return { ...r(`${v == null ? "" : da ? "Sim. " : "Não. "}Chegando ${quando(t, x.agora)}, a OS ${o.n} fica pronta ${quando(op.s.e, x.agora)}, com ${op.p.nome}.`, [it(o, v == null ? "sem data combinada" : `cliente vem ${vemTx(o, x.agora)}`), ...outros.map((y) => it(y.o, "este cliente passaria a esperar"))], "", `${outros.length ? "Para isso, outro cliente espera." : "Nenhum outro cliente espera."}${o.limpa ? "" : " Conta com a lavagem assim que a peça chegar."}`), simulacao: true };
}
/** "Se eu liberar agora": o que melhora e o que piora. */
export function seLiberar(q: Quadro, o: Os): Resposta {
  const { x } = q, ef = efeito(q, { ...x, os: x.os.map((y) => (y.id === o.id ? { ...y, semPecaOk: true, st: y.limpa ? "oficina" as const : y.st } : y)) }), f = ficaPronta(ef.q2.x.os.find((y) => y.id === o.id)!, ef.q2);
  const cx = (d: number, um: string, varios: string) => (d < 0 ? `menos ${plural(-d, um, varios)}` : d > 0 ? `mais ${plural(d, um, varios)}` : "");
  const muda = [cx(ef.esp[1] - ef.esp[0], "cliente esperando", "clientes esperando"), cx(ef.meta[1] - ef.meta[0], "meta das 17h perdida", "metas das 17h perdidas")].filter(Boolean).join(" e ");
  return { ...r(`Liberando a OS ${o.n} agora, ela fica pronta ${f ? quando(f.t, x.agora) : "sem previsão"}. ${muda ? `Na programação: ${muda}.` : "Atrasos e metas não mudam."}`, ef.espera.map((y) => it(y.o, "este cliente passaria a esperar")), "", `Falta ${faltam(o).map((p) => p.nome.toLowerCase()).join(" e ")}. O técnico começa sem a peça e pode ter de parar.`), simulacao: true, liberar: o.id };
}
const chegada = (f: string, agora: number, padrao: number) => {
  const s = f.match(/\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?/), hoje = diaDe(agora);
  return (/amanha/.test(f.split("consigo")[0].split("entreg")[0]) ? hoje + 1 : hoje) * 1440 + (s && Number(s[1]) < 24 ? Number(s[1]) * 60 + Number(s[2] ?? 0) : padrao);
};

/** Lê a frase e escolhe a consulta. null = não é uma pergunta conhecida. */
export function responder(texto: string, q: Quadro, ex: { prontas: Pronta[]; locais: ReadonlyMap<number, string>; ordem: string[] }): Resposta | null {
  const { x } = q, { agora } = x, hoje = diaDe(agora), f = semAcento(texto).slice(0, 300), viva = x.os.filter((o) => o.st !== "pronta" && o.st !== "impedida" && o.st !== "congelada");
  const num = f.match(/\b\d{4,6}\b/)?.[0], o = num ? x.os.find((y) => y.n === num) : undefined, pr = num ? ex.prontas.find((y) => y.n === num) : undefined;
  const p = x.equipe.find((y) => new RegExp(`\\b${semAcento(y.nome)}\\b`).test(f)), g = (y: Os) => segura(y, q), prev = (y: Os) => textoPronta(y, q) || "sem previsão";
  const espPeca = (y: Os) => ["Fornecedor", "Compra", "Marcus"].includes(g(y)?.quem ?? "") && dependePeca(y);
  if (/\b(valor|valores|preco|custa|custo|margem|lucro|faturamento)\b|r\$/.test(f)) return r("Valores não aparecem na tela do PCP. Pergunte ao consultor.");
  if (pr && !o) return r(`A OS ${pr.n} está pronta${pr.dias == null ? "" : ` há ${plural(pr.dias, "dia", "dias")}`}${pr.local ? `, no local ${pr.local}` : ""}. Falta o cliente retirar.`, [solto(`${pr.maq}, ${pr.cli}`)]);
  if (num && !o) return null;
  if (/\bse\b.*(peca|componente|induzido|rotor|chegar)/.test(f) && /cheg/.test(f)) {
    const t = Math.max(agora, chegada(f, agora, 900)), l = viva.filter(espPeca).sort(porSaida);
    if (o) return dependePeca(o) ? sePeca(q, o, t) : r(`A OS ${o.n} não está esperando peça.`);
    return r("De qual OS é a peça?", l.map((y) => it(y, g(y)!.que, { pergunta: `Se a peça da ${y.n} chegar ${diaDe(t) > hoje ? "amanhã" : "hoje"} às ${hora(t)}, dá tempo?` })), "Nenhuma OS está esperando peça.");
  }
  if (/\b(se|posso)\b.*liber|liberar.*(melhor|adiant|incomplet)/.test(f) && !/quais/.test(f)) {
    if (o) return dependePeca(o) ? seLiberar(q, o) : r(`A OS ${o.n} não depende de peça.`);
    return r("Qual sacola incompleta?", viva.filter((y) => dependePeca(y) && !semVer(y)).sort(porSaida).map((y) => it(y, `${naSacola(y)} de ${y.pecas.length} na sacola`, { pergunta: `Se eu liberar a ${y.n} agora, melhora?` })), "Nenhuma sacola incompleta.");
  }
  if (o) {
    const s = g(o), sl = slotDe(q, o.id), sn = sinal(o, q), lo = ex.locais.get(o.id);
    const frase = /onde|local|sacola/.test(f) ? `Local: ${lo || "não informado"}${o.sacola ? `, sacola S${o.sacola}` : ""}.` : /falta|impede|imped|trava|segura|avanc|entrar/.test(f) ? (s ? `${s.que}. Quem resolve: ${s.quem}.` : "Nada falta. Ela já está na fila.")
      : /previs|pronta|quando|prazo|risco|atras/.test(f) ? `Previsão: ${prev(o)}.${sn ? ` ${NOME_SINAL[sn]}.` : ""}` : /quem/.test(f) ? (x.emCurso.some((c) => c.id === o.id) ? `${situacaoCurta(o, q)}.` : sl ? `Ninguém ainda. ${maiuscula(textoSlot(q, sl))}.` : "Ninguém ainda.") : "";
    return { ...r(frase), ficha: o.id };
  }
  if (/\b(compra|peca)\b.*(maior|mais|trava|impede|impedindo|segura)/.test(f)) {
    const m = new Map<string, Os[]>();
    for (const y of viva.filter(dependePeca)) for (const z of faltam(y).filter((w) => w.sit !== "")) m.set(z.nome, [...(m.get(z.nome) ?? []), y]);
    const l = [...m].sort((a, b) => b[1].length - a[1].length);
    return r(l[0] ? `${maiuscula(l[0][0].toLowerCase())}: segura ${plural(l[0][1].length, "conserto", "consertos")}` : "", l.map(([n, v]) => solto(n, `${v.map((y) => y.n).join(", ")}, ${v.every((y) => faltam(y).find((z) => z.nome === n)!.sit === "comprada") ? "já comprada" : "falta comprar"}`)), "Nenhuma peça segura conserto agora.");
  }
  if (/(sem trabalho|sem servico|ocios|parad[oa] primeiro|capacidade|disponivel|\blivre)/.test(f)) {
    let d = hoje + 1;
    while (!x.equipe.some((y) => carga(q, y, d).cap) && d < hoje + 10) d++;
    const l = x.equipe.flatMap((y) => { const t = ficaLivre(q, y); return t == null ? [] : [{ y, t }]; }).sort((a, b) => a.t - b.t);
    return r(l[0] ? `${l[0].y.nome} é quem fica sem serviço primeiro: ${quando(l[0].t, agora)}` : "", l.map(({ y, t }) => { const c = carga(q, y, d); return solto(y.nome, `livre ${quando(t, agora)}${c.cap ? `. ${d === hoje + 1 ? "Amanhã" : "No próximo dia"}: ${duracao(Math.max(0, c.cap - c.usado))} livres de ${duracao(c.cap)}` : ""}`); }), "Ninguém fica sem serviço nos próximos dias.", "Conta só o que já está pronto para fazer.");
  }
  if (/congelad|descongel/.test(f)) { const l = x.os.filter((y) => y.st === "congelada").sort((a, b) => (a.gelo!.ate ?? "9").localeCompare(b.gelo!.ate ?? "9")); return r(`${plural(l.length, "OS congelada", "OS congeladas")}, a que volta primeiro na frente`, l.map((y) => it(y, `${textoAte(y.gelo!.ate, agora)}. ${y.gelo!.motivo}. ${y.gelo!.por}, ${quando(minutoManaus(y.gelo!.em), agora)}`)), "Nenhuma OS congelada."); }
  if (/separ(ar|o|a)\b/.test(f) && !/por ?que/.test(f)) {
    const peso = (y: Os) => (dataVelha(y, agora) ? 3 : { espera: 0, folga: 1 }[sinal(y, q) as string] ?? 2), l = viva.filter((y) => y.st === "separar" && !y.semPecaOk && semVer(y) > 0).sort((a, b) => peso(a) - peso(b) || porSaida(a, b));
    return r(`${l.length} para separar, a mais urgente primeiro`, l.map((y) => it(y, [dataVelha(y, agora) ? "data vencida, espera nova data" : y.saida ? `cliente vem ${vemTx(y, agora)}` : "sem data combinada", `${semVer(y) === 1 ? "falta" : "faltam"} ${plural(semVer(y), "peça", "peças")}`].join(", "))), "Nenhuma OS para separar.");
  }
  // Só "o que o fulano faz hoje ou amanhã". Outro dia, encaixe, troca ou motivo é com a IA.
  if (p && !/depend|encaix|cabe|mais uma?\b|por ?que|troca|passa|melhor|segunda|terca|quarta|quinta|sexta|sabado|semana/.test(f)) {
    const d = /amanha/.test(f) ? hoje + 1 : hoje, l = (q.pl.por[p.id] ?? []).filter((s) => diaDe(Math.max(s.s, s.fazendo ? agora : 0)) === d).sort((a, b) => a.s - b.s), nome = d === hoje ? "hoje" : "amanhã";
    return r(`${p.nome}, ${d === hoje ? "hoje, daqui para a frente" : nome}: ${plural(l.length, "serviço", "serviços")}`, l.map((s) => it(x.os.find((y) => y.id === s.id)!, `${NOME_TIPO[s.t]} ${s.fazendo ? `agora, até ${hora(s.e)}` : `${hora(s.s)} às ${hora(s.e)}`}`)), `${p.nome} não tem serviço programado ${nome}.`);
  }
  if (/(depend|quem.*resolv|responsav)/.test(f)) {
    const m = new Map<string, [Os, string][]>();
    for (const y of [...viva].sort(porSaida)) { const s = g(y); if (s) m.set(s.quem, [...(m.get(s.quem) ?? []), [y, s.que]]); }
    const alvo = [...m.keys()].filter((k) => f.includes(semAcento(k)) || (k === "Consultor" && /vendedor|comercial/.test(f)) || (k === "PCP" && /henrique/.test(f)) || (k === "Compra" && /compra/.test(f))), ks = alvo.length === 1 ? alvo : [...m.keys()];
    return r(ks.length === 1 ? `Depende de ${ks[0]}: ${m.get(ks[0])!.length} OS` : "Quem precisa resolver o quê", ks.flatMap((k) => m.get(k)!.map(([y, t]) => it(y, ks.length > 1 ? `${k}: ${t.toLowerCase()}` : t))), "Nada parado esperando alguém.");
  }
  if (/(resolver primeiro|fazer primeiro|prioridade|por onde comec)/.test(f)) return r("Resolva nesta ordem", ex.ordem.slice(0, 8).map((t) => solto(t)), "Nada pendente.");
  if (/(mais atrasad|atrasadas?|vencid)/.test(f)) { const l = viva.filter((y) => y.saida && atrasoDias(y, agora) > 0).sort(porSaida); return r(l[0] ? `A mais atrasada é a ${l[0].n}: venceu há ${plural(atrasoDias(l[0], agora), "dia", "dias")}` : "", l.map((y) => it(y, `venceu há ${plural(atrasoDias(y, agora), "dia", "dias")}. ${g(y)?.que ?? "Na fila"}`)), "Nenhuma OS com data vencida."); }
  if (/(risco|ameacad|nao fic\w+ pront|vai esperar|vao esperar|comprometid)/.test(f)) {
    const am = /amanha/.test(f), l = viva.filter((y) => ["espera", "folga"].includes(sinal(y, q)) && (!am || diaDoIso(y.saida!) === hoje + 1)).sort((a, b) => Number(sinal(a, q) === "folga") - Number(sinal(b, q) === "folga") || porSaida(a, b));
    return r(`${l.length} OS com prazo em risco${am ? " para amanhã" : ""}`, l.map((y) => it(y, `${NOME_SINAL[sinal(y, q) as "folga"]}. Cliente vem ${vemTx(y, agora)}, ${prev(y)}`)), `Nenhum prazo em risco${am ? " para amanhã" : ""}.`);
  }
  if (/(cadead|travad|fixad)/.test(f)) { const at = cadeados(x).ativos, l = Object.keys(at); return r(`${plural(l.length, "OS fixada", "OS fixadas")} à mão`, l.map((k) => it(x.os.find((y) => y.id === Number(k.slice(1)))!, textoSlot(q, at[k]))), "Nenhuma OS fixada à mão."); }
  if (/lavad.*(aguard|esper|falt|sem).*pec/.test(f)) { const l = viva.filter((y) => y.st === "separar" && y.limpa && dependePeca(y)).sort(porSaida); return r(`${l.length} ${l.length === 1 ? "lavada" : "lavadas"} esperando peça`, l.map((y) => it(y, g(y)!.que)), "Nenhuma lavada esperando peça."); }
  if (/sacolas?.*(complet)|complet.*sacola/.test(f)) { const l = viva.filter((y) => y.st === "separar" && y.sacola != null && completa(y)).sort(porSaida); return r(`${plural(l.length, "sacola completa", "sacolas completas")} fora da oficina`, l.map((y) => it(y, `S${y.sacola}. ${g(y)?.que ?? situacaoCurta(y, q)}`)), "Nenhuma sacola completa parada."); }
  if (/\b(posso|da para|pronta?s? para) (mandar|liberar|montar|a oficina|oficina)|mandar para a oficina|quais.*liberar/.test(f)) {
    const l = viva.filter(prontaParaOficina).sort(porSaida), dep = viva.filter((y) => y.st === "separar" && completa(y) && !y.limpa);
    return r(`${l.length} OS ${l.length === 1 ? "pode" : "podem"} ir para a oficina agora`, l.map((y) => it(y, "lavada e com todas as peças", { mandar: true })), "Nenhuma OS pronta para mandar agora.", dep.length ? `Depois da lavagem: ${dep.map((y) => y.n).join(", ")}.` : "");
  }
  if (/retirad|retirar|prontas?.*(cliente|buscar|entreg)/.test(f)) return r(`${plural(ex.prontas.length, "pronta", "prontas")} que o cliente não retirou`, ex.prontas.map((y) => ({ id: null, n: y.n, titulo: `${y.maq}, ${y.cli}`, texto: [y.dias == null ? "" : `pronta há ${plural(y.dias, "dia", "dias")}`, y.local].filter(Boolean).join(", ") })), "Nenhuma pronta esperando o cliente.");
  if (/(sem|nenhuma).*(atividade|programa)|nao.*(programad|atividade)/.test(f)) { const l = viva.filter((y) => !slotDe(q, y.id)).sort(porSaida); return r(`${l.length} sem nada programado`, l.map((y) => it(y, g(y)?.que ?? "")), "Todas têm algo programado."); }
  if (/orcar|orcamento|orcad/.test(f)) { const l = viva.filter((y) => y.st === "orcar").sort((a, b) => (ficaPronta(a, q)?.t ?? 9e15) - (ficaPronta(b, q)?.t ?? 9e15)); return r(`${l.length} a orçar`, l.map((y) => it(y, x.emCurso.some((c) => c.id === y.id) ? situacaoCurta(y, q) : prev(y))), "Nenhuma a orçar."); }
  if (/parad.*dias|ha mais de/.test(f)) {
    const palavra = { um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5 }[f.match(/\b(um|dois|tres|quatro|cinco)\b/)?.[1] ?? ""], n = palavra ?? Number(f.match(/(\d+) ?dias/)?.[1] ?? 3), na = (y: Os) => (y.entrada ? hoje - diaDoIso(y.entrada) : 0);
    const l = viva.filter((y) => na(y) > n && g(y)).sort((a, b) => na(b) - na(a));
    return r(`${plural(l.length, "OS parada", "OS paradas")}, na loja há mais de ${plural(n, "dia", "dias")}`, l.map((y) => it(y, `${na(y)} dias na loja. ${g(y)!.que}`)), `Nenhuma parada há mais de ${plural(n, "dia", "dias")}.`);
  }
  if (/(imped|falt\w+ peca|esperando peca|aguardando peca|\btrava)/.test(f)) { const l = viva.filter((y) => (/peca/.test(f) ? espPeca(y) : g(y))).sort(porSaida); return r(`${l.length} OS com impedimento`, l.map((y) => it(y, `${g(y)!.que}. Quem resolve: ${g(y)!.quem}`)), "Nenhuma OS com impedimento."); }
  return null;
}
