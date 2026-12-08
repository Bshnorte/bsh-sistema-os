"use client";

import { useActionState, useState } from "react";
import { CATEGORIAS_NOTA, TIPOS_NOTA } from "@/lib/formatos";
import { anotarCliente, type EstadoPerfil } from "./acoes-perfil";

/**
 * Perfil do cliente (gestor, 08/12): anotar algo novo sobre o cliente, com um clique.
 * Ex.: gosta de Makita, é serralheiro, faz obras. "Oportunidade" = produto que ele
 * quer comprar; aparece destacada nos próximos atendimentos.
 */
export default function AnotarPerfil({ clienteId }: { clienteId: string }) {
  const [estado, acao, enviando] = useActionState<EstadoPerfil, FormData>(anotarCliente, {});
  const [tipo, setTipo] = useState<string>("nota");
  return (
    <form action={acao} className="anotar-perfil" data-teste="anotar-perfil" key={estado.vez ?? 0}>
      <input type="hidden" name="cliente_id" value={clienteId} />
      <div className="titulo-perfil"><strong>Perfil do cliente</strong> <span className="suave pequeno">· conte algo novo sobre ele (opcional)</span></div>
      <div className="opcoes opcoes-pequenas" role="radiogroup" aria-label="Tipo da anotação">
        {TIPOS_NOTA.map((t) => (
          <label key={t} className={`nota-${t}`}>
            <input type="radio" name="tipo_nota" value={t} checked={tipo === t} onChange={() => setTipo(t)} /> {CATEGORIAS_NOTA[t]}
          </label>
        ))}
      </div>
      {tipo === "oportunidade" && (
        <input name="produto" aria-label="Produto de interesse" maxLength={200} required
          placeholder="Produto que ele quer comprar. Ex.: martelete Makita HR2470" autoComplete="off" />
      )}
      <div className="linha-anotar">
        <textarea name="texto_nota" aria-label="Anotação" rows={2} maxLength={1000} required={tipo !== "oportunidade"}
          placeholder={tipo === "oportunidade" ? "Detalhe (opcional). Ex.: vai comprar mês que vem" : "Ex.: gosta de Makita, usa bateria, é serralheiro, faz obras"} />
        <button type="submit" className="secundario" disabled={enviando}>{enviando ? "Salvando…" : "Salvar no perfil"}</button>
      </div>
      {estado.erro && <p className="mensagem erro pequeno" role="alert">{estado.erro}</p>}
      {estado.ok && <p className="mensagem ok pequeno" data-teste="perfil-ok">{estado.ok}</p>}
    </form>
  );
}
