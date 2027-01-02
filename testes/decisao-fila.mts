// Serviço aprovado e não aprovado de ponta a ponta no servidor, com o Supabase local e o Bling SIMULADO: registro,
// fila, valor fechado, quedas, divergência, duas pessoas ao mesmo tempo, desfazer e recusa. Nada de estoque.
// node --env-file=.env.local --import ./testes/servidor-no-node.mjs testes/decisao-fila.mts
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
const escritas = async (id: number, m: string) => ((await (await fetch(`${S}/__escritas`)).json()).escritas as { metodo: string; caminho: string }[]).filter((e) => e.metodo === m && e.caminho.includes(`/${id}`)).length;
let n = 0, ruins = 0;
const ok = (nome: string, c: unknown, ver?: unknown) => { n++; if (!c) { ruins++; console.error(`✗ ${nome}`, ver ?? ""); } else console.log(`✓ ${nome}`); };

const sb = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const falha = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
const sufixo = Date.now().toString(36);
const pessoa = async (nome: string, perfil: string) => {
  const email = `${nome.toLowerCase()}-${sufixo}@teste.invalid`, u = await sb.auth.admin.createUser({ email, password: `T-${sufixo}-x9`, email_confirm: true });
  if (u.error) throw u.error;
  falha(await sb.from("usuarios").upsert({ id: u.data.user!.id, nome, email, perfil, ativo: true })); return { id: u.data.user!.id, nome, perfil };
};
const gestor = await pessoa("Gestor", "gestor"), vend = await pessoa("Vendedora", "vendedor"), pcp = await pessoa("Separador", "pcp");
const { conectarComCodigo } = await import("@/lib/bling" as string); await conectarComCodigo("codigo-ok", gestor.id);
const D = await import("@/lib/decisao-servidor" as string), { processarFila } = await import("@/lib/orcamento-tecnico-servidor" as string);
const { relerUmaOs } = await import("@/lib/bling-situacoes" as string), { diasSugeridos } = await import("@/lib/painel-contatos" as string), { hojeManaus } = await import("@/lib/atendimento" as string);
const feriados = new Set(((await sb.from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle()).data?.valor as string[] | undefined) ?? []), dia = diasSugeridos("aceitou", hojeManaus(), feriados)[1];
const antesCfg = (await sb.from("parametros_loja").select("valor").eq("chave", "aprovacao_comercial").maybeSingle()).data?.valor;
const config = async (v: object) => falha(await sb.from("parametros_loja").upsert({ chave: "aprovacao_comercial", valor: { modo: "todas", so_os: [], ...v } }));
const BASE = 800000 + (Date.now() % 100000) * 10;
const nova = async (i: number, x: object = {}) => {
  const id = BASE + i, hoje = new Date().toISOString().slice(0, 10);
  await posta("/__teste/os", { id, numero: String(id), data: hoje, dataPrevista: "0000-00-00", dataConclusao: "0000-00-00", situacao: { id: 42609, valor: 0, nome: "Aguardando aprovação" }, contato: { id: 9007, nome: "TESTE BSH" }, vendedor: { id: 1 }, equipamento: "FURADEIRA TESTE", descricaoProblema: "não liga", observacoesServico: "Induzido gasto", observacoesInternas: "Taxa de orçamento R$ 70,00", desconto: { valor: 0, unidade: "REAL" }, total: 200, totalServicos: 100, totalPecas: 100, servicos: [{ produto: { id: 7001, nome: "Mão de obra", codigo: "MO-FUR" }, horas: 1, precoLista: 100, valorUnitario: 100, valorTotal: 100 }], pecas: [{ produto: { id: 6003, codigo: "ZT00022", nome: "Escova teste" }, quantidade: 2, valorUnitario: 50, precoLista: 50 }], ...x });
  if (!(await relerUmaOs(id))) throw new Error("não leu");
  return id;
};
const vencer = () => sb.from("os_fila").update({ proxima_em: new Date(Date.now() - 1000).toISOString() }).eq("estado", "pendente");
const apr = async (id: number) => falha(await sb.from("fechamento_aprovacoes").select("*").eq("bling_id", id).order("id", { ascending: false }).limit(1).maybeSingle());
const pedir = async (id: number, x: object = {}) => { const j = await D.abrirAprovacao(id); return j.ok ? D.aprovar(id, { impressao: j.impressao, opcao: "bling", condicao: "Na retirada", recebido: 0, dia, ...x }, vend, feriados) : j; };
const avisos = async (id: number) => falha(await sb.from("chavinha_mensagens").select("texto, para_id:para_usuario_id").ilike("texto", `%${id}%`)) ?? [];

await config({ modo: "escolhidas" });
const a = await nova(1);
ok("fora da lista: não aprova", /ainda não está ligada/.test((await pedir(a)).erro));
await config({ modo: "escolhidas", so_os: [String(a)] });
const j = await D.abrirAprovacao(a);
ok("janela: valores, dias e sugestão do PCP", j.ok && j.opcoes.map((o: { id: string; valor: number }) => `${o.id}${o.valor}`).join() === "bling200,pix190" && j.data.entrega?.dias.length >= 8 && Array.isArray(j.data.faltam), j);
// Duas pessoas ao mesmo tempo
const [r1, r2] = await Promise.all([pedir(a, { opcao: "pix", condicao: "Pix", recebido: 190, obs: "Ligou às 10h" }), pedir(a, { opcao: "pix", condicao: "Pix", recebido: 190 })]);
ok("duas ao mesmo tempo: uma só", [r1, r2].filter((r) => r.ok).length === 1 && /já aprovou|já foi aprovada|acabou de aprovar/.test((r1.ok ? r2 : r1).erro), [r1, r2]);
ok("registrada não é gravada", (await apr(a)).envio === "fila" && (await noBling(a)).situacao.id === 42609);
await processarFila(a); let os = await noBling(a), x = await apr(a);
ok("Bling: Aprovada, valor fechado e data", os.situacao.id === 9002 && os.total === 190 && os.desconto.valor === 10 && os.dataPrevista === dia, os);
ok("peças, serviço e laudo intactos", os.pecas.length === 1 && os.pecas[0].valorUnitario === 50 && os.pecas[0].quantidade === 2 && os.servicos[0].valorUnitario === 100 && os.observacoesServico === "Induzido gasto", os);
ok("observações: o que era dela fica, e as linhas entram", os.observacoesInternas.startsWith("Taxa de orçamento R$ 70,00\nBSHFLOW | APROVADO em") && /PG R\$ 190,00/.test(os.observacoesInternas), os.observacoesInternas);
ok("confirmada, com a versão e os valores guardados", x.envio === "feito" && x.gravado_em && Number(x.recebido) === 190 && Number(x.a_receber) === 0 && Number(x.cheio) === 200 && x.canonico.total === "190.00" && x.base.total === "200.00", x);
const copia = falha(await sb.from("os_bling").select("situacao_nome, data_prevista").eq("bling_id", a).single());
ok("aparece para o PCP como Aprovada, com a data", copia?.situacao_nome === "Aprovada" && copia?.data_prevista === dia, copia);
let av = await avisos(a);
ok("PCP avisado, sem valores", av.some((m) => m.para_id === pcp.id && /aprovou/.test(m.texto)) && !av.some((m) => /R\$/.test(m.texto)), av);
ok("nenhum lançamento de estoque", !(await (await fetch(`${S}/__escritas`)).json()).escritas.some((e: { caminho: string }) => e.caminho.includes("estoque")));
ok("já Aprovada: não abre de novo", /Só se aprova/.test((await pedir(a)).erro));
ok("gravada: desfazer só depois de voltar no Bling", /Volte a OS/.test((await D.impedeDesfazer(a, "feito")) ?? ""));
await config({});
// Voltou para a negociação no Bling: pode aprovar outra vez, e a antiga fica no histórico
await posta("/__teste/os-situacao", { id: a, situacao: { id: 42609, nome: "Aguardando aprovação" } });
ok("voltou no Bling: aprova de novo", (await pedir(a)).ok && falha(await sb.from("fechamento_aprovacoes").select("id").eq("bling_id", a))?.length === 2);
await processarFila(a); os = await noBling(a);
ok("linha APROVADO trocada, sem repetir; recebido continua", (os.observacoesInternas.match(/APROVADO em/g) ?? []).length === 1 && (os.observacoesInternas.match(/PG R\$/g) ?? []).length === 1 && os.situacao.id === 9002, os.observacoesInternas);

// Quedas
for (const [i, modo] of [[2, "antes"], [3, "depois"]] as const) {
  const id = await nova(i); await pedir(id); await posta("/__teste/queda", { modo }); await processarFila(id);
  const meio = (await apr(id)).envio; await vencer(); await processarFila(id); os = await noBling(id);
  ok(`queda ${modo}: fica na fila e termina sem repetir`, meio === "fila" && os.situacao.id === 9002 && (await escritas(id, "PUT")) === 1 && (await escritas(id, "PATCH")) === 1 && (await apr(id)).envio === "feito", { meio, os });
}
// Mudou no Bling depois da decisão
{
  const id = await nova(4); await pedir(id); await posta("/__teste/os-campos", { id, total: 300, servicos: [{ produto: { id: 7001 }, horas: 1, valorUnitario: 200, valorTotal: 200 }] });
  await processarFila(id); os = await noBling(id); x = await apr(id); av = await avisos(id);
  ok("orçamento mudou: não grava por cima, e diz", x.envio === "divergente" && /mudou no Bling/.test(x.erro) && os.total === 300 && os.situacao.id === 42609, x);
  ok("gestor avisado da divergência", av.some((m) => m.para_id === gestor.id && /não foi confirmada/.test(m.texto)), av);
  ok("aprovação parada trava outra", /já foi aprovada/.test((await pedir(id)).erro));
  await sb.rpc("fechamento_desfazer_aprovacao", { p_id: x.id, p_usuario: vend.id, p_motivo: "teste" });
  ok("desfeita: aprova com o orçamento novo", (await pedir(id)).ok); await processarFila(id); ok("e grava", (await apr(id)).envio === "feito" && (await noBling(id)).total === 300);
}
{ // Tela velha, pendência e situação
  const id = await nova(5), v = await D.abrirAprovacao(id); await posta("/__teste/os-campos", { id, pecas: [{ produto: { id: 6003, nome: "Escova teste" }, quantidade: 1, valorUnitario: 50 }], total: 150, totalPecas: 50 });
  const r = await D.aprovar(id, { impressao: v.impressao, opcao: "bling", condicao: "Na retirada", recebido: 0, dia }, vend, feriados);
  ok("orçamento mudou com a janela aberta: não aprova", !r.ok && /mudou no Bling desde/.test(r.erro), r);
  const s = await nova(6, { pecas: [{ produto: { id: 0, nome: "Escova de outra marca" }, quantidade: 1, valorUnitario: 0 }], total: 100, totalPecas: 0 }), q = await D.abrirAprovacao(s);
  ok("peça sem preço trava, com o nome", q.ok && /sem preço: Escova de outra marca/.test(q.pendencias.join()) && /Não dá para aprovar/.test((await pedir(s)).erro), q);
  const w = await nova(7, { situacao: { id: 968721, nome: "Aguardando consultor" } }); ok("com o consultor: não abre", /Só se aprova/.test((await pedir(w)).erro));
}
// Recusa pela fila
const recusar = (id: number, x: object = {}) => sb.rpc("fechamento_recusar", { p_usuario: vend.id, p: { bling_id: id, numero: String(id), motivo: "Preço", destino: "busca", dia, taxa: 70, motoboy: 0, isenta: false, pagamento: "depois", fila: "ap", resultado: "nao_vai", motivo_contato: "Preço", fila_bling: true, ...x } });
{
  const id = await nova(8); ok("recusa registrada", !(await recusar(id)).error); ok("com recusa não aprova", /recusa registrada/.test((await pedir(id)).erro));
  await processarFila(id); os = await noBling(id); const r = falha(await sb.from("fechamento_recusas").select("envio").eq("bling_id", id).single());
  ok("recusa: Montar equipamento, data e taxa", os.situacao.id === 41403 && os.dataPrevista === dia && /RECUSA DEFINITIVA/.test(os.observacoesInternas) && os.total === 200 && r?.envio === "feito", os);
  ok("PCP avisado para remontar", (await avisos(id)).some((m) => m.para_id === pcp.id && /Remontar sem conserto/.test(m.texto)));
  const s = await nova(9); await recusar(s, { taxa: 0, pagamento: null }); await processarFila(s); ok("sem taxa: fica escrito, para a remontagem entrar", /TAXA DISPENSADA/.test((await noBling(s)).observacoesInternas), (await noBling(s)).observacoesInternas);
  const f = await nova(10); await recusar(f, { destino: "fica", dia: null }); await processarFila(f); ok("fica com a BSH: Não aprovada", (await noBling(f)).situacao.id === 9013);
  const g = await nova(11); await pedir(g); ok("com aprovação não recusa", /DECISAO_APROVADA/.test((await recusar(g)).error?.message ?? ""));
  const d = await nova(12); await recusar(d); const rid = falha(await sb.from("fechamento_recusas").select("id").eq("bling_id", d).single())!.id; await sb.rpc("fechamento_desfazer_recusa", { p_id: rid, p_usuario: vend.id }); await vencer(); await processarFila(d);
  ok("desfeita antes de ir: nada no Bling", (await noBling(d)).situacao.id === 42609 && (await escritas(d, "PUT")) === 0);
}
await sb.from("parametros_loja").upsert({ chave: "aprovacao_comercial", valor: antesCfg ?? { modo: "desligado", so_os: [] } });
for (const t of ["os_fila", "fechamento_aprovacoes", "fechamento_recusas", "painel_contatos", "os_bling"]) await sb.from(t).delete().gte("bling_id", BASE).lt("bling_id", BASE + 100);
console.log(ruins ? `\n${ruins} de ${n} com falha` : `\n${n} testes certos.`);
process.exit(ruins ? 1 : 0);
