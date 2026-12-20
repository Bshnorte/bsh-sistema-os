"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { conferirSaida, rodarEnsaio, type EstadoEnsaio } from "./acoes";

function Botao({ pode }: { pode: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || !pode} data-teste="rodar-ensaio">
      {pending ? "Enviando… (não feche a tela)" : "Rodar ensaio: etiqueta + boas-vindas pelo Kommo"}
    </button>
  );
}

/** Formulário do ensaio + resultado de cada passo (o que o Kommo respondeu). */
export default function Ensaio({ numero, pode }: { numero: string; pode: boolean }) {
  const [estado, acao] = useActionState<EstadoEnsaio, FormData>(rodarEnsaio, { passos: [] });
  const [saida, setSaida] = useState("");
  const [conferindo, iniciar] = useTransition();
  const leadId = estado.leadId;
  const desde = estado.desde;

  return (
    <div className="cartao" data-teste="ensaio">
      <form action={acao}>
        <input type="hidden" name="numero" value={numero} />
        <p><label><input type="checkbox" name="etiqueta" value="1" defaultChecked /> Imprimir a etiqueta na Argox</label></p>
        <p><label><input type="checkbox" name="reenviar" value="1" data-teste="reenviar" /> Enviar de novo, mesmo que o lead já tenha estas boas-vindas</label></p>
        <Botao pode={pode} />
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
            onClick={() => iniciar(async () => setSaida(await conferirSaida(leadId, desde)))}>
            {conferindo ? "Conferindo…" : "Conferir o que saiu"}
          </button>{" "}
          {saida && <span className="pequeno" data-teste="saida">{saida}</span>}
        </p>
      )}
    </div>
  );
}
