import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarContatosKommo, kommoConfigurado, leadDaConversaMaisRecente } from "@/lib/kommo-api";
import { linkBuscaKommo, linkContatoKommo, linkLeadKommo } from "@/lib/kommo";

// Botão "Abrir no Kommo": abre o LEAD com a conversa mais recente do cliente
// (no Kommo o chat aparece dentro do lead, não na página do contato).
// - Cliente ligado: conversas desse contato.
// - Sem vínculo ou com vários contatos do mesmo celular: conversas de TODOS os
//   contatos com esse celular, e abre a mais recente.
// Sem conversa ou se o Kommo não responder: contato ligado ou busca pelo celular.
// Só leitura no Kommo.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await usuarioAtual();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await clienteDaSessao();
  const { data: c } = await supabase.from("clientes").select("celular, kommo_contato_id, kommo_opcoes").eq("id", id).maybeSingle();
  if (!c) return new NextResponse(null, { status: 404 });
  let destino = c.kommo_contato_id ? linkContatoKommo(c.kommo_contato_id) : linkBuscaKommo(c.celular);
  if (kommoConfigurado()) {
    try {
      let ids: number[] = [];
      if (c.kommo_contato_id) ids = [Number(c.kommo_contato_id)];
      else if (Array.isArray(c.kommo_opcoes) && c.kommo_opcoes.length) ids = (c.kommo_opcoes as { id: number }[]).map((o) => o.id);
      else if (c.celular) ids = (await buscarContatosKommo(c.celular)).map((o) => o.id);
      const lead = await leadDaConversaMaisRecente(ids);
      if (lead) destino = linkLeadKommo(lead);
      else if (!c.kommo_contato_id && ids.length === 1) destino = linkContatoKommo(ids[0]);
    } catch {
      // fica no contato ou na busca
    }
  }
  if (!destino) return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(destino, 303);
}
