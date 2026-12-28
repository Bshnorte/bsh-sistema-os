import { hojeManaus } from "@/lib/atendimento";
import { lerFeriados } from "./feriados";
import { momentoDa } from "@/lib/fechamento";
import { lerLocais } from "@/lib/local-maquina";
import { nomeVendedorBling } from "@/lib/os-para-bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial } from "@/lib/usuario";
import { carregarContatos } from "../painel/contatos";
import { carregarPainel } from "../painel/dados";
import { contasDasRecusadas, lerRecusas } from "./dados";
import MesaFechamento from "./MesaFechamento";

// Central de Fechamento Comercial, etapa 1 (gestor, 27/12/2026, P0, sobre o protótipo v1.1): a estação do vendedor
// com a fila, a OS, as outras máquinas do cliente, a aprovação e a recusa definitiva. A lista é a mesma do Painel.
// Nada muda no Bling e nenhuma mensagem é enviada. Tem valores: o PCP não abre (exigirComercial).
export default async function PaginaFechamento({ searchParams }: { searchParams: Promise<{ os?: string | string[] }> }) {
  const usuario = await exigirComercial();
  const { os } = await searchParams;
  const hoje = hojeManaus();
  const [dados, feriados] = await Promise.all([carregarPainel(), lerFeriados()]);
  const ids = dados.lista.map((o) => o.bling_id);
  const [contatos, locais, recusas] = await Promise.all([carregarContatos(new Set(ids), hoje).catch(() => null), lerLocais(clienteAdmin(), ids), lerRecusas(ids)]);
  const lista = dados.lista.map((o) => ({ ...o, local: (locais.get(o.bling_id) ?? "").trim().toUpperCase() }));
  const recusadas = lista.filter((o) => { const m = momentoDa(o); return m === "recusada" || (m === "negociar" && recusas?.has(o.bling_id)); });
  const contas = await contasDasRecusadas(recusadas, recusas ?? new Map(), dados.estadia, hoje).catch((e) => { console.error("[fechamento] estadia:", e instanceof Error ? e.message : e); return {}; });
  const meu = [...dados.vendedores.values()].find((v) => v.usuario_id === usuario.id)?.codigo ?? null;
  const codigos = [...new Set(lista.flatMap((o) => (o.vendedor == null ? [] : [o.vendedor])))];

  return (
    <MesaFechamento
      hoje={hoje} feriados={feriados} estadia={dados.estadia} lista={lista} contatos={contatos} contas={contas}
      recusas={recusas ? Object.fromEntries(recusas) : null} inicial={Number(Array.isArray(os) ? os[0] : os) || null} meu={meu}
      vendedores={Object.fromEntries(codigos.map((c) => [c, dados.vendedores.get(c)?.nome ?? nomeVendedorBling(c) ?? `Vendedor ${c}`]))}
      eu={{ id: usuario.id, nome: usuario.nome, gestor: usuario.perfil === "gestor" }}
    />
  );
}
