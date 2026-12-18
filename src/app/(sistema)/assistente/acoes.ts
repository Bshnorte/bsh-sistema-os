"use server";

import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { perguntarIA } from "@/lib/ia-porta";
import { inicioDoMesManaus, semDadosPessoais } from "@/lib/ia-precos";
import { executarConsulta } from "@/lib/consultas-gerencia-servidor";
import type { Resultado } from "@/lib/consultas-gerencia";
import {
  INSTRUCOES_ESCOLHA, INSTRUCOES_RESPOSTA, LIMITE_GERENCIA_USD, lerEscolha, MODELO_ECONOMICO, MODELO_PRINCIPAL, RESPOSTA_SEM_CONSULTA,
  respostaFixa, textoDosResultados, textoParaEscolha, textoParaResposta, travarNumeros, type Turno,
} from "@/lib/assistente-gerencia";

// Conversa livre do Assistente da Gerência (pedaço 2, gestor, 18/12/2026). Só leitura:
// a IA escolhe consultas prontas e escreve a resposta; nenhuma ação, nada vai ao Bling.

export type RespostaAssistente = {
  texto: string;
  resultados: Resultado[];
  modelo: string | null;
  custoUSD: number;
  /** Frases que a trava apagou por número fora das consultas. */
  removidas: string[];
  /** A IA falhou e a resposta é a frase fixa do sistema. */
  semIA: boolean;
  aviso?: string;
};

async function gastoDaGerencia(): Promise<number> {
  const { data } = await clienteAdmin().from("ia_chamadas").select("custo_usd").eq("tarefa", "gerencia").gte("criado_em", inicioDoMesManaus());
  return (data ?? []).reduce((s, c) => s + (Number(c.custo_usd) || 0), 0);
}

async function anotarSemResposta(pergunta: string, usuarioId: string) {
  const admin = clienteAdmin();
  const { data } = await admin.from("parametros_loja").select("valor").eq("chave", "assistente_sem_resposta").maybeSingle();
  const lista = Array.isArray(data?.valor) ? (data!.valor as unknown[]) : [];
  const nova = [{ quando: new Date().toISOString(), pergunta: pergunta.slice(0, 300) }, ...lista].slice(0, 100);
  await admin.from("parametros_loja").upsert({ chave: "assistente_sem_resposta", valor: nova, atualizado_em: new Date().toISOString(), atualizado_por: usuarioId });
}

export async function perguntarAssistente(perguntaBruta: string, historico: Turno[]): Promise<RespostaAssistente> {
  const usuario = await exigirGestor();
  const pergunta = semDadosPessoais(String(perguntaBruta ?? "").trim()).slice(0, 600);
  const hist = (Array.isArray(historico) ? historico : []).slice(-6).map((t) => ({
    quem: t?.quem === "assistente" ? "assistente" as const : "gestor" as const,
    texto: semDadosPessoais(String(t?.texto ?? "")).slice(0, 600),
  }));
  const vazio = { resultados: [], modelo: null, custoUSD: 0, removidas: [], semIA: false };
  if (!pergunta) return { ...vazio, texto: "Escreva a pergunta." };

  // Limite próprio do assistente: ao chegar a US$ 15 no mês, passa para o Sonnet 5.5.
  const gasto = await gastoDaGerencia();
  const economico = gasto >= LIMITE_GERENCIA_USD;
  const escolhaModelo = economico
    ? { provedor: "anthropic" as const, modelo: MODELO_ECONOMICO }
    : { padrao: { provedor: "anthropic" as const, modelo: MODELO_PRINCIPAL } };
  const aviso = economico
    ? `Limite do assistente no mês (US$ ${LIMITE_GERENCIA_USD}) atingido: respondendo com o Claude Sonnet 5.5 até virar o mês.`
    : gasto >= LIMITE_GERENCIA_USD * 0.8 ? `Assistente já usou US$ ${gasto.toFixed(2)} de US$ ${LIMITE_GERENCIA_USD} no mês.` : undefined;

  // 1. Escolher as consultas.
  const r1 = await perguntarIA({ tarefa: "gerencia", instrucoes: INSTRUCOES_ESCOLHA, texto: textoParaEscolha(pergunta, hist), usuarioId: usuario.id, ...escolhaModelo });
  if (!r1.ok) return { ...vazio, texto: `A IA não respondeu agora (${r1.erro ?? "erro"}). As consultas prontas continuam abaixo.`, semIA: true, aviso };
  const escolha = lerEscolha(r1.texto);
  if (escolha.esclarecer) return { ...vazio, texto: escolha.esclarecer, modelo: r1.modelo, custoUSD: r1.custoUSD, aviso };
  if (escolha.semConsulta) {
    await anotarSemResposta(pergunta, usuario.id).catch(() => undefined);
    return { ...vazio, texto: RESPOSTA_SEM_CONSULTA, modelo: r1.modelo, custoUSD: r1.custoUSD, aviso };
  }

  // 2. Rodar as consultas (cálculo fixo do sistema).
  const resultados: Resultado[] = [];
  for (const c of escolha.consultas) {
    try {
      resultados.push(await executarConsulta(c));
    } catch (e) {
      resultados.push({ titulo: c.chave, resumo: `Não consegui fazer esta consulta: ${e instanceof Error ? e.message : "erro"}.`, colunas: [], linhas: [], fonte: "" });
    }
  }

  // 3. Escrever a resposta e 4. passar pela trava.
  const r2 = await perguntarIA({ tarefa: "gerencia", instrucoes: INSTRUCOES_RESPOSTA, texto: textoParaResposta(pergunta, resultados, hist), usuarioId: usuario.id, ...escolhaModelo });
  const custo = r1.custoUSD + r2.custoUSD;
  if (!r2.ok) return { ...vazio, resultados, texto: respostaFixa(resultados), modelo: r1.modelo, custoUSD: custo, semIA: true, aviso };
  const trava = travarNumeros(r2.texto, `${pergunta}\n${textoDosResultados(resultados)}`);
  const texto = trava.texto.trim() || respostaFixa(resultados);
  return { texto, resultados, modelo: r2.modelo, custoUSD: custo, removidas: trava.removidas, semIA: !trava.texto.trim(), aviso };
}
