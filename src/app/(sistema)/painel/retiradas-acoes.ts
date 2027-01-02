"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { hojeManaus } from "@/lib/atendimento";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { estadoDoTrabalho, type EstadoEtiqueta } from "@/lib/etiqueta";
import { impressoraErrada } from "@/lib/picking-termica";
import { enviarCru, estadoImpressora, estadoNoPrintnode, impressoraPicking, printnodeConfigurado } from "@/lib/printnode";
import { DIAS_DA_RETIRADA, MAX_LOTE, MAX_MOTIVO } from "@/lib/retirada";
import { retiradaBase64 } from "@/lib/retirada-papel";
import { encerradasNoBling, encerrarAvisosDaRetirada } from "@/lib/retirada-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial } from "@/lib/usuario";
import { carregarPainel } from "./dados";
import { COLUNAS_RETIRADA, retiradaParaTela, saldosDasProntas, ultimoPapel, type LinhaRetirada, type Retirada } from "./retiradas";

// Pedir, reimprimir e cancelar a retirada. Grava só nas nossas tabelas: a OS no Bling não muda, não há baixa
// nem conta a receber, e nenhuma mensagem sai para o cliente. Só gestor e vendedor.
export type RespostaRetirada = { ok: true; retiradas: Retirada[]; aviso?: string } | { ok: false; erro: string; /** O que já vale no banco, quando a tela estava atrasada. */ retiradas?: Retirada[] };
type Admin = ReturnType<typeof clienteAdmin>;
const idValido = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

const ativas = async (admin: Admin, coluna: "id" | "bling_id", valores: (string | number)[]): Promise<LinhaRetirada[] | null> => {
  const { data, error } = await admin.from("retiradas").select(COLUNAS_RETIRADA).is("cancelada_em", null).in(coluna, valores);
  if (error) { console.error("[retirada] ler:", error.message); return null; }
  return (data ?? []) as unknown as LinhaRetirada[];
};

/** Um clique: confere cada OS no Bling, registra os pedidos e manda um papel por máquina, em sequência. */
export async function pedirRetirada(blingIds: number[]): Promise<RespostaRetirada> {
  const usuario = await exigirComercial();
  const ids = Array.isArray(blingIds) ? [...new Set(blingIds)] : [];
  if (!ids.length || ids.some((i) => !Number.isSafeInteger(i) || i <= 0)) return { ok: false, erro: "OS inválida." };
  if (ids.length > MAX_LOTE) return { ok: false, erro: `Dá para retirar até ${MAX_LOTE} máquinas de uma vez.` };
  const admin = clienteAdmin();
  const antes = await ativas(admin, "bling_id", ids);
  if (!antes) return { ok: false, erro: "Não consegui registrar agora. Tente de novo." };
  const jaTinha = new Set(antes.map((r) => Number(r.bling_id))), novas = ids.filter((i) => !jaTinha.has(i));
  if (!novas.length) return { ok: false, erro: jaPedida(antes), retiradas: antes.map(retiradaParaTela) };

  // Situação e pagamento de agora, e não os da última cópia. Um pedido por vez: o limite do Bling é dividido com o Make.
  const semBling = new Set<number>();
  for (const id of novas) if ((await relerSeAntiga(id)).erro) semBling.add(id);
  const painel = await carregarPainel().catch((e) => { console.error("[retirada] painel:", e instanceof Error ? e.message : e); return null; });
  if (!painel) return { ok: false, erro: "Não consegui ler as OS agora. Tente de novo." };
  const lista = novas.map((id) => painel.lista.find((o) => o.bling_id === id));
  const fora = lista.find((o) => !o?.retirar);
  if (lista.some((o) => !o)) return { ok: false, erro: "A OS não está mais entre as abertas no Bling. Atualize a tela." };
  if (fora) return { ok: false, erro: `A OS ${fora.numero} está em "${fora.situacao}" no Bling: a retirada só sai em Serviço concluído ou Remontado sem conserto.` };
  const prontas = lista as NonNullable<(typeof lista)[number]>[];
  const dono = (o: (typeof prontas)[number]) => o.cliente_id ?? (o.retirar!.contato ? `b${o.retirar!.contato}` : `os${o.bling_id}`);
  if (new Set(prontas.map(dono)).size > 1) return { ok: false, erro: "As máquinas não são do mesmo cliente. Retire as de cada um separadas." };

  const saldos = await saldosDasProntas(prontas, painel.estadia, hojeManaus(), true), lote = prontas.length > 1 ? randomUUID() : null;
  const linhas = prontas.map((o) => {
    const s = saldos.get(o.bling_id), duvida = semBling.has(o.bling_id) ? "o Bling não respondeu na hora do pedido" : s?.motivo || "não consegui calcular";
    const valor = semBling.has(o.bling_id) ? null : s?.valor ?? null;
    return {
      bling_id: o.bling_id, numero: o.numero, cliente: (o.cliente_id ? o.cliente : o.clienteBling) || "sem cadastro", situacao: o.situacao, lote,
      maquina: o.marca && !o.maquina.toLowerCase().includes(o.marca.toLowerCase()) ? `${o.maquina} ${o.marca}` : o.maquina,
      saldo: valor, conferir: valor == null ? duvida : null, linhas: !semBling.has(o.bling_id) && s?.linhas?.length ? s.linhas : null, atendente: usuario.nome, pedida_por: usuario.id,
    };
  });
  // Uma gravação só: ou entram todas, ou nenhuma. O índice do banco barra o segundo clique ao mesmo tempo.
  const { data, error } = await admin.from("retiradas").insert(linhas).select(COLUNAS_RETIRADA);
  if (error?.code === "23505") {
    const agora = (await ativas(admin, "bling_id", ids)) ?? [];
    return { ok: false, erro: jaPedida(agora), retiradas: agora.map(retiradaParaTela) };
  }
  if (error || !data) { console.error("[retirada] pedir:", error?.message); return { ok: false, erro: "Não consegui registrar agora. Tente de novo." }; }
  const ordem = new Map(novas.map((id, i) => [id, i]));
  const pedidas = (data as unknown as LinhaRetirada[]).sort((a, b) => ordem.get(Number(a.bling_id))! - ordem.get(Number(b.bling_id))!);
  const imprimiu = await imprimir(admin, pedidas, usuario.id, false);
  const valendo = await ativas(admin, "bling_id", ids);
  return { ok: true, retiradas: (valendo ?? pedidas).map(retiradaParaTela), aviso: !imprimiu ? "Retirada registrada, mas o papel não saiu. Use Reimprimir." : antes.length ? jaPedida(antes) : undefined };
}

const jaPedida = (l: LinhaRetirada[]) => (l.length
  ? `${l.length === 1 ? `A OS ${l[0].numero} já está em retirada, pedida por ${l[0].atendente}` : `Já estão em retirada: OS ${l.map((r) => r.numero).join(", ")}`}. Não imprimi de novo.`
  : "Outra pessoa pediu essa retirada agora. Atualize a tela.");

/** Um papel por retirada, na ordem. Cada papel fica gravado antes de ir para a impressora; false = não gravou e nada saiu. */
async function imprimir(admin: Admin, l: LinhaRetirada[], usuarioId: string, reimpressao: boolean): Promise<boolean> {
  const { data, error } = await admin.from("retirada_papeis").insert(l.map((r) => ({ retirada_id: r.id, reimpressao, pedido_por: usuarioId }))).select("id, retirada_id");
  if (error || !data) { console.error("[retirada] papel:", error?.message); return false; }
  const papel = new Map(data.map((p) => [String(p.retirada_id), Number(p.id)]));
  const fechar = (r: LinhaRetirada, estado: EstadoEtiqueta, detalhe: string | null, trabalho: number | null = null) => admin.from("retirada_papeis")
    .update({ estado, detalhe: detalhe?.slice(0, 500) ?? null, trabalho_id: trabalho, atualizado_em: new Date().toISOString() }).eq("id", papel.get(r.id)!)
    .then(({ error: e }) => { if (e) console.error("[retirada] estado do papel:", e.message); });
  const todas = async (estado: EstadoEtiqueta, detalhe: string) => { for (const r of l) await fechar(r, estado, detalhe); return true; };

  if (!printnodeConfigurado()) return todas("falhou", "A chave do PrintNode não está configurada neste endereço do sistema.");
  const id = impressoraPicking(), p = await estadoImpressora(id);
  if (p.nome && impressoraErrada(p.nome)) return todas("falhou", `No PrintNode, o número ${id} é "${p.nome}", que não é a térmica MP-4200.`);
  if (p.conectada === false) return todas("sem_conexao", "O computador da térmica está desligado ou sem internet.");
  for (const r of l) {
    const envio = await enviarCru(id, `Retirada OS ${r.numero}`, retiradaBase64({
      numero: r.numero, maquina: r.maquina, cliente: r.cliente, saldo: r.saldo == null ? null : Number(r.saldo), linhas: r.linhas ?? undefined, atendente: r.atendente, quando: r.pedida_em,
    }));
    await fechar(r, envio.trabalho ? "na_fila" : "falhou", envio.erro, envio.trabalho);
  }
  return true;
}

/** Outro papel do mesmo pedido: mesma hora, mesmo atendente e mesmo saldo. Não cria retirada nova. */
export async function reimprimirRetirada(id: string): Promise<RespostaRetirada> {
  const usuario = await exigirComercial();
  if (!idValido(id)) return { ok: false, erro: "Retirada inválida." };
  const admin = clienteAdmin();
  const r = (await ativas(admin, "id", [id]))?.[0];
  if (!r) return { ok: false, erro: "Esta retirada não vale mais. Atualize a tela." };
  const p = ultimoPapel(r);
  if (p && ["enviando", "na_fila"].includes(p.estado) && Date.now() - Date.parse(p.pedido_em) < 20_000) return { ok: true, retiradas: [retiradaParaTela(r)], aviso: "O papel já está indo para a térmica. Espere alguns segundos." };
  if (!(await imprimir(admin, [r], usuario.id, true))) return { ok: false, erro: "Não consegui mandar o papel agora. Tente de novo." };
  return { ok: true, retiradas: ((await ativas(admin, "id", [id])) ?? [r]).map(retiradaParaTela) };
}

/** A tela chama até cada papel sair ou falhar. */
export async function acompanharRetiradas(ids: string[]): Promise<Retirada[]> {
  await exigirComercial();
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(idValido)) return [];
  const admin = clienteAdmin(), l = (await ativas(admin, "id", ids)) ?? [];
  await Promise.all(l.map(async (r) => {
    const p = ultimoPapel(r);
    if (p?.estado !== "na_fila" || !p.trabalho_id) return;
    const estado = estadoDoTrabalho(await estadoNoPrintnode(Number(p.trabalho_id)));
    if (estado === "na_fila") return;
    p.estado = estado; p.detalhe = estado === "falhou" ? "A térmica não recebeu. Confira se está ligada e com papel." : null;
    await admin.from("retirada_papeis").update({ estado, detalhe: p.detalhe, atualizado_em: new Date().toISOString() }).eq("id", p.id);
  }));
  return l.map(retiradaParaTela);
}

/** A tela aberta pergunta de tempos em tempos: o que os outros pediram ou cancelaram, e o que já foi finalizado no Bling. null = não deu para ler. */
export async function retiradasValendo(): Promise<Retirada[] | null> {
  await exigirComercial();
  const admin = clienteAdmin();
  const { data, error } = await admin.from("retiradas").select(COLUNAS_RETIRADA).is("cancelada_em", null).gte("pedida_em", new Date(Date.now() - DIAS_DA_RETIRADA * 86400000).toISOString()).order("pedida_em", { ascending: false }).limit(1000);
  if (error) { console.error("[retirada] valendo:", error.message); return null; }
  const l = (data ?? []) as unknown as LinhaRetirada[];
  const fim = await encerradasNoBling(admin, l.map((r) => Number(r.bling_id))).catch(() => null);
  return fim && l.map((r) => ({ ...retiradaParaTela(r), ...(fim.has(Number(r.bling_id)) ? { saiu: true } : {}) }));
}

/** Cancela o pedido com motivo. A OS segue na mesma situação do Bling e pode ser pedida de novo. */
export async function cancelarRetirada(id: string, motivo: string): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirComercial();
  const m = String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_MOTIVO);
  if (!idValido(id)) return { ok: false, erro: "Retirada inválida." };
  if (m.length < 3) return { ok: false, erro: "Diga o motivo do cancelamento." };
  const { error } = await clienteAdmin().from("retiradas")
    .update({ cancelada_em: new Date().toISOString(), cancelada_por: usuario.id, cancelada_motivo: m }).eq("id", id).is("cancelada_em", null);
  if (error) { console.error("[retirada] cancelar:", error.message); return { ok: false, erro: "Não consegui cancelar. Tente de novo." }; }
  after(() => encerrarAvisosDaRetirada().catch((e) => console.error("[retirada] encerrar aviso:", e instanceof Error ? e.message : e)));
  return { ok: true };
}
