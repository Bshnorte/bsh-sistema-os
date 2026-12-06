// Teste automático de segurança do pedaço 1 (CA-01).
// Confere no banco, pela chave PÚBLICA, que:
//   1. sem login nada é lido;
//   2. cadastro aberto não existe;
//   3. vendedor vê só o próprio cadastro e não altera nada;
//   4. gestor vê todos, mas também não altera pela chave pública;
//   5. a primeira conta vira gestor e as seguintes, vendedor.
//
// Cria contas temporárias com a chave secreta e apaga no fim.
// Por segurança, só roda no banco local (supabase start), a não ser
// que PERMITIR_TESTE_REMOTO=1 seja definido de propósito.
//
// Uso: node --env-file=.env.local testes/seguranca.mjs

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publica = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const secreta = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !publica || !secreta) {
  console.error("Faltam variáveis do Supabase (.env.local).");
  process.exit(2);
}
const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url);
if (!local && process.env.PERMITIR_TESTE_REMOTO !== "1") {
  console.error("Recusado: o teste cria e apaga contas. Só roda no banco local.");
  process.exit(2);
}

const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secreta, opcoes);
const novo = () => createClient(url, publica, opcoes);

let falhas = 0;
const conferir = (ok, texto) => {
  console.log(`${ok ? "OK   " : "FALHA"} ${texto}`);
  if (!ok) falhas++;
};

const sufixo = Date.now();
const contas = [];
async function criarConta(email, perfil, marcarPerfil = true) {
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Teste-12345", email_confirm: true,
    user_metadata: { nome: `Teste ${perfil}` },
    app_metadata: marcarPerfil ? { perfil } : {},
  });
  if (error) throw error;
  contas.push(data.user.id);
  // O serviço de login grava app_metadata DEPOIS de criar a conta, então
  // o gatilho do banco ainda não enxerga o perfil. Por isso a tela de
  // Usuários confirma o perfil logo em seguida; o teste faz o mesmo.
  if (marcarPerfil) {
    const { error: e2 } = await admin.from("usuarios").update({ perfil }).eq("id", data.user.id);
    if (e2) throw e2;
  }
  return data.user.id;
}
async function entrar(email) {
  const c = novo();
  const { error } = await c.auth.signInWithPassword({ email, password: "Teste-12345" });
  if (error) throw error;
  return c;
}

try {
  // 1. Sem login
  const anonimo = novo();
  const sem = await anonimo.from("usuarios").select("*");
  conferir((sem.data ?? []).length === 0, "sem login, a tabela usuarios não devolve nenhuma linha");

  // 2. Cadastro aberto
  const cadastro = await anonimo.auth.signUp({ email: `intruso.${sufixo}@exemplo.com`, password: "Teste-12345" });
  conferir(Boolean(cadastro.error), "cadastro aberto (signup) é recusado");
  if (cadastro.data?.user?.id) contas.push(cadastro.data.user.id);

  // 5. Primeira conta vira gestor (só vale se a base estava vazia)
  const { count: antes } = await admin.from("usuarios").select("id", { count: "exact", head: true });
  const emailGestor = `gestor.${sufixo}@exemplo.com`;
  const emailVendedor = `vendedor.${sufixo}@exemplo.com`;
  const emailOutro = `outro.${sufixo}@exemplo.com`;
  // Base vazia: a primeira conta vira gestor mesmo sem marcação.
  const idGestor = await criarConta(emailGestor, "gestor", antes !== 0);
  const idVendedor = await criarConta(emailVendedor, "vendedor");
  await criarConta(emailOutro, "vendedor");
  const { data: perfis } = await admin.from("usuarios").select("id, perfil").in("id", contas);
  const perfilDe = (id) => perfis.find((p) => p.id === id)?.perfil;
  conferir(
    perfilDe(idGestor) === "gestor",
    antes === 0 ? "primeira conta da base vira gestor" : "conta marcada como gestor nasce gestor",
  );
  conferir(perfilDe(idVendedor) === "vendedor", "conta comum nasce vendedor");

  // 3. Vendedor
  const vend = await entrar(emailVendedor);
  const vLista = await vend.from("usuarios").select("id");
  conferir(vLista.data?.length === 1 && vLista.data[0].id === idVendedor, "vendedor vê só o próprio cadastro");
  const vUpd = await vend.from("usuarios").update({ perfil: "gestor" }).eq("id", idVendedor).select();
  conferir(Boolean(vUpd.error) || (vUpd.data ?? []).length === 0, "vendedor não consegue virar gestor sozinho");
  const vIns = await vend.from("usuarios").insert({ id: crypto.randomUUID(), nome: "x", email: "x@x.com" });
  conferir(Boolean(vIns.error), "vendedor não consegue inserir cadastro");
  const vDel = await vend.from("usuarios").delete().eq("id", idGestor).select();
  conferir(Boolean(vDel.error) || (vDel.data ?? []).length === 0, "vendedor não consegue apagar cadastro");
  await vend.auth.updateUser({ data: { perfil: "gestor" } });
  const { data: depois } = await admin.from("usuarios").select("perfil").eq("id", idVendedor).single();
  conferir(depois.perfil === "vendedor", "mudar os próprios metadados não muda o perfil");

  // 4. Gestor
  const gest = await entrar(emailGestor);
  const gLista = await gest.from("usuarios").select("id");
  conferir((gLista.data ?? []).length >= 3, "gestor vê todos os cadastros");
  const gUpd = await gest.from("usuarios").update({ nome: "Alterado" }).eq("id", idVendedor).select();
  conferir(Boolean(gUpd.error) || (gUpd.data ?? []).length === 0, "nem o gestor altera pela chave pública (só pelo servidor)");

  // Desativado: perde a visão de gestor
  await admin.from("usuarios").update({ ativo: false }).eq("id", idGestor);
  const gInativo = await gest.from("usuarios").select("id");
  conferir((gInativo.data ?? []).length <= 1, "gestor desativado deixa de ver os outros");
  await admin.auth.admin.updateUserById(idGestor, { ban_duration: "876000h" });
  const bloqueado = await novo().auth.signInWithPassword({ email: emailGestor, password: "Teste-12345" });
  conferir(Boolean(bloqueado.error), "conta desativada não consegue entrar");
} catch (e) {
  console.error("Erro inesperado:", e?.message ?? e);
  falhas++;
} finally {
  for (const id of contas) await admin.auth.admin.deleteUser(id);
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
