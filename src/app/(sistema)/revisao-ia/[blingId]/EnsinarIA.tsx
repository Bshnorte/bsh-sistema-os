"use client";

import { useState, useTransition } from "react";
import { ensinarIA } from "../../consultor/acoes";

// Ensinar à IA (BSH Flow v1.0, seção 5): o consultor registra a decisão e o motivo quando discorda
// (ou concorda) da IA. "Só esta OS" fica como exceção; modelo/regra geral voltam às próximas
// revisões depois que o gestor valida na tela IA. Não altera o documento mestre.
export function EnsinarIA({ blingId, revisaoId, equipamento, recomendacao }: { blingId: number; revisaoId: number | null; equipamento: string; recomendacao: string }) {
  const [aberto, setAberto] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; erro?: string }>({});
  const [salvando, iniciar] = useTransition();
  if (!aberto) return <button type="button" className="secundario" onClick={() => setAberto(true)} data-teste="abrir-ensinar">🎓 Ensinar à IA</button>;
  return (
    <form className="ensinar-ia" data-teste="ensinar-ia" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      iniciar(async () => {
        const r = await ensinarIA({ blingId, revisaoId, equipamento, tipo: String(f.get("tipo") ?? ""), escopo: String(f.get("escopo") ?? ""), recomendacao: String(f.get("recomendacao") ?? ""), decisao: String(f.get("decisao") ?? ""), motivo: String(f.get("motivo") ?? "") });
        setMsg(r);
      });
    }}>
      <h3>Ensinar à IA</h3>
      <label>O que a IA recomendou<textarea name="recomendacao" rows={2} defaultValue={recomendacao} maxLength={600} /></label>
      <label>O que a loja decidiu<textarea name="decisao" rows={2} required maxLength={600} placeholder="Ex.: manter o induzido no orçamento" /></label>
      <label>Por quê<textarea name="motivo" rows={3} required maxLength={1000} placeholder="Ex.: neste modelo o induzido queima junto com as escovas quando…" /></label>
      <fieldset><legend>Tipo</legend>
        <label><input type="radio" name="tipo" value="tecnico" defaultChecked /> Técnico</label>
        <label><input type="radio" name="tipo" value="comercial" /> Comercial</label>
        <label><input type="radio" name="tipo" value="estrategico" /> Estratégico</label>
      </fieldset>
      <fieldset><legend>Vale para</legend>
        <label><input type="radio" name="escopo" value="esta_os" defaultChecked /> Só esta OS (exceção)</label>
        <label><input type="radio" name="escopo" value="modelo" /> Este modelo de máquina</label>
        <label><input type="radio" name="escopo" value="regra_geral" /> Regra geral</label>
      </fieldset>
      <div className="linha-botoes">
        <button type="submit" disabled={salvando}>{salvando ? "Salvando…" : "Registrar"}</button>
        <button type="button" className="secundario" onClick={() => setAberto(false)}>Fechar</button>
      </div>
      {msg.ok && <p className="mensagem ok pequeno">{msg.ok}</p>}
      {msg.erro && <p className="mensagem erro pequeno">{msg.erro}</p>}
    </form>
  );
}
