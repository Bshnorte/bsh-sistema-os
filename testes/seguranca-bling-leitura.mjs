// Teste automático do pedaço 4 (parte 2): cópias do Bling, cliente trazido
// do Bling (CA-04), serviço da tabela do Bling e retorno de 90 dias pela
// data de conclusão da OS anterior (CA-12). Só no banco local; dados
// fictícios. Rodar depois de testes/limpar-clientes-local.sh.
//
// Uso: node --env-file=.env.local testes/seguranca-bling-leitura.mjs

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publica = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const secreta = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !publica || !secreta) { console.error("Faltam variáveis do Supabase."); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url)) { console.error("Recusado: só no banco local."); process.exit(2); }

const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secreta, opcoes);
const novo = () => createClient(url, publica, opcoes);
let falhas = 0;
const conferir = (ok, texto) => { console.log(`${ok ? "OK   " : "FALHA"} ${texto}`); if (!ok) falhas++; };

const sufixo = Date.now();
const contas = [];
async function conta(perfil) {
  const email = `${perfil}.blingl.${sufixo}.${contas.length}@exemplo.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Teste-12345", email_confirm: true, app_metadata: { perfil }, user_metadata: { nome: `Teste ${perfil}` },
  });
  if (error) throw error;
  contas.push(data.user.id);
  await admin.from("usuarios").update({ perfil }).eq("id", data.user.id);
  const c = novo();
  await c.auth.signInWithPassword({ email, password: "Teste-12345" });
  return { id: data.user.id, c };
}
const diasAtras = (d) => {
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Manaus" }));
  hoje.setDate(hoje.getDate() - d);
  return hoje.toISOString().slice(0, 10);
};

const B = 880000000 + (sufixo % 1000000) * 10; // IDs fictícios do Bling
try {
  const anonimo = novo();
  const vend = await conta("vendedor");

  // Cópias do Bling (gravadas pelo servidor)
  await admin.from("servicos_bling").insert([
    { bling_id: B + 1, codigo: "MO-T1", nome: "Mão de obra teste", preco: 150, ativo: true },
    { bling_id: B + 2, codigo: "MO-T2", nome: "Serviço inativo teste", preco: 10, ativo: false },
  ]);
  await admin.from("contatos_bling").insert([
    { bling_id: B + 10, nome: "Cliente Bling Teste", tipo: "F", celular: "(92) 98888-7777" },
    { bling_id: B + 11, nome: "Sem Celular Teste", tipo: "J", telefone: "123" },
    { bling_id: B + 12, nome: "Outro Bling Teste", tipo: "F", celular: "+55 92 97777-6666" },
  ]);
  await admin.from("os_bling").insert([
    { bling_id: B + 20, numero: "T-60", contato_bling_id: B + 10, data: diasAtras(70), data_conclusao: diasAtras(60) },
    { bling_id: B + 21, numero: "T-120", contato_bling_id: B + 10, data: diasAtras(130), data_conclusao: diasAtras(120) },
    { bling_id: B + 22, numero: "T-SEM", contato_bling_id: B + 10, data: diasAtras(10) },
    { bling_id: B + 23, numero: "T-OUTRO", contato_bling_id: B + 12, data: diasAtras(10), data_conclusao: diasAtras(5) },
  ]);

  for (const [nome, c] of [["sem login", anonimo], ["vendedor", vend.c]]) {
    const w1 = await c.from("servicos_bling").insert({ bling_id: B + 99, nome: "x", preco: 1 });
    const w2 = await c.from("os_bling").update({ numero: "x" }).eq("bling_id", B + 20).select();
    const w3 = await c.from("contatos_bling").insert({ bling_id: B + 98, nome: "x" });
    conferir(Boolean(w1.error) && (Boolean(w2.error) || (w2.data ?? []).length === 0) && Boolean(w3.error), `${nome} não grava nas cópias do Bling`);
  }
  const l1 = await vend.c.from("contatos_bling").select("*");
  conferir(Boolean(l1.error) || (l1.data ?? []).length === 0, "ninguém lê a cópia de contatos do Bling direto");
  const l2 = await vend.c.from("servicos_bling").select("*").eq("bling_id", B + 1);
  const l3 = await anonimo.from("servicos_bling").select("*");
  conferir((l2.data ?? []).length === 1 && (l3.data ?? []).length === 0, "usuário ativo lê os serviços; sem login não");

  // CA-04: trazer do Bling
  const i1 = await vend.c.rpc("importar_cliente_bling", { p_bling_id: B + 10 });
  conferir(!i1.error && i1.data?.bling_contato_id == B + 10 && i1.data?.celular === "92988887777", "cliente só do Bling vem com o mesmo ID do Bling (CA-04)");
  const i2 = await vend.c.rpc("importar_cliente_bling", { p_bling_id: B + 10 });
  conferir(i2.data?.id === i1.data?.id, "trazer de novo não duplica");
  const i3 = await vend.c.rpc("importar_cliente_bling", { p_bling_id: B + 11 });
  conferir(i3.error?.message?.includes("SEM_CELULAR"), "contato sem celular válido não vem (cadastrar aqui)");
  const i4 = await vend.c.rpc("importar_cliente_bling", { p_bling_id: B + 555 });
  conferir(i4.error?.message?.includes("CONTATO_NAO_LIDO"), "só traz contato que o servidor leu do Bling");
  const i5 = await anonimo.rpc("importar_cliente_bling", { p_bling_id: B + 12 });
  conferir(Boolean(i5.error), "sem login não traz cliente");
  const ev = await vend.c.from("eventos").select("tipo").eq("cliente_id", i1.data.id);
  conferir((ev.data ?? []).some((e) => e.tipo === "cliente_trazido_do_bling"), "fica o evento \"trazido do Bling\"");
  const cli = i1.data;

  // Ligar cliente que já existe
  const local = (await vend.c.rpc("criar_cliente", { p: { nome: "Local Para Ligar", celular: `9297${String(sufixo).slice(-7)}` } })).data;
  const g1 = await vend.c.rpc("ligar_cliente_bling", { p_cliente: local.id, p_bling_id: B + 10 });
  conferir(g1.error?.message?.includes("CONTATO_JA_LIGADO"), "contato do Bling não se liga a dois clientes");
  const g2 = await vend.c.rpc("ligar_cliente_bling", { p_cliente: local.id, p_bling_id: B + 12 });
  const g3 = (await vend.c.from("clientes").select("bling_contato_id").eq("id", local.id).single()).data;
  conferir(!g2.error && g3.bling_contato_id == B + 12, "cliente que já existe se liga ao contato do Bling");
  const g4 = await vend.c.from("clientes").update({ bling_contato_id: B + 10 }).eq("id", local.id).select();
  conferir(Boolean(g4.error), "ninguém muda o ID do Bling à mão");

  // Serviço da tabela do Bling
  const maq = (await vend.c.from("maquinas").insert({
    cliente_id: cli.id, marca: "Bosch", modelo: "GSB 13 RE", tipo: "Furadeira", numero_serie: `BL-${sufixo}`, tensao: "127V",
  }).select("id").single()).data;
  const os = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  const s1 = (await vend.c.from("ordens_servico").update({ servico_bling_id: B + 1, valor_servico: 1, servico_descricao: "x" })
    .eq("id", os).select("valor_servico, servico_descricao, taxa_analise").single()).data;
  conferir(Number(s1.valor_servico) === 150 && s1.servico_descricao === "Mão de obra teste" && Number(s1.taxa_analise) === 105,
    "serviço do Bling: valor e descrição vêm do Bling (o atendente não muda); taxa 70% = R$ 105");
  const s2 = await vend.c.from("ordens_servico").update({ servico_bling_id: B + 999 }).eq("id", os).select();
  conferir(Boolean(s2.error), "serviço que não está na tabela é recusado");

  // CA-12: retorno pela data de conclusão
  const d1 = await vend.c.from("ordens_servico").update({ os_anterior_bling_id: B + 20 }).eq("id", os).select();
  conferir(Boolean(d1.error), "ninguém liga a OS anterior à mão (só pela função)");
  const v0 = await vend.c.rpc("vincular_os_anterior", { p_ordem: os, p_os_bling: B + 23 });
  conferir(v0.error?.message?.includes("OS_DE_OUTRO_CLIENTE"), "não liga OS do Bling de outro cliente");
  await vend.c.rpc("vincular_os_anterior", { p_ordem: os, p_os_bling: B + 20 });
  await vend.c.from("ordens_servico").update({ mau_uso: false, retorno_dentro_prazo: false }).eq("id", os);
  const r1 = (await vend.c.from("ordens_servico").select("*").eq("id", os).single()).data;
  conferir(r1.tipo_atendimento === "retorno" && r1.os_anterior_numero === "T-60" && r1.retorno_dentro_prazo === true &&
    r1.retorno_prazo_fonte === "bling_conclusao" && Number(r1.taxa_analise) === 105,
    "retorno 60 dias após a conclusão: no prazo mesmo se o atendente marcar \"fora\" (CA-12); taxa informada (garantia em análise, 21/12)");
  await vend.c.from("ordens_servico").update({ mau_uso: true }).eq("id", os);
  const r2 = (await vend.c.from("ordens_servico").select("taxa_analise").eq("id", os).single()).data;
  conferir(Number(r2.taxa_analise) === 105, "retorno no prazo com mau uso: taxa normal (CA-12)");
  await vend.c.rpc("vincular_os_anterior", { p_ordem: os, p_os_bling: B + 21 });
  await vend.c.from("ordens_servico").update({ mau_uso: false }).eq("id", os);
  const r3 = (await vend.c.from("ordens_servico").select("retorno_dentro_prazo, taxa_analise, os_anterior_numero").eq("id", os).single()).data;
  conferir(r3.retorno_dentro_prazo === false && Number(r3.taxa_analise) === 105 && r3.os_anterior_numero === "T-120",
    "retorno 120 dias após a conclusão: taxa normal (CA-12)");
  await vend.c.rpc("vincular_os_anterior", { p_ordem: os, p_os_bling: B + 22 });
  await vend.c.from("ordens_servico").update({ retorno_dentro_prazo: true }).eq("id", os);
  const r4 = (await vend.c.from("ordens_servico").select("retorno_dentro_prazo, retorno_prazo_fonte, taxa_analise").eq("id", os).single()).data;
  conferir(r4.retorno_dentro_prazo === true && r4.retorno_prazo_fonte === "atendente" && Number(r4.taxa_analise) === 105,
    "OS do Bling sem data de conclusão: o atendente decide");
  await vend.c.rpc("desvincular_os_anterior", { p_ordem: os });
  const r5 = (await vend.c.from("ordens_servico").select("os_anterior_bling_id, os_anterior_numero").eq("id", os).single()).data;
  conferir(r5.os_anterior_bling_id === null && r5.os_anterior_numero === null, "\"não é esta OS\" desfaz a ligação");
  await vend.c.rpc("vincular_os_anterior", { p_ordem: os, p_os_bling: B + 20 });
  await vend.c.from("ordens_servico").update({ tipo_atendimento: "normal" }).eq("id", os);
  const r6 = (await vend.c.from("ordens_servico").select("os_anterior_bling_id, taxa_analise").eq("id", os).single()).data;
  conferir(r6.os_anterior_bling_id === null && Number(r6.taxa_analise) === 105, "mudar para atendimento normal tira a OS anterior");
  const evOs = await vend.c.from("eventos").select("tipo").eq("ordem_id", os).eq("tipo", "atendimento_alterado");
  conferir((evOs.data ?? []).length >= 5, "cada mudança fica na linha do tempo da OS");
} finally {
  await admin.from("os_bling").delete().gte("bling_id", B).lt("bling_id", B + 1000);
  for (const id of contas) await admin.auth.admin.deleteUser(id).catch(() => {});
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
