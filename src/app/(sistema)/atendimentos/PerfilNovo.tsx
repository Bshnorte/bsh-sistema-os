"use client";

import { useState } from "react";
import { CATEGORIAS_NOTA, TIPOS_NOTA } from "@/lib/formatos";

/**
 * Perfil do cliente NOVO (gestor, 08/12): o campo aparece desde o começo.
 * Como o cliente ainda não existe, o que for escrito aqui vai junto com o
 * formulário da entrada e é gravado no perfil quando a OS for aberta.
 */
export default function PerfilNovo({ form }: { form: string }) {
  const [tipo, setTipo] = useState<string>("nota");
  return (
    <section className="bloco-perfil" data-teste="perfil-cliente">
      <h2>Perfil do cliente</h2>
      <p className="suave pequeno" style={{ margin: "0 0 6px" }}>Características do cliente. Acrescente algo a cada visita: o que ele gosta, a profissão, o tipo de obra.</p>
      <div className="anotar-perfil" data-teste="perfil-novo">
        <div className="opcoes opcoes-pequenas" role="radiogroup" aria-label="Tipo da anotação">
          {TIPOS_NOTA.map((t) => (
            <label key={t} className={`nota-${t}`}>
              <input type="radio" name="perfil_tipo" form={form} value={t} checked={tipo === t} onChange={() => setTipo(t)} /> {CATEGORIAS_NOTA[t]}
            </label>
          ))}
        </div>
        {tipo === "oportunidade" && (
          <input name="perfil_produto" form={form} aria-label="Produto de interesse" maxLength={200}
            placeholder="Produto que ele quer comprar. Ex.: martelete Makita HR2470" autoComplete="off" />
        )}
        <div className="linha-anotar">
          <textarea name="perfil_texto" form={form} aria-label="Anotação" rows={3} maxLength={1000}
            placeholder={tipo === "oportunidade" ? "Detalhe (opcional). Ex.: vai comprar mês que vem" : "Ex.: gosta de Makita, usa bateria, é serralheiro, faz obras"} />
        </div>
        <p className="suave pequeno" style={{ margin: "6px 0 0" }}>Cliente novo: fica gravado no perfil junto com a OS, ao clicar em &quot;Abrir OS&quot;.</p>
      </div>
      <p className="suave pequeno">Nada anotado ainda.</p>
      <section className="bloco-oportunidades" data-teste="oportunidades">
        <h2>Oportunidades de venda</h2>
        <p className="suave pequeno">Nenhuma em aberto. Para anotar, marque &quot;Oportunidade&quot; no perfil acima.</p>
      </section>
    </section>
  );
}
