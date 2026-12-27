import Link from "next/link";
import { exigirComercial } from "@/lib/usuario";
import { dataCurta, reais } from "@/lib/atendimento";
import { carregarPainel } from "../dados";
import { BotaoImprimir } from "./BotaoImprimir";
import { BotaoResumo } from "../../resumo/ResumoOS";

// Lista de conferência das OS em "Serviço concluído" (gestor, 13/12/2026): da mais
// antiga para a mais nova, para imprimir e conferir com a prateleira no inventário.
// Só leitura: nada muda no Bling. Quem já saiu da loja é baixado no Bling (Finalizada)
// e some daqui sozinho na próxima leitura.

const idadeEmDias = (d: string | null, hoje: string) =>
  d ? Math.max(0, Math.round((Date.parse(hoje) - Date.parse(d.slice(0, 10))) / 86400000)) : null;

export default async function ConferenciaConcluidas() {
  await exigirComercial();
  const dados = await carregarPainel();
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const lista = dados.lista
    .filter((o) => o.chave === "servico_concluido")
    .map((o) => ({ ...o, parada: o.dias ?? idadeEmDias(o.data, hoje) }))
    .sort((a, b) => (b.parada ?? -1) - (a.parada ?? -1) || a.numero.localeCompare(b.numero));
  const soma = (l: typeof lista) => l.reduce((s, o) => s + (o.falta ?? 0), 0);
  const faixas = [
    { rotulo: "mais de 1 ano", f: (d: number) => d > 365 },
    { rotulo: "91 dias a 1 ano", f: (d: number) => d > 90 && d <= 365 },
    { rotulo: "31 a 90 dias", f: (d: number) => d > 30 && d <= 90 },
    { rotulo: "até 30 dias", f: (d: number) => d <= 30 },
  ].map((x) => {
    const l = lista.filter((o) => x.f(o.parada ?? 0));
    return { rotulo: x.rotulo, qtd: l.length, valor: soma(l) };
  });

  return (
    <div className="tela-conferencia">
      <div className="cartao-titulo-linha so-tela">
        <Link href="/painel?g=concluidas" className="pequeno">← Voltar ao Painel</Link>
        <BotaoImprimir />
      </div>
      <h1>Conferência das OS concluídas</h1>
      <p className="suave">
        Situação &quot;Serviço concluído&quot; no Bling em {dataCurta(hoje)} · {lista.length} OS · {reais(soma(lista))} falta receber ·
        da mais antiga para a mais nova
      </p>
      <p className="resumo-faixas" data-teste="faixas-idade">
        {faixas.map((f) => (
          <span key={f.rotulo}><strong>{f.qtd}</strong> {f.rotulo} ({reais(f.valor)})</span>
        ))}
      </p>
      <table className="tabela-conferencia" data-teste="lista-conferencia">
        <thead>
          <tr>
            <th>#</th><th>OS</th><th>Entrada</th><th>Cliente</th><th>Máquina</th><th className="num">Falta receber</th><th className="num">Dias parada</th>
            <th>Na prateleira?</th><th>Anotação</th>
          </tr>
        </thead>
        <tbody>
          {lista.length === 0 && <tr><td colSpan={9} className="suave">Nenhuma OS em &quot;Serviço concluído&quot;.</td></tr>}
          {lista.map((o, i) => (
            <tr key={o.bling_id}>
              <td className="suave">{i + 1}</td>
              <td><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero /></td>
              <td>{o.data ? dataCurta(o.data) : "—"}</td>
              <td>{o.cliente}</td>
              <td>{o.maquina}</td>
              <td className="num">{o.falta == null ? "—" : reais(o.falta)}</td>
              <td className="num">{o.parada ?? "—"}</td>
              <td className="caixas">☐ sim &nbsp; ☐ não</td>
              <td className="anotacao" />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="suave pequeno">
        Dias parada: desde a data de conclusão no Bling (sem conclusão, desde a entrada). Quem já saiu da loja: passar para
        &quot;Finalizada&quot; no Bling; a OS sai desta lista sozinha em até 5 minutos.
      </p>
    </div>
  );
}
