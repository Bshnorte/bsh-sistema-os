// Teste automático do pedaço 4 (conexão com o Bling): a tabela de
// credenciais é invisível e intocável para qualquer login (gestor,
// vendedor, sem login). Só roda no banco local; dados fictícios.
//
// Uso: node --env-file=.env.local testes/seguranca-bling.mjs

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
  const email = `${perfil}.bling.${sufixo}.${contas.length}@exemplo.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Teste-12345", email_confirm: true, app_metadata: { perfil }, user_metadata: { nome: `Teste ${perfil}` },
  });
  if (error) throw error;
  contas.push(data.user.id);
  await admin.from("usuarios").update({ perfil }).eq("id", data.user.id);
  const c = novo();
  await c.auth.signInWithPassword({ email, password: "Teste-12345" });
  return c;
}

let tinha = null;
try {
  tinha = (await admin.from("credenciais_integracao").select("*").eq("servico", "bling").maybeSingle()).data;
  if (!tinha) {
    const r = await admin.from("credenciais_integracao").insert({
      servico: "bling", dados_cifrados: "v1.ficticio.ficticio.ficticio", expira_em: new Date(Date.now() + 3600e3).toISOString(),
    });
    conferir(!r.error, "servidor (chave secreta) grava credencial");
  }
  const gestor = await conta("gestor");
  const vendedor = await conta("vendedor");
  for (const [nome, c] of [["sem login", novo()], ["gestor", gestor], ["vendedor", vendedor]]) {
    const l = await c.from("credenciais_integracao").select("*");
    conferir(Boolean(l.error) || (l.data ?? []).length === 0, `${nome} não lê credenciais`);
    const i = await c.from("credenciais_integracao").insert({ servico: "bling", dados_cifrados: "x", expira_em: new Date().toISOString() });
    conferir(Boolean(i.error), `${nome} não grava credenciais`);
    const u = await c.from("credenciais_integracao").update({ ultimo_erro: "x" }).eq("servico", "bling").select();
    conferir(Boolean(u.error) || (u.data ?? []).length === 0, `${nome} não altera credenciais`);
    const d = await c.from("credenciais_integracao").delete().eq("servico", "bling").select();
    conferir(Boolean(d.error) || (d.data ?? []).length === 0, `${nome} não apaga credenciais`);
  }
  const outro = await admin.from("credenciais_integracao").insert({ servico: "kommo", dados_cifrados: "x", expira_em: new Date().toISOString() });
  conferir(Boolean(outro.error), "só aceita o serviço 'bling'");
} finally {
  if (!tinha) await admin.from("credenciais_integracao").delete().eq("servico", "bling");
  for (const id of contas) await admin.auth.admin.deleteUser(id);
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
