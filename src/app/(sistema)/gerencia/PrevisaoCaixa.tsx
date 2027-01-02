import Link from "next/link";
import { reais } from "@/lib/atendimento";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { CONTATO_TESTE } from "@/lib/os-teste";
import { lerPagamento } from "@/lib/painel";
import { previsaoDeCaixa, quandoEntra, type AReceber } from "@/lib/previsao-caixa";
import { clienteAdmin } from "@/lib/supabase/admin";

type Linha = { bling_id: number; numero: string } & Record<string, string | number | null>;
/** null = falta rodar o SQL, ou não deu para ler: a parte não aparece. */
async function lerAReceber(): Promise<AReceber[] | null> {
  const admin = clienteAdmin();
  const [a, r] = await Promise.all([
    admin.from("fechamento_aprovacoes").select("bling_id, numero, ja_pago, recebido, a_receber, receber_em").is("desfeito_em", null).gt("a_receber", 0).order("id", { ascending: false }).limit(1000),
    // Só as que foram pelo sistema: nas antigas, passadas à mão, o dia não está garantido.
    admin.from("fechamento_recusas").select("bling_id, numero, taxa, motoboy, dia").is("desfeito_em", null).eq("pagamento", "depois").neq("envio", "mao").order("id", { ascending: false }).limit(1000),
  ]);
  if (a.error || r.error) { console.error("[gerência] previsão de caixa:", (a.error ?? r.error)!.message); return null; }
  const todas = [...(a.data as Linha[]), ...(r.data as Linha[])], ids = [...new Set(todas.map((l) => Number(l.bling_id)))], os = new Map<number, { situacao_id: number; obs: string | null; contato: number; cliente: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("os_bling").select("bling_id, situacao_id, observacoes_internas, contato_bling_id, contato:bruto->contato->>nome").in("bling_id", ids.slice(i, i + 200));
    if (error) { console.error("[gerência] previsão de caixa:", error.message); return null; }
    for (const o of data ?? []) os.set(Number(o.bling_id), { situacao_id: Number(o.situacao_id), obs: o.observacoes_internas, contato: Number(o.contato_bling_id), cliente: String(o.contato ?? "") });
  }
  return todas.flatMap((l) => {
    const o = os.get(Number(l.bling_id));
    // Encerrada no Bling: o dinheiro já foi acertado. OS de teste não conta.
    if (!o || SITUACOES_FINAIS.includes(o.situacao_id) || o.contato === CONTATO_TESTE) return [];
    const p = lerPagamento(o.obs), aprovada = "a_receber" in l, antes = aprovada ? Number(l.ja_pago) + Number(l.recebido) : 0;
    return [{ blingId: Number(l.bling_id), numero: String(l.numero), cliente: o.cliente, tipo: aprovada ? "aprovada" as const : "recusada" as const, valor: aprovada ? Number(l.a_receber) : Number(l.taxa) + Number(l.motoboy), entrou: Math.max(0, p.pago - antes), dia: (aprovada ? l.receber_em : l.dia) as string | null, conferir: p.conferir }];
  });
}

/** O que ainda vai entrar das aprovações e recusas registradas na Central de Fechamento. Dinheiro já recebido não entra aqui. */
export async function PrevisaoCaixa({ hoje }: { hoje: string }) {
  const lista = await lerAReceber().catch((e) => { console.error("[gerência] previsão de caixa:", e instanceof Error ? e.message : e); return null; });
  if (!lista) return null;
  const { total, faixas } = previsaoDeCaixa(lista, hoje);
  return (
    <section className="cg-cartao" aria-label="Dinheiro a entrar" data-teste="previsao-caixa">
      <div className="cg-h">Dinheiro a entrar das aprovações</div>
      <p><b className="cg-grande">{reais(total)}</b></p>
      {!faixas.length ? <p className="cg-nota">Nada combinado para receber ainda. Conta só o que foi registrado em Serviço aprovado e Serviço não aprovado.</p> : faixas.map((f) => (
        <details key={f.chave} open={f.chave === "atrasado"} data-teste={`caixa-${f.chave}`}>
          <summary><strong className={f.chave === "atrasado" ? "cg-vermelho" : ""}>{f.titulo}</strong>: {reais(f.total)}, {f.itens.length} OS</summary>
          <ul>{f.itens.map((x) => <li key={`${x.tipo}${x.blingId}`}><Link href={`/fechamento?os=${x.blingId}`}>OS {x.numero}</Link> {x.cliente}: {reais(x.valor)}, {quandoEntra(x, hoje)}{x.tipo === "recusada" ? ", taxa da recusa" : ""}{x.conferir ? ", conferir pagamento" : ""}</li>)}</ul>
        </details>
      ))}
      <p className="cg-nota">O que já entrou não está somado aqui. A estadia também não: ela muda a cada dia.</p>
    </section>
  );
}
