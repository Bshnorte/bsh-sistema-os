import "server-only";
import { randomBytes } from "node:crypto";
import { fraseDoAviso, recebeFalhaDeEnvio } from "@/lib/chavinha";
import { clienteAdmin } from "@/lib/supabase/admin";

// Aviso de falha de envio ao cliente pela Chavinha (Marcus, 21/12/2026: "falha mandar pra mim e
// para o Neto"). O remetente é o próprio sistema ("BSH Flow"): assim Marcus recebe mesmo quando é
// ele quem está gravando a OS (23/12/2026, OS 95092: ninguém tinha sido avisado).
// Precisa da migração 20261223010000 (o servidor não lia a lista de usuários).

type Admin = ReturnType<typeof clienteAdmin>;
const ROBO_EMAIL = "robo-bsh-flow@sistema-os.invalid";

/** Remetente do sistema (sem login). Criado na 1ª vez; o cadastro nasce pelo gatilho do banco. */
export async function roboId(admin: Admin): Promise<string> {
  const { data, error } = await admin.from("usuarios").select("id").eq("email", ROBO_EMAIL).maybeSingle();
  if (error) throw new Error(`usuarios: ${error.message}`);
  if (data?.id) return String(data.id);
  const criado = await admin.auth.admin.createUser({
    email: ROBO_EMAIL, password: randomBytes(32).toString("base64url"), email_confirm: true, user_metadata: { nome: "BSH Flow" },
  });
  const id = criado.data.user?.id;
  if (!id) throw new Error(`remetente do sistema: ${criado.error?.message ?? "não criado"}`);
  // Inativo: não entra no sistema nem aparece na lista "Para" da Chavinha.
  const { error: e2 } = await admin.from("usuarios").update({ ativo: false }).eq("id", id);
  if (e2) console.error("chavinha aviso", "desativar remetente", e2.message);
  return id;
}

/**
 * Avisa os gestores e o Neto. Nunca lança erro (a luz vermelha já está na tela), mas diz o que
 * aconteceu de verdade: a frase devolvida vai para o detalhe da luz.
 */
export async function avisarFalhaNaChavinha(numeroOs: string, texto: string): Promise<string> {
  const avisados: string[] = [];
  try {
    const admin = clienteAdmin();
    const { data, error } = await admin.from("usuarios").select("id, nome, perfil").eq("ativo", true);
    if (error) throw new Error(`usuarios: ${error.message}`);
    const para = ((data ?? []) as { id: string; nome: string; perfil: string }[]).filter(recebeFalhaDeEnvio);
    if (!para.length) throw new Error("ninguém para avisar (gestor ou Neto ativos)");
    const robo = await roboId(admin);
    for (const u of para) {
      const { error: e } = await admin.rpc("chavinha_aviso_sistema", {
        p_robo: robo, p_para: u.id, p_texto: `Falha no envio ao cliente da OS ${numeroOs}: ${texto}`.slice(0, 1000),
        p_nivel: "normal", p_os: numeroOs, p_tela: "/bling-gravar",
      });
      if (e) console.error("chavinha aviso", numeroOs, e.message);
      else avisados.push(u.nome);
    }
  } catch (e) {
    console.error("chavinha aviso", numeroOs, e instanceof Error ? e.message : e);
  }
  return fraseDoAviso(avisados);
}
