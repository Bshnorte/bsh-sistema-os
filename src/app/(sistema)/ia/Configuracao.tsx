"use client";

import { useState, useTransition } from "react";
import { MODELOS, TAREFAS, type ConfigIA } from "@/lib/ia-precos";
import { salvarConfiguracao } from "./acoes";

// Provedor e modelo de cada tarefa, teto do mês e reserva. Opções sempre visíveis
// (sem listas suspensas), como pede o gestor.
export function Configuracao({ config }: { config: ConfigIA }) {
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, iniciar] = useTransition();
  const enviar = (form: FormData) =>
    iniciar(async () => {
      const r = await salvarConfiguracao(form);
      setMsg(r.erro ? { ok: false, texto: r.erro } : { ok: true, texto: r.ok ?? "Salvo." });
    });

  return (
    <section className="cartao" data-teste="ia-configuracao">
      <h2>Provedor de cada tarefa e teto do mês</h2>
      <form action={enviar}>
        <p>
          <label>
            Teto do mês (os dois provedores juntos), em US$:{" "}
            <input name="teto" type="number" min={0} max={1000} step="1" defaultValue={config.teto_usd} style={{ width: 90 }} />
          </label>
        </p>
        <div className="tabela-rolagem">
          <table className="tabela-historico">
            <thead><tr><th>Tarefa</th><th>Quem responde</th><th>Modelo ChatGPT</th><th>Modelo Claude</th></tr></thead>
            <tbody>
              {TAREFAS.map((t) => {
                const c = config.tarefas[t.chave];
                return (
                  <tr key={t.chave}>
                    <td><strong>{t.nome}</strong><br /><span className="pequeno suave">{t.descricao}</span></td>
                    <td>
                      {([["", "Escolher depois"], ["openai", "ChatGPT"], ["anthropic", "Claude"]] as const).map(([v, r]) => (
                        <label key={v} className="ia-opcao">
                          <input type="radio" name={`provedor_${t.chave}`} value={v} defaultChecked={(c.provedor ?? "") === v} /> {r}
                        </label>
                      ))}
                    </td>
                    {(["openai", "anthropic"] as const).map((prov) => (
                      <td key={prov}>
                        {MODELOS.filter((m) => m.provedor === prov).map((m) => (
                          <label key={m.id} className="ia-opcao" title={`US$ ${m.entrada} / ${m.saida} por milhão de tokens`}>
                            <input type="radio" name={`${prov}_${t.chave}`} value={m.id}
                              defaultChecked={(prov === "openai" ? c.modelo_openai : c.modelo_anthropic) === m.id} />{" "}
                            {m.nome} <span className="suave pequeno">({m.faixa})</span>
                          </label>
                        ))}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p>
          <label>
            <input type="checkbox" name="reserva" defaultChecked={config.reserva} /> Se o provedor escolhido falhar, tentar o outro (reserva)
          </label>
        </p>
        <button type="submit" className="botao" disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
        {msg && <p className={`mensagem ${msg.ok ? "ok" : "erro"}`} role="status">{msg.texto}</p>}
        <p className="pequeno suave">
          &quot;Escolher depois&quot; deixa a tarefa sem IA no uso normal. O teste cego usa os modelos marcados aqui.
        </p>
      </form>
    </section>
  );
}
