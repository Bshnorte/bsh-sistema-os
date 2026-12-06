// Teste automático de segurança e regras do pedaço 2 (clientes e máquinas).
// Confere pela chave PÚBLICA (como o navegador) que o banco protege os
// dados e aplica REC-09, REC-10 e REC-16 (CA-02, CA-03, CA-06, CA-07).
// Cria contas e dados fictícios. Só roda no banco local.
// Antes de rodar: testes/limpar-clientes-local.sh (base de clientes vazia).
//
// Uso: node --env-file=.env.local testes/seguranca-clientes.mjs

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
  const email = `${perfil}.${sufixo}.${contas.length}@exemplo.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Teste-12345", email_confirm: true, app_metadata: { perfil }, user_metadata: { nome: `Teste ${perfil}` },
  });
  if (error) throw error;
  contas.push(data.user.id);
  const c = novo();
  await c.auth.signInWithPassword({ email, password: "Teste-12345" });
  return { id: data.user.id, c };
}

const cel = `9299${String(sufixo).slice(-7)}`; // 11 dígitos fictícios
try {
  const anonimo = novo();
  const vend = await conta("vendedor");
  const outro = await conta("vendedor");

  // Sem login
  const a1 = await anonimo.from("clientes").select("id");
  conferir((a1.data ?? []).length === 0, "sem login não lê clientes");
  const a2 = await anonimo.rpc("buscar_clientes", { p_termo: "teste" });
  conferir(Boolean(a2.error), "sem login não usa a busca");
  const a3 = await anonimo.from("clientes").insert({ nome: "Intruso", celular: "92999999999" });
  conferir(Boolean(a3.error), "sem login não cadastra cliente");

  // Cliente mínimo: só nome e celular (CA-05 parte base nova)
  const r1 = await vend.c.rpc("criar_cliente", { p: { nome: "João Teste da Silva", celular: cel }, p_motivo_outro_cliente: null });
  conferir(!r1.error && r1.data?.codigo?.startsWith("CLI-"), "vendedor cadastra cliente só com nome e celular");
  const joao = r1.data;

  // CA-02: busca pelo celular acha
  const b = await vend.c.rpc("buscar_clientes", { p_termo: cel.slice(-8) });
  conferir((b.data ?? []).some((x) => x.id === joao.id), "busca pelo celular mostra o cliente (CA-02)");

  // CA-03: semelhante pede escolha; com motivo, cadastra e grava evento
  const r2 = await vend.c.rpc("criar_cliente", { p: { nome: "Joao Teste Silva", celular: cel }, p_motivo_outro_cliente: null });
  conferir(r2.error?.message?.includes("SEMELHANTES"), "mesmo celular pede escolha antes de salvar (CA-03)");
  const r3 = await vend.c.rpc("criar_cliente", { p: { nome: "Joao Teste Silva", celular: cel }, p_motivo_outro_cliente: "é o filho" });
  conferir(!r3.error, "com motivo, cadastra como outro cliente");
  const ev3 = await vend.c.from("eventos").select("dados").eq("cliente_id", r3.data?.id).eq("tipo", "cliente_cadastrado").single();
  conferir(ev3.data?.dados?.motivo_outro_cliente === "é o filho", "motivo de 'outro cliente' fica gravado no evento");

  // CPF: válido, inválido e repetido (CA-02)
  const cpf = "52998224725";
  const r4 = await vend.c.rpc("criar_cliente", { p: { nome: "Maria Cpf Teste", celular: "9230000" + String(sufixo).slice(-4), documento: cpf } });
  conferir(!r4.error, "cliente com CPF válido é aceito");
  const r5 = await vend.c.rpc("criar_cliente", { p: { nome: "Outra Pessoa Qualquer", celular: "9231000" + String(sufixo).slice(-4), documento: cpf }, p_motivo_outro_cliente: "x" });
  conferir(r5.error?.message?.includes("DOCUMENTO_REPETIDO"), "CPF repetido bloqueia cadastro novo (CA-02)");
  const r6 = await vend.c.rpc("criar_cliente", { p: { nome: "Cpf Errado Teste", celular: "9232000" + String(sufixo).slice(-4), documento: "12345678901" } });
  conferir(Boolean(r6.error), "CPF com dígito errado é recusado");

  // Ninguém apaga cliente
  const d1 = await vend.c.from("clientes").delete().eq("id", joao.id).select();
  conferir(Boolean(d1.error) || (d1.data ?? []).length === 0, "vendedor não apaga cliente");
  const u1 = await vend.c.from("clientes").update({ codigo: "CLI-999999" }).eq("id", joao.id).select();
  conferir(Boolean(u1.error), "código BSH do cliente não pode ser alterado");

  // Máquina com série (REC-10, CA-06)
  const serie = `TESTE-${sufixo}`;
  const m1 = await vend.c.from("maquinas").insert({ cliente_id: joao.id, marca: "Bosch", modelo: "GSB 13 RE", tipo: "Furadeira", numero_serie: serie, tensao: "127V" }).select().single();
  conferir(!m1.error && m1.data?.codigo?.startsWith("MAQ-"), "vendedor cadastra máquina com série");
  const m2 = await vend.c.from("maquinas").insert({ cliente_id: r3.data.id, marca: "bosch", modelo: "Outro", tipo: "Furadeira", numero_serie: serie.toLowerCase().replace("-", " "), tensao: "220V" });
  conferir(m2.error?.code === "23505", "mesma marca + série não cria segunda máquina (REC-10)");
  const m3 = await vend.c.from("maquinas").insert({ cliente_id: joao.id, marca: "Makita", modelo: "X", tipo: "Serra", sem_serie: false, numero_serie: null, tensao: "220V" });
  conferir(Boolean(m3.error), "máquina sem série precisa marcar 'sem série'");

  // Troca de dono (CA-07)
  const t1 = await vend.c.from("maquinas").update({ cliente_id: r3.data.id }).eq("id", m1.data.id).select();
  conferir(Boolean(t1.error) || (t1.data ?? []).length === 0, "dono não muda por alteração direta");
  const t2 = await vend.c.rpc("trocar_dono_maquina", { p_maquina: m1.data.id, p_novo_cliente: r3.data.id, p_motivo: "" });
  conferir(t2.error?.message?.includes("MOTIVO_OBRIGATORIO"), "troca de dono sem motivo é recusada");
  const t3 = await vend.c.rpc("trocar_dono_maquina", { p_maquina: m1.data.id, p_novo_cliente: r3.data.id, p_motivo: "comprou do pai" });
  conferir(!t3.error, "troca de dono com motivo é aceita");
  const ev = await vend.c.from("eventos").select("tipo, usuario_id, dados").eq("maquina_id", m1.data.id).eq("tipo", "troca_de_dono").single();
  conferir(ev.data?.dados?.motivo === "comprou do pai" && ev.data?.usuario_id === vend.id, "evento 'troca de dono' com motivo e autor (CA-07)");

  // Eventos imutáveis (REC-16)
  const e1 = await vend.c.from("eventos").insert({ tipo: "falso", cliente_id: joao.id });
  conferir(Boolean(e1.error), "ninguém grava evento direto");
  const e2 = await vend.c.from("eventos").delete().eq("cliente_id", joao.id).select();
  conferir(Boolean(e2.error) || (e2.data ?? []).length === 0, "ninguém apaga evento");
  const e3 = await admin.from("eventos").update({ tipo: "mudado" }).eq("cliente_id", joao.id);
  conferir(Boolean(e3.error), "nem a chave secreta altera evento");

  // Nota do cliente
  const n1 = await vend.c.rpc("adicionar_nota_cliente", { p_cliente: joao.id, p_categoria: "preferencia", p_texto: "Prefere contato à tarde" });
  conferir(!n1.error, "nota do cliente registrada");

  // Outro vendedor vê os mesmos clientes (base comum)
  const o1 = await outro.c.from("clientes").select("id").eq("id", joao.id);
  conferir((o1.data ?? []).length === 1, "outro vendedor ativo vê o cliente");

  // Usuário desativado perde acesso
  await admin.from("usuarios").update({ ativo: false }).eq("id", outro.id);
  const o2 = await outro.c.from("clientes").select("id");
  conferir((o2.data ?? []).length === 0, "usuário desativado não lê clientes");
  const o3 = await outro.c.rpc("criar_cliente", { p: { nome: "Desativado Teste", celular: "92911112222" } });
  conferir(Boolean(o3.error), "usuário desativado não cadastra");

} catch (e) {
  console.error("Erro inesperado:", e?.message ?? e);
  falhas++;
} finally {
  // Usuários com eventos não podem ser apagados (a linha do tempo é
  // permanente): ficam desativados e bloqueados.
  for (const id of contas) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      await admin.from("usuarios").update({ ativo: false }).eq("id", id);
      await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });
    }
  }
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
