"use client";

import { useRef, useState } from "react";

type Endereco = {
  cep?: string;
  endereco?: string;
  endereco_numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
};

/**
 * Endereço em partes, todos opcionais. Ao completar o CEP, rua, bairro,
 * cidade e UF vêm sozinhos (ViaCEP). Trocou o CEP: esses quatro campos são
 * substituídos pelos do CEP novo (gestor, 08/12); número e complemento ficam.
 * Se a consulta falhar, nada é apagado. Só o CEP sai do sistema nessa consulta.
 */
export default function CamposEndereco({ v }: { v: Endereco }) {
  const rua = useRef<HTMLInputElement>(null);
  const bairro = useRef<HTMLInputElement>(null);
  const cidade = useRef<HTMLInputElement>(null);
  const uf = useRef<HTMLInputElement>(null);
  const numero = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState("");
  // CEP já gravado não é consultado de novo (não troca o que está salvo).
  const ultimo = useRef((v.cep ?? "").replace(/\D/g, ""));

  async function buscarCep(valor: string) {
    const cep = valor.replace(/\D/g, "");
    if (cep.length !== 8 || cep === ultimo.current) return;
    ultimo.current = cep;
    setAviso("Buscando o CEP…");
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(6000) });
      const d = r.ok ? await r.json() : null;
      if (ultimo.current !== cep) return; // já digitaram outro CEP
      if (!d || d.erro) { setAviso("CEP não encontrado. Preencha o endereço à mão."); return; }
      const preencher = (campo: HTMLInputElement | null, texto: unknown) => {
        if (campo) campo.value = typeof texto === "string" ? texto : "";
      };
      preencher(rua.current, d.logradouro);
      preencher(bairro.current, d.bairro);
      preencher(cidade.current, d.localidade);
      preencher(uf.current, d.uf);
      setAviso("");
      numero.current?.focus();
    } catch {
      ultimo.current = "";
      setAviso("Não deu para buscar o CEP agora. Preencha o endereço à mão.");
    }
  }

  return (
    <div className="campos-endereco" data-teste="campos-endereco">
      <div className="e-cep">
        <label htmlFor="cep">CEP</label>
        <input id="cep" name="cep" inputMode="numeric" maxLength={9} defaultValue={v.cep} autoComplete="off"
          placeholder="69000-000" onChange={(e) => buscarCep(e.target.value)} onBlur={(e) => buscarCep(e.target.value)} />
      </div>
      <div className="e-rua">
        <label htmlFor="endereco">Rua / avenida</label>
        <input id="endereco" name="endereco" ref={rua} maxLength={300} defaultValue={v.endereco} autoComplete="off" />
      </div>
      <div className="e-numero">
        <label htmlFor="endereco_numero">Número</label>
        <input id="endereco_numero" name="endereco_numero" ref={numero} maxLength={20} defaultValue={v.endereco_numero} autoComplete="off" />
      </div>
      <div className="e-complemento">
        <label htmlFor="complemento">Complemento</label>
        <input id="complemento" name="complemento" maxLength={100} defaultValue={v.complemento} autoComplete="off" placeholder="Apto, bloco, sala…" />
      </div>
      <div className="e-bairro">
        <label htmlFor="bairro">Bairro</label>
        <input id="bairro" name="bairro" ref={bairro} maxLength={100} defaultValue={v.bairro} autoComplete="off" />
      </div>
      <div className="e-cidade">
        <label htmlFor="cidade">Cidade</label>
        <input id="cidade" name="cidade" ref={cidade} maxLength={100} defaultValue={v.cidade} autoComplete="off" />
      </div>
      <div className="e-uf">
        <label htmlFor="uf">UF</label>
        <input id="uf" name="uf" ref={uf} maxLength={2} defaultValue={v.uf} autoComplete="off" style={{ textTransform: "uppercase" }} />
      </div>
      {aviso && <p className="suave pequeno e-aviso" role="status">{aviso}</p>}
    </div>
  );
}
