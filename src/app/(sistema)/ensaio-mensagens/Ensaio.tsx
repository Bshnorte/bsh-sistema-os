"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { conferirSaida, rodarEnsaio, rodarEnsaioOrcamento, type EstadoEnsaio } from "./acoes";

function Botao({ pode, texto }: { pode: boolean; texto: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || !pode} data-teste="rodar-ensaio">
      {pending ? "Enviando… (não feche a tela)" : texto}
    </button>
  );
}

/** Formulário do ensaio + resultado de cada passo (o que o Kommo respondeu). */
export default function Ensaio({ numero, pode, orcamento = false }: { numero: string; pode: boolean; orcamento?: boolean }) {
  const [estado, acao] = useActionState<EstadoEnsaio, FormData>(orcamento ? rodarEnsaioOrcamento : rodarEnsaio, { passos: [] });
  const [saida, setSaida] = useState("");
  const [conferindo, iniciar] = useTransition();
  const leadId = estado.leadId;
  const desde = estado.desde;

  return (
    <div className="cartao" data-teste="ensaio">
      <form action={acao}>
        <input type="hidden" name="numero" value={numero} />
        {!orcamento && <p><label><input type="checkbox" name="etiqueta" value="1" defaultChecked /> Imprimir a etiqueta na Argox</label></p>}
        <p><label><input type="checkbox" name="reenviar" value="1" data-teste="reenviar" /> Enviar de novo, mesmo que o lead já tenha {orcamento ? "este orçamento" : "estas boas-vindas"}</label></p>
        <Botao pode={pode} texto={orcamento ? "Rodar ensaio: orçamento pelo Kommo" : "Rodar ensaio: etiqueta + boas-vindas pelo Kommo"} />
      </form>

      {estado.passos.length > 0 && (
        <table className="pequeno" data-teste="passos" style={{ marginTop: 12 }}>
          <thead><tr><th>Passo</th><th>Resultado</th><th>Detalhe</th></tr></thead>
          <tbody>
            {estado.passos.map((p, i) => (
              <tr key={i} data-teste={`passo-${p.ok ? "ok" : "falhou"}`}>
                <td>{p.nome}</td>
                <td><span className={`etiqueta ${p.ok ? "sim" : "nao"}`}>{p.ok ? "ok" : "falhou"}</span></td>
                <td>{p.detalhe}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {estado.linkLead && <p className="pequeno"><a href={estado.linkLead} target="_blank" rel="noreferrer">Abrir o lead {leadId} no Kommo</a></p>}
      {leadId && desde && (
        <p>
          <button type="button" className="secundario" disabled={conferindo} data-teste="conferir-saida"
            onClick={() => iniciar(async () => setSaida(await conferirSaida(leadId, desde, estado.esperado ?? 2)))}>
            {conferindo ? "Conferindo…" : "Conferir o que saiu"}
          </button>{" "}
          {saida && <span className="pequeno" data-teste="saida">{saida}</span>}
        </p>
      )}
    </div>
  );
}
