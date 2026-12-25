import "server-only";
import { blingGet, ErroBling } from "@/lib/bling";

// Teste de leitura do Bling para o Diagnóstico. Só GET. Mostra a
// ESTRUTURA das respostas (nomes de campos e tipos), não os dados de
// clientes: texto aparece só como "texto (n letras)", exceto datas.

export type Linha = { campo: string; tipo: string; exemplo?: string };
export type Verificacao = { nome: string; ok: boolean; detalhe: string; estrutura?: Linha[]; lista?: string[] };

const pausa = () => new Promise((r) => setTimeout(r, 400));
const DATA = /^\d{4}-\d{2}-\d{2}/;

export function estrutura(valor: unknown, prefixo = "", saida: Linha[] = [], nivel = 0): Linha[] {
  if (nivel > 4) return saida;
  if (Array.isArray(valor)) {
    saida.push({ campo: prefixo || "(lista)", tipo: `lista (${valor.length})` });
    if (valor.length) estrutura(valor[0], `${prefixo}[0]`, saida, nivel + 1);
    return saida;
  }
  if (valor && typeof valor === "object") {
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      estrutura(v, prefixo ? `${prefixo}.${k}` : k, saida, nivel + 1);
    }
    return saida;
  }
  if (typeof valor === "string") {
    saida.push({ campo: prefixo, tipo: "texto", exemplo: DATA.test(valor) || valor === "" ? valor || "(vazio)" : `(${valor.length} letras)` });
  } else {
    saida.push({ campo: prefixo, tipo: valor === null ? "nulo" : typeof valor, exemplo: String(valor) });
  }
  return saida;
}

type Lista<T> = { data?: T[] };
type Os = { id: number; numero?: number; contato?: { id?: number } };
type Contato = { id: number; nome?: string; celular?: string; telefone?: string };

async function passo(lista: Verificacao[], nome: string, f: () => Promise<Omit<Verificacao, "nome">>) {
  try {
    lista.push({ nome, ...(await f()) });
  } catch (e) {
    lista.push({ nome, ok: false, detalhe: e instanceof ErroBling ? e.message : "Falhou (erro inesperado)." });
  }
  await pausa();
}

export async function testeLeituraBling(): Promise<Verificacao[]> {
  const v: Verificacao[] = [];
  let primeiraOs: Os | undefined;
  let primeiroContato: Contato | undefined;

  await passo(v, "Situações do módulo de Ordens de Serviço", async () => {
    const mods = await blingGet<Lista<{ id: number; nome: string }>>("/situacoes/modulos");
    const mod = (mods.data ?? []).find((m) => /ordens?\s*de\s*servi|ordemservico/i.test(m.nome));
    if (!mod) return { ok: false, detalhe: "Módulo de OS não encontrado.", lista: (mods.data ?? []).map((m) => `${m.id} ${m.nome}`) };
    await pausa();
    const sit = await blingGet<Lista<{ id: number; nome: string }>>(`/situacoes/modulos/${mod.id}`);
    return { ok: true, detalhe: `Módulo ${mod.id} "${mod.nome}"`, lista: (sit.data ?? []).map((s) => `${s.id} — ${s.nome}`) };
  });

  await passo(v, "Lista de OS (5 mais recentes)", async () => {
    const r = await blingGet<Lista<Os>>("/ordens/servico", { limite: 5, pagina: 1 });
    primeiraOs = r.data?.[0];
    return { ok: true, detalhe: `${r.data?.length ?? 0} OS lidas`, estrutura: estrutura(r.data?.[0] ?? {}) };
  });

  if (primeiraOs) {
    await passo(v, "Detalhe de uma OS", async () => {
      const r = await blingGet<{ data?: unknown }>(`/ordens/servico/${primeiraOs!.id}`);
      return { ok: true, detalhe: `OS nº ${primeiraOs!.numero ?? "?"}`, estrutura: estrutura(r.data ?? {}) };
    });
    const idContato = primeiraOs.contato?.id;
    if (idContato) {
      await passo(v, "Filtro de OS por contato (idContato)", async () => {
        const r = await blingGet<Lista<Os>>("/ordens/servico", { idContato, limite: 100, pagina: 1 });
        const todas = r.data ?? [];
        const soDele = todas.every((o) => o.contato?.id === idContato);
        return { ok: todas.length > 0 && soDele, detalhe: `${todas.length} OS; ${soDele ? "todas do mesmo contato (filtro funciona)" : "vieram OS de outros contatos (filtro ignorado)"}` };
      });
      await passo(v, "Detalhe de um contato", async () => {
        const r = await blingGet<{ data?: Contato }>(`/contatos/${idContato}`);
        primeiroContato = r.data;
        return { ok: true, detalhe: "Estrutura do cadastro", estrutura: estrutura(r.data ?? {}) };
      });
    }
  }

  if (primeiroContato) {
    const c = primeiroContato;
    const palavra = (c.nome ?? "").split(/\s+/).find((p) => p.length >= 3);
    if (palavra) {
      await passo(v, "Busca de contato por nome (pesquisa)", async () => {
        const r = await blingGet<Lista<Contato>>("/contatos", { pesquisa: palavra, limite: 100, pagina: 1 });
        const achou = (r.data ?? []).some((x) => x.id === c.id);
        return { ok: achou, detalhe: `${r.data?.length ?? 0} resultado(s); ${achou ? "achou o contato" : "não achou o contato"}` };
      });
    }
    const fone = (c.celular || c.telefone || "").replace(/\D/g, "");
    if (fone.length >= 8) {
      await passo(v, "Busca de contato por telefone (telefone)", async () => {
        const r = await blingGet<Lista<Contato>>("/contatos", { telefone: fone, limite: 100, pagina: 1 });
        const achou = (r.data ?? []).some((x) => x.id === c.id);
        return { ok: achou, detalhe: `${r.data?.length ?? 0} resultado(s); ${achou ? "achou" : "não achou"}` };
      });
    }
  }

  await passo(v, "Serviços cadastrados (produtos tipo S)", async () => {
    const r = await blingGet<Lista<{ tipo?: string }>>("/produtos", { tipo: "S", limite: 100, pagina: 1 });
    const tipos = Array.from(new Set((r.data ?? []).map((p) => p.tipo ?? "?")));
    return { ok: (r.data?.length ?? 0) > 0, detalhe: `${r.data?.length ?? 0} na 1ª página; tipos: ${tipos.join(", ") || "-"}`, estrutura: estrutura(r.data?.[0] ?? {}) };
  });

  // Só quantidades por situação: valor e nome de conta não aparecem nesta tela.
  await passo(v, "Contas a pagar: situações (vencimento nos últimos 60 dias)", async () => {
    const dia = (n: number) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
    const lista: string[] = [];
    for (const situacao of [undefined, 1, 3]) {
      const conta = new Map<number, number>();
      for (let pagina = 1; pagina <= 10; pagina++) {
        const l = (await blingGet<Lista<{ situacao: number }>>("/contas/pagar", { dataVencimentoInicial: dia(60), dataVencimentoFinal: dia(0), situacao, pagina, limite: 100 })).data ?? [];
        for (const c of l) conta.set(c.situacao, (conta.get(c.situacao) ?? 0) + 1);
        await pausa();
        if (l.length < 100) break;
      }
      lista.push(`${situacao ? `Filtro ${situacao}` : "Sem filtro"}: ${[...conta].map(([s, n]) => `situação ${s} = ${n}`).join(", ") || "nenhuma"}`);
    }
    return { ok: true, detalhe: "Quantidades por situação", lista };
  });

  return v;
}
