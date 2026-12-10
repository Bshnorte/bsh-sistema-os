import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { leadDaConversaMaisRecente } from "@/lib/kommo-api";
import { linkBuscaKommo, linkContatoKommo, linkLeadKommo } from "@/lib/kommo";

// Botão "Abrir no Kommo" de cliente ligado: abre o lead com a conversa mais
// recente (no Kommo o chat aparece dentro do lead). Sem conversa ou se o Kommo
// não responder, abre o contato. Só leitura no Kommo.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await usuarioAtual();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await clienteDaSessao();
  const { data: c } = await supabase.from("clientes").select("celular, kommo_contato_id").eq("id", id).maybeSingle();
  if (!c) return new NextResponse(null, { status: 404 });
  let destino = c.kommo_contato_id ? linkContatoKommo(c.kommo_contato_id) : linkBuscaKommo(c.celular);
  if (c.kommo_contato_id) {
    try {
      const lead = await leadDaConversaMaisRecente(Number(c.kommo_contato_id));
      if (lead) destino = linkLeadKommo(lead);
    } catch {
      // fica no contato
    }
  }
  if (!destino) return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(destino, 303);
}
