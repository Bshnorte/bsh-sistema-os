"use client";

import { useState } from "react";
import { CATEGORIAS_NOTA, TIPOS_NOTA } from "@/lib/formatos";

type Pendente = { tipo: string; texto: string; produto: string };

/**
 * Perfil do cliente NOVO (gestor, 08/12): o campo aparece desde o começo e o
 * botão "Salvar no perfil" também. Como o cliente ainda não existe, cada
 * anotação salva entra na lista abaixo ("será gravada ao abrir a OS"), pode ser
 * removida até lá e vai junto com o formulário da entrada.
 */
export default function PerfilNovo({ form }: { form: string }) {
  const [tipo, setTipo] = useState<string>("nota");
  const [texto, setTexto] = useState("");
  const [produto, setProduto] = useState("");
  const [lista, setLista] = useState<Pendente[]>([]);
  const [erro, setErro] = useState("");

  function salvar() {
    const t = texto.trim();
    const p = tipo === "oportunidade" ? produto.trim() : "";
    if (tipo === "oportunidade" ? p.length < 2 : t.length < 2) {
      setErro(tipo === "oportunidade" ? "Escreva o produto que ele quer comprar." : "Escreva a anotação.");
      return;
    }
    setLista((l) => [{ tipo, texto: t || p, produto: p }, ...l].slice(0, 20));
    setTexto(""); setProduto(""); setErro("");
  }

  const perfil = lista.filter((n) => n.tipo !== "oportunidade");
  const oportunidades = lista.filter((n) => n.tipo === "oportunidade");
  const remover = (n: Pendente) => setLista((l) => l.filter((x) => x !== n));
  const item = (n: Pendente, i: number) => (
    <li key={i} className={`nota-perfil nota-${n.tipo}`} data-teste="nota-pendente">
      <span className="etiqueta">{CATEGORIAS_NOTA[n.tipo] ?? "Nota"}</span> {n.tipo === "oportunidade" ? <strong>🎯 {n.produto}</strong> : n.texto}
      {n.tipo === "oportunidade" && n.texto !== n.produto && <> · {n.texto}</>}
      <br /><span className="suave pequeno">será gravada ao abrir a OS · </span>
      <button type="button" className="link pequeno" onClick={() => remover(n)}>remover</button>
    </li>
  );

  return (
    <>
      <section className="bloco-perfil" data-teste="perfil-cliente">
        <h2>Perfil do cliente {perfil.length > 0 && <span className="suave pequeno">({perfil.length})</span>}</h2>
        <p className="suave pequeno" style={{ margin: "0 0 6px" }}>Características do cliente. Acrescente algo a cada visita: o que ele gosta, a profissão, o tipo de obra.</p>
        <input type="hidden" name="perfil_json" form={form} value={JSON.stringify(lista)} />
        <div className="anotar-perfil" data-teste="perfil-novo">
          <div className="opcoes opcoes-pequenas" role="radiogroup" aria-label="Tipo da anotação">
            {TIPOS_NOTA.map((t) => (
              <label key={t} className={`nota-${t}`}>
                <input type="radio" name="perfil_tipo_novo" value={t} checked={tipo === t} onChange={() => setTipo(t)} /> {CATEGORIAS_NOTA[t]}
              </label>
            ))}
          </div>
          {tipo === "oportunidade" && (
            <input aria-label="Produto de interesse" maxLength={200} value={produto} onChange={(e) => setProduto(e.target.value)}
              placeholder="Produto que ele quer comprar. Ex.: martelete Makita HR2470" autoComplete="off" name="perfil_produto_novo" />
          )}
          <div className="linha-anotar">
            <textarea aria-label="Anotação" rows={3} maxLength={1000} value={texto} onChange={(e) => setTexto(e.target.value)} name="perfil_texto_novo"
              placeholder={tipo === "oportunidade" ? "Detalhe (opcional). Ex.: vai comprar mês que vem" : "Ex.: gosta de Makita, usa bateria, é serralheiro, faz obras"} />
            <button type="button" className="secundario" onClick={salvar} data-teste="salvar-perfil-novo">Salvar no perfil</button>
          </div>
          {erro && <p className="mensagem erro pequeno" role="alert">{erro}</p>}
        </div>
        {perfil.length === 0 ? <p className="suave pequeno">Nada anotado ainda.</p> : <ul className="lista-perfil">{perfil.map(item)}</ul>}
      </section>
      <section className="bloco-oportunidades" data-teste="oportunidades">
        <h2>Oportunidades de venda {oportunidades.length > 0 && <span className="contador">{oportunidades.length}</span>}</h2>
        {oportunidades.length === 0
          ? <p className="suave pequeno">Nenhuma em aberto. Para anotar, marque &quot;Oportunidade&quot; no perfil acima.</p>
          : <ul className="lista-perfil">{oportunidades.map(item)}</ul>}
      </section>
    </>
  );
}
