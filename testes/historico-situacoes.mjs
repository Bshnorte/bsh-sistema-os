// Histórico de mudanças de situação das OS do Bling (Painel de OS, pedaço 1).
// Pré-requisito: migração 20261211010000 aplicada no banco LOCAL (nunca rode no bsh-os-dev).
// Uso: node --env-file=.env.local testes/historico-situacoes.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!/127\.0\.0\.1|localhost/.test(url ?? "")) {
  console.error("Este teste só roda no Supabase local.");
  process.exit(1);
}
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const anonimo = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
let falhas = 0;
const ok = (c, t) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const ID = 990000001;
const linhas = async () => (await admin.from("os_bling_situacoes").select("origem, situacao_anterior_nome, situacao_nome").eq("bling_id", ID).order("id")).data ?? [];

await admin.from("os_bling").delete().eq("bling_id", ID);
await admin.from("os_bling").insert({ bling_id: ID, numero: "TESTE-HIST", situacao_id: 632, situacao_nome: "Em aberto" });
let h = await linhas();
ok(h.length === 1 && h[0].origem === "nova", "OS nova anota a situação inicial");

await admin.from("os_bling").update({ total: 123 }).eq("bling_id", ID);
ok((await linhas()).length === 1, "mudar outro campo não anota nada");

await admin.from("os_bling").upsert({ bling_id: ID, numero: "TESTE-HIST", situacao_id: 647, situacao_nome: "Aprovada" });
h = await linhas();
ok(h.length === 2 && h[1].origem === "mudanca" && h[1].situacao_anterior_nome === "Em aberto" && h[1].situacao_nome === "Aprovada", "mudança de situação (upsert) anota de → para");

await admin.from("os_bling").update({ situacao_id: 647 }).eq("bling_id", ID);
ok((await linhas()).length === 2, "mesma situação não anota de novo");

const { error: eIns } = await admin.from("os_bling_situacoes").insert({ bling_id: ID, situacao_id: 1, origem: "mudanca" });
ok(!!eIns, "servidor não grava direto no histórico (só o gatilho)");
const { data: anon } = await anonimo.from("os_bling_situacoes").select("id").limit(1);
ok(!anon?.length, "anônimo não lê o histórico");

await admin.from("os_bling").delete().eq("bling_id", ID);
ok((await linhas()).length === 0, "apagar a OS da cópia apaga o histórico dela");

console.log(falhas ? `${falhas} falha(s)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
