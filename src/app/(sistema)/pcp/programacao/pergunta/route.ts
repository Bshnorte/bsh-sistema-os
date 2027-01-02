import { temposDosOrcamentos, temposParaIA } from "@/lib/tempos-orcamento";
import { responder } from "@/lib/busca-pcp";
import { chamarIaChavinha } from "@/lib/chavinha-ia-servidor";
import { semDadosPessoais } from "@/lib/ia-precos";
import { lerNovidades } from "@/lib/novidades-servidor";
import { INSTRUCOES_ENTENDER, INSTRUCOES_INVESTIGAR, lerEntendida, lerInvestigada, registros, semCliente, semNomes, textoEntender, type Anterior } from "@/lib/pcp-ia";
import { locaisDaOficina, ordemDoDia, prontasNaLoja, quadroProgramacao } from "@/lib/programacao-servidor";
import { exigirOficina } from "@/lib/usuario";

// Pergunta que as regras não entenderam. Só leitura: a IA lê os registros e responde, nada muda no sistema nem no Bling.
// O gasto entra no limite mensal da Chavinha.
export const maxDuration = 60;

const MOTIVO = { limite: "O limite de gasto com IA deste mês acabou. A busca e as perguntas comuns continuam funcionando.", falhou: "A IA não respondeu agora. A busca e as perguntas comuns continuam funcionando." };
const json = (o: object, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const eu = await exigirOficina(), c = await req.json().catch(() => null) as { texto?: unknown; direto?: unknown; anterior?: { pergunta?: unknown; resposta?: unknown } | null } | null;
  const original = String(c?.texto ?? "").trim().slice(0, 300);
  if (!original) return json({ erro: "Escreva a pergunta." }, 400);
  try {
    const { of, q } = await quadroProgramacao();
    if (of.semSql || of.erro) return json({ erro: of.erro || "Falta rodar o SQL da Oficina no Supabase." });
    const limpa = (t: unknown) => semNomes(semCliente(String(t ?? "").slice(0, 500), q), q), pergunta = limpa(semDadosPessoais(original)).slice(0, 600);
    const anterior: Anterior = c?.anterior && typeof c.anterior === "object" ? { pergunta: limpa(c.anterior.pergunta), resposta: limpa(c.anterior.resposta) } : null;
    const lidos = () => Promise.all([prontasNaLoja(q.x.agora), locaisDaOficina(), ordemDoDia()]);

    if (c?.direto !== true) {
      const a = await chamarIaChavinha(INSTRUCOES_ENTENDER, textoEntender(pergunta, anterior, q), eu.id);
      if (!("texto" in a)) return json({ naoSei: true, motivo: MOTIVO[a.motivo] });
      const e = lerEntendida(a.texto, `${pergunta} ${anterior ? `${anterior.pergunta} ${anterior.resposta}` : ""}`);
      if (e.tipo === "fala") return json({ resposta: { titulo: e.texto, itens: [], nota: "", simulacao: false, ficha: null, liberar: null } });
      if (e.tipo === "pronta") {
        const [prontas, locais, ordem] = await lidos(), r = responder(e.pergunta, q, { prontas, locais, ordem });
        if (r?.titulo) return json({ resposta: r });
      }
    }
    const [[prontas, locais, ordem], orcamentos, mudou] = await Promise.all([lidos(), temposDosOrcamentos(q.x.agora, q.x.regras, q.x.equipe, q.pl).then(temposParaIA).catch(() => []), lerNovidades(of, q, eu.id).then((n) => n.lista.map((m) => `${m.texto} ${m.efeito ?? ""}`.trim())).catch(() => [])]);
    const dados = semNomes(registros(q, { prontas, locais, ordem, mudou, orcamentos }), q);
    const b = await chamarIaChavinha(INSTRUCOES_INVESTIGAR, `Registros:\n${dados}\n\n${anterior ? `Pergunta anterior: ${anterior.pergunta}\nResposta: ${anterior.resposta}\n\n` : ""}Pergunta: ${pergunta}`, eu.id, 45_000);
    if (!("texto" in b)) return json({ naoSei: true, motivo: MOTIVO[b.motivo] });
    const r = lerInvestigada(b.texto, `${pergunta}\n${dados}`, q);
    return json(r ? { resposta: r } : { naoSei: true, motivo: "Os registros não bastam para responder isso com segurança." });
  } catch (e) {
    console.error("programacao pergunta", e instanceof Error ? e.message : e);
    return json({ erro: "Não consegui responder agora. Tente de novo." });
  }
}
