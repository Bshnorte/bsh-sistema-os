import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";

// Aviso de falha de envio ao cliente pela Chavinha (Marcus, 21/12/2026: "falha mandar pra mim e
// para o Neto"). Vai em nome de quem estava na tela quando a falha apareceu (a Chavinha só grava
// pela função chavinha_enviar, com a pessoa logada), para Marcus (gestor) e Neto. Quem gerou o
// aviso não recebe de si mesmo: já está vendo a luz vermelha.

/** Marcus = perfil gestor; Neto = nome com "neto" (cadastro "jose oliveira neto"). */
async function destinatarios(): Promise<{ id: string; nome: string }[]> {
  const { data } = await clienteAdmin().from("usuarios").select("id, nome, perfil").eq("ativo", true);
  return ((data as { id: string; nome: string; perfil: string }[] | null) ?? [])
    .filter((u) => u.perfil === "gestor" || /\bneto\b/i.test(u.nome));
}

/** Nunca lança erro: o aviso é extra, a luz vermelha já está na tela. */
export async function avisarFalhaNaChavinha(numeroOs: string, texto: string): Promise<void> {
  try {
    const supabase = await clienteDaSessao();
    const { data: eu } = await supabase.auth.getUser();
    const para = (await destinatarios()).filter((u) => u.id !== eu.user?.id);
    const mensagem = `Falha no envio ao cliente da OS ${numeroOs}: ${texto}`.slice(0, 1000);
    for (const u of para) {
      const { error } = await supabase.rpc("chavinha_enviar", { p: { para_usuario: u.id, texto: mensagem, os_numero: numeroOs, tela: "/bling-gravar" } });
      if (error) console.error("chavinha aviso", numeroOs, u.nome, error.message);
    }
  } catch (e) {
    console.error("chavinha aviso", numeroOs, e instanceof Error ? e.message : e);
  }
}
