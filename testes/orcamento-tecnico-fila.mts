// Orçamento técnico de ponta a ponta no servidor, com o Supabase local e o Bling SIMULADO: concluir, fila, quedas,
// divergência, dois ao mesmo tempo, Bling fora do ar, pendências, conciliação, liberação e proteção do envio.
// node --env-file=.env.local --import ./testes/servidor-no-node.mjs testes/orcamento-tecnico-fila.mts
import { spawn } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!url.startsWith("http://127.0.0.1")) throw new Error("Só no banco local.");
const sim = spawn(process.execPath, ["testes/bling-simulado.mjs"], { stdio: "ignore" });
process.on("exit", () => sim.kill());
await new Promise((r) => setTimeout(r, 600));
const S = "http://127.0.0.1:3999";
const posta = (c: string, b: unknown) => fetch(S + c, { method: "POST", body: JSON.stringify(b) }).then((r) => r.json());
const noBling = (id: number) => fetch(`${S}/__teste/os/${id}`).then((r) => r.json());
const escritas = async () => ((await (await fetch(`${S}/__escritas`)).json()).escritas as { metodo: string; caminho: string }[]);

let n = 0, ruins = 0;
const ok = (nome: string, c: unknown, ver?: unknown) => { n++; if (!c) { ruins++; console.error(`✗ ${nome}`, ver ?? ""); } else console.log(`✓ ${nome}`); };
const erroDe = async (f: () => Promise<unknown>) => { try { await f(); return ""; } catch (e) { return (e as Error).message; } };

const sb = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const falha = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
const sufixo = Date.now().toString(36);
const pessoa = async (nome: string, perfil: string) => {
  const email = `${nome.toLowerCase()}-${sufixo}@teste.invalid`, u = await sb.auth.admin.createUser({ email, password: `T-${sufixo}-x9`, email_confirm: true });
  falha(u as never); falha(await sb.from("usuarios").upsert({ id: u.data.user!.id, nome, email, perfil, ativo: true }));
  return { id: u.data.user!.id, nome, perfil, gestor: perfil === "gestor" };
};
const gestor = await pessoa("Gestor", "gestor"), tec = await pessoa("Tecnico", "pcp"), outro = await pessoa("Outro", "pcp"), vend = await pessoa("Vendedor", "vendedor"), cons = await pessoa("Consultor", "vendedor");

const { conectarComCodigo } = await import("@/lib/bling" as string);
await conectarComCodigo("codigo-ok", gestor.id);
const T = await import("@/lib/orcamento-tecnico-servidor" as string);
const A = await import("@/lib/autorizacao-orcamento" as string);
const R = await import("@/lib/revisao-ia-servidor" as string);
const { relerUmaOs } = await import("@/lib/bling-situacoes" as string);
const { canonicoDaOs } = await import("@/lib/orcamento-tecnico" as string);

const config = async (v: object) => falha(await sb.from("parametros_loja").upsert({ chave: "orcamento_tecnico", valor: { modo: "todas", so_os: [], protecao: false, consultores: [cons.id], ...v } }));
const BASE = 700000 + (Date.now() % 100000) * 10;
const SERV = [{ produto: { id: 7001, nome: "Mão de obra", codigo: "MO-FUR" }, horas: 1, precoLista: 100, valorUnitario: 100, valorTotal: 100 }];
const nova = async (i: number, x: object = {}) => {
  const id = BASE + i, dia = new Date().toISOString().slice(0, 10);
  await posta("/__teste/os", { id, numero: String(id), data: dia, dataPrevista: dia, dataConclusao: "0000-00-00", situacao: { id: 632, valor: 0, nome: "Em aberto" }, contato: { id: 9007, nome: "TESTE BSH" }, vendedor: { id: 1 }, equipamento: "FURADEIRA TESTE", descricaoProblema: "não liga", observacoesServico: "", observacoesInternas: "Taxa de orçamento R$ 70,00", desconto: { valor: 0, unidade: "REAL" }, total: 100, totalServicos: 100, totalPecas: 0, servicos: SERV, pecas: [], ...x });
  if (!(await relerUmaOs(id))) throw new Error("não leu");
  return id;
};
const LAUDO = "Induzido em curto e rolamentos gastos. Troca das peças listadas.";
const peca = (x: object = {}) => ({ uid: "p1", produtoId: 6002, codigo: "ZT-0001-1", nome: "Rotor", qtd: 2, lista: 50, ...x });
const fazer = async (id: number, pecas: object[], quem = tec, local = "B-03") => { const o = await T.abrirOrc(id, "aba", quem); return T.concluirOrc(id, "aba", o.revisao, { ...o.conteudo, pecas, laudo: LAUDO, laudoOk: true, local }, quem); };
const vencer = () => sb.from("os_fila").update({ proxima_em: new Date(Date.now() - 1000).toISOString() }).eq("estado", "pendente");
const orc = (id: number) => T.lerOrc(sb, id);

await config({ modo: "desligado" });
const a = await nova(1);
ok("desligado: não abre", /ainda não está ligado/.test(await erroDe(() => T.abrirOrc(a, "aba", tec))));
await config({});

// 1. caminho normal
const r = await fazer(a, [peca({ desc: 10 })], tec, "b-03");
ok("conclui sem depender do Bling", r.versao === 1 && r.pendencias === 0 && (await orc(a)).envio === "fila");
ok("fila envia", (await T.processarFila(a)) === 2);
let os = await noBling(a);
ok("Bling: peças, total, laudo e Orçada", os.total === 190 && os.pecas[0].valorUnitario === 45 && os.observacoesServico === LAUDO && os.situacao.id === 635, os);
ok("taxa e localização nas observações", os.observacoesInternas.includes("Taxa de orçamento R$ 70,00") && os.observacoesInternas.includes("BSHFLOW | LOCALIZAÇÃO ATUAL: B-03") && os.observacoesInternas.includes("BSHFLOW | ORÇAMENTO V1"), os.observacoesInternas);
ok("confirmado no sistema", (await orc(a)).envio === "confirmado");

// 2. quedas: antes, depois e fora do ar
for (const [i, modo] of [[2, "antes"], [3, "depois"]] as const) {
  const id = await nova(i); await fazer(id, [peca()]);
  await posta("/__teste/queda", { modo }); await T.processarFila(id);
  const meio = await orc(id); await vencer(); await T.processarFila(id); os = await noBling(id);
  const puts = (await escritas()).filter((e) => e.metodo === "PUT" && e.caminho.endsWith(`/${id}`)).length;
  ok(`queda ${modo}: fica guardado e termina sem duplicar`, meio.envio === "fila" && meio.estado === "concluido" && os.pecas.length === 1 && os.total === 200 && os.situacao.id === 635 && puts === 1 && (await orc(id)).envio === "confirmado", { meio: meio.envio, puts, os });
}
{ // queda na troca da situação
  const id = await nova(4); await fazer(id, [peca()]);
  await posta("/__teste/queda", { modo: "x", vezes: 0 });
  await sb.from("os_fila").select("id"); const p = T.processarFila(id);
  for (let k = 0; k < 200 && !(await escritas()).some((e) => e.metodo === "PUT" && e.caminho.endsWith(`/${id}`)); k++) await new Promise((q) => setTimeout(q, 20));
  await posta("/__teste/queda", { modo: "antes" }); await p; await vencer(); await T.processarFila(id); os = await noBling(id);
  ok("queda só na situação: refaz só a situação", os.situacao.id === 635 && (await escritas()).filter((e) => e.metodo === "PUT" && e.caminho.endsWith(`/${id}`)).length === 1, os.situacao);
}
{
  const id = await nova(5); const o = await T.abrirOrc(id, "aba", tec);
  await posta("/__teste/queda", { modo: "fora" });
  const c = await T.concluirOrc(id, "aba", o.revisao, { ...o.conteudo, pecas: [peca()], laudo: LAUDO, laudoOk: true, local: "B-03" }, tec);
  await T.processarFila(id); const f = (await sb.from("os_fila").select("estado, tentativas, erro").eq("bling_id", id).eq("tipo", "orcamento").single()).data!;
  ok("Bling fora do ar: técnico conclui e o envio espera", c.versao === 1 && f.estado === "pendente" && f.tentativas === 1, f);
  await posta("/__teste/queda", { modo: "" }); await vencer(); await T.processarFila();
  ok("Bling voltou: entra sozinho", (await orc(id)).envio === "confirmado");
}

// 3. mudou no Bling no meio do caminho
{
  const id = await nova(6); const o = await T.abrirOrc(id, "aba", tec);
  await posta("/__teste/os-campos", { id, servicos: [{ ...SERV[0], valorUnitario: 150 }], total: 150 });
  await T.concluirOrc(id, "aba", o.revisao, { ...o.conteudo, pecas: [peca()], laudo: LAUDO, laudoOk: true, local: "B-03" }, tec); await T.processarFila(id); os = await noBling(id);
  const d = await orc(id), av = (await sb.from("mensagens_chavinha").select("texto")).data;
  ok("divergência: não grava por cima e guarda o orçamento", d.envio === "divergente" && os.pecas.length === 0 && os.total === 150 && d.conteudo.pecas.length === 1, { e: d.envio, os });
  const re = await T.reabrirOrc(id, "aba", tec); const q = await T.concluirOrc(id, "aba", re.revisao, re.conteudo, tec); await T.processarFila(id); os = await noBling(id);
  ok("reabrir traz a mão de obra nova e grava", q.versao === 2 && os.total === 250 && os.situacao.id === 635, os);
  void av;
}

// 4. duas pessoas e duas abas
{
  const id = await nova(7); const o1 = await T.abrirOrc(id, "aba1", tec), o2 = await T.abrirOrc(id, "aba2", outro);
  ok("segunda pessoa vê quem está editando", o2.editor === "aba1" && o2.editor_nome === "Tecnico");
  ok("segunda pessoa não salva", /Outra pessoa/.test(await erroDe(() => T.salvarOrc(id, "aba2", o2.revisao, o2.conteudo))));
  const o3 = await T.abrirOrc(id, "aba3", tec), barrada = await erroDe(() => T.salvarOrc(id, "aba1", o1.revisao, o1.conteudo)); await T.abrirOrc(id, "aba1", tec);
  ok("a mesma pessoa em outra aba continua direto, e a aba antiga não grava por cima", o3.editor === "aba3" && /Outra pessoa/.test(barrada));
  const rev = await T.salvarOrc(id, "aba1", o1.revisao, { ...o1.conteudo, laudo: LAUDO });
  ok("cópia velha não salva", /mudou em outra tela/.test(await erroDe(() => T.salvarOrc(id, "aba1", o1.revisao, { ...o1.conteudo, laudo: "x" }))) && rev === 1);
  ok("resposta perdida: a mesma tela continua de onde parou", (await T.salvarOrc(id, "aba1", o1.revisao, { ...o1.conteudo, laudo: "y" }, true)) === o1.revisao + 2);
  await T.concluirOrc(id, "aba1", rev + 1, { ...o1.conteudo, pecas: [peca()], laudo: LAUDO, laudoOk: true, local: "B-03" }, tec);
  // A fila e uma linha da Revisão IA ao mesmo tempo: as duas ficam.
  const [, obs] = await Promise.all([T.processarFila(id), R.gravarObs(id, (t: string) => `${t}\nREVISÃO IA teste`, "REVISÃO IA teste")]);
  await vencer(); await T.processarFila(id); os = await noBling(id);
  ok("fila e Revisão IA juntas: nada se perde", obs === null && os.pecas.length === 1 && os.situacao.id === 635 && os.observacoesInternas.includes("REVISÃO IA teste") && os.observacoesInternas.includes("ORÇAMENTO V1"), { obs, os });
}

// 5. pendência, liberação e proteção
await config({ protecao: true });
const rever = async (id: number) => { await relerUmaOs(id); falha(await sb.from("revisoes_ia").insert({ bling_id: id, versao: 1 + ((await sb.from("revisoes_ia").select("id").eq("bling_id", id)).data?.length ?? 0), origem: "manual", situacao: "ok", cor: "verde", impressao: T.impressao(canonicoDaOs(await noBling(id))) })); };
{
  const id = await nova(8);
  await fazer(id, [peca(), { uid: "p2", produtoId: null, codigo: "XX-9", nome: "Escova de outra marca", qtd: 1, lista: null }]); await T.processarFila(id); os = await noBling(id);
  ok("peça sem cadastro: Orçada, parcial, sem valor fictício", os.situacao.id === 635 && os.pecas.length === 1 && os.total === 200 && /PARCIAL, 1 pend/.test(os.observacoesInternas) && /PENDENTE:.*XX-9/.test(os.observacoesInternas), os.observacoesInternas);
  await posta("/__teste/os-situacao", { id, situacao: { id: 968721, nome: "Aguardando consultor" } }); await rever(id);
  const l1 = await R.liberarOs(id, cons);
  ok("pendência trava a liberação", !l1.ok && /pendente/.test(l1.erro), l1);
  // O consultor põe a peça no Bling com preço.
  const p2 = { produto: { id: 0 }, codigo: "XX-9", nome: "Escova de outra marca", descricao: "Escova de outra marca", quantidade: 1, valorUnitario: 30, precoLista: 30 };
  await posta("/__teste/os-campos", { id, pecas: [...os.pecas, p2], total: 230, totalPecas: 130 });
  const l2 = await R.liberarOs(id, cons), o = await orc(id);
  ok("mudou no Bling: versão comercial, pendência resolvida e revisão pedida", !l2.ok && /mudou depois da Revisão IA/.test(l2.erro) && o.pendencias === 0 && o.versao === 2, { l2, v: o.versao, p: o.pendentes });
  await T.processarFila(id); os = await noBling(id);
  ok("marca de pendência some das observações", !/PENDENTE|PARCIAL/.test(os.observacoesInternas) && os.observacoesInternas.includes("Taxa de orçamento R$ 70,00"), os.observacoesInternas);
  const tecnica = (await sb.from("orcamento_versoes").select("tipo, total").eq("bling_id", id).order("versao")).data!;
  ok("versão técnica preservada", tecnica[0].tipo === "tecnica" && Number(tecnica[0].total) === 200 && tecnica[1].tipo === "comercial" && Number(tecnica[1].total) === 230, tecnica);
  await rever(id);
  const lv = await R.liberarOs(id, vend); ok("vendedor não libera", !lv.ok && /Só o gestor e o consultor/.test(lv.erro), lv);
  ok("sem liberação não sai PDF", Boolean(await A.travaDoEnvio(id)));
  await posta("/__teste/os-situacao", { id, situacao: { id: 449531, nome: "Liberado p/ Negociação" } });
  const robo = await A.verificarAutorizacao(id, true); ok("liberada direto no Bling: robô bloqueado", !robo.autorizado && /não foi liberada/.test(robo.motivo), robo);
  await posta("/__teste/os-situacao", { id, situacao: { id: 968721, nome: "Aguardando consultor" } });
  const l3 = await R.liberarOs(id, cons); ok("consultor libera", l3.ok && (await noBling(id)).situacao.id === 449531, l3);
  const v = await A.verificarAutorizacao(id, true); ok("robô autorizado com o total certo", v.autorizado && v.total === 230 && v.responsavel === "Consultor", v);
  ok("PDF liberado para reenvio", (await A.travaDoEnvio(id)) === null);
  await posta("/__teste/os-campos", { id, pecas: [{ ...p2, valorUnitario: 10 }], total: 110 });
  const v2 = await A.verificarAutorizacao(id, true); ok("mudou depois: autorização cai", !v2.autorizado && /mudou depois da liberação/.test(v2.motivo), v2);
  ok("e continua caída mesmo se voltar", !(await A.verificarAutorizacao(id, true)).autorizado);
}
{
  const id = await nova(9, { situacao: { id: 968721, nome: "Aguardando consultor" } });
  const l = await R.liberarOs(id, gestor); ok("OS feita no Bling, sem revisão: gestor também espera a revisão", !l.ok && /Falta a Revisão IA/.test(l.erro), l);
  await rever(id); const l2 = await R.liberarOs(id, gestor); ok("OS feita no Bling, revisada: libera", l2.ok && (await A.verificarAutorizacao(id, true)).autorizado, l2);
}
await config({});
ok("proteção desligada: PDF como hoje", (await A.travaDoEnvio(BASE + 3)) === null);
{ // cópia das peças: aviso velho não vence o novo, e a busca usa a cópia
  const P = await import("@/lib/pecas-base" as string), pid = BASE + 500, cod = `ZT-${pid}`, os = { id: a, n: String(a) };
  const t0 = Date.now() - 60_000, em = (s: number) => new Date(t0 + s * 1000).toISOString(), ver = async () => (await sb.from("pecas_base").select("*").eq("produto_id", pid).single()).data!;
  await P.avisoDoBling({ event: "product.created", date: em(10), data: { id: pid, codigo: cod, nome: `Bucha teste ${pid}`, preco: 30, situacao: "A" } });
  await P.avisoDoBling({ event: "stock.updated", date: em(20), data: { produto: { id: pid }, saldoFisicoTotal: 7, saldoVirtualTotal: 6 } });
  await P.avisoDoBling({ event: "stock.updated", date: em(5), data: { produto: { id: pid }, saldoFisicoTotal: 1, saldoVirtualTotal: 1 } });
  await P.avisoDoBling({ event: "product.updated", date: em(1), data: { id: pid, codigo: cod, nome: "Nome velho", preco: 1, situacao: "A" } });
  let b = await ver(); ok("aviso atrasado não vence o novo", b.nome.startsWith("Bucha") && Number(b.preco) === 30 && Number(b.fisico) === 7, b);
  await P.avisoDoBling({ event: "product.updated", date: em(30), data: { id: pid, nome: 5 } }); await P.avisoDoBling({ event: "order.created", data: {} }); await P.avisoDoBling({});
  b = await ver(); ok("aviso estranho não estraga a cópia", Number(b.preco) === 30);
  const achou = await P.buscarPecas(`bucha ${pid}`, os); ok("busca por nome, com preço e saldo, sem serviço", !achou.some((x: { nome: string }) => /mão de obra/i.test(x.nome)) && achou[0].preco === 30 && achou[0].disp, achou);
  ok("busca por código", (await P.buscarPecas(cod.toLowerCase(), os))[0]?.produtoId === pid);
  const pc = await P.pecasPorCodigo(["ZT-0001-1", "NAO-EXISTE-9"], os); ok("código fora da cópia vem do Bling; sem cadastro não vem", pc.get("ZT-0001-1")?.produtoId === 6002 && !pc.has("NAO-EXISTE-9"), [...pc]);
  await P.avisoDoBling({ event: "product.deleted", date: em(40), data: { id: pid } }); ok("produto apagado some da busca", !(await P.buscarPecas(cod, os)).some((x: { produtoId: number }) => x.produtoId === pid));
}
for (const [i, sit] of [[21, 635], [22, 968721]] as const) { // tela antiga salva no Bling apaga o orçamento (OS 95149)
  const id = await nova(i); await fazer(id, [peca()]); await T.processarFila(id);
  await T.conciliarOs(sb, await orc(id), { ...(await noBling(id)), pecas: [], observacoesServico: "", total: 100, totalPecas: 0 }); // cópia atrasada, o Bling está certo
  const falso = (await orc(id)).envio;
  await posta("/__teste/os-campos", { id, pecas: [], observacoesServico: "", total: 100, totalPecas: 0 }); await posta("/__teste/os-situacao", { id, situacao: { id: sit, nome: "x" } });
  await T.conciliarOs(sb, await orc(id), await noBling(id)); const d = await orc(id);
  const vs = (await sb.from("orcamento_versoes").select("tipo").eq("bling_id", id)).data!;
  await T.gravarDeNovo(id, cons); await T.processarFila(id); os = await noBling(id);
  ok(`tela antiga apagou (situação ${sit}): percebe, avisa e grava de novo`, falso === "confirmado" && d.envio === "divergente" && vs.length === 1 && os.total === 200 && os.pecas.length === 1 && os.observacoesServico === LAUDO && os.situacao.id === sit && (await orc(id)).envio === "confirmado", { falso, d: d.envio, vs, os });
}
{ // divergência resolvida pelo consultor: vale o Bling, e o do técnico fica guardado
  const id = await nova(20); await fazer(id, [peca()]);
  await posta("/__teste/os-campos", { id, pecas: [{ produto: { id: 6003, nome: "Escova", codigo: "ZT00022" }, quantidade: 1, precoLista: 10, valorUnitario: 10 }], total: 110, totalPecas: 10 });
  await T.processarFila(id); const d = (await orc(id)).envio; await T.ficarComOBling(id, cons);
  const v = (await sb.from("orcamento_versoes").select("tipo, total").eq("bling_id", id).order("versao")).data!;
  ok("ficar com o Bling", d === "divergente" && (await orc(id)).envio === "confirmado" && v[0].tipo === "tecnica" && Number(v[0].total) === 200 && Number(v.at(-1)!.total) === 110 && (await noBling(id)).total === 110, { d, v });
}
{ // consultor tira peça do técnico: proposta travada até confirmar com ele; se ela volta, destrava sozinha
  const id = await nova(23); await fazer(id, [peca()]); await T.processarFila(id);
  await posta("/__teste/os-campos", { id, pecas: [{ produto: { id: 6003, nome: "Escova", codigo: "ZT00022" }, quantidade: 1, precoLista: 10, valorUnitario: 10 }], total: 110, totalPecas: 10 });
  await T.conciliarOs(sb, await orc(id), await noBling(id)); const d = await orc(id);
  await T.resolverPendencia(id, d.pendentes.at(-1).uid, "Janderson confirmou a troca", cons); await T.conciliarOs(sb, await orc(id), await noBling(id)); const e = await orc(id);
  ok("peça do técnico retirada pede a confirmação dele, uma vez só", d.pendencias === 1 && d.pendentes.at(-1).tipo === "retirada" && e.pendencias === 0 && e.pendentes.length === d.pendentes.length, { d: d.pendentes, e: e.pendentes });
}
ok("nenhuma escrita em estoque, pedido ou conta", (await escritas()).every((e) => /^\/ordens\/servico\/\d+(\/situacoes\/\d+)?$/.test(e.caminho)));
await config({ modo: "desligado", consultores: [] });
console.log(`\n${n - ruins} de ${n}`); sim.kill(); process.exit(ruins ? 1 : 0);
