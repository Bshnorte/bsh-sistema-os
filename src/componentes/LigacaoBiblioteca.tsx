"use client";

import { useEffect, useRef, useState } from "react";
import BibliotecaTecnica, { type Achado } from "./BibliotecaTecnica";
import { procurarNaBiblioteca } from "@/app/(sistema)/biblioteca/acoes";

/** Máquina que está na tela de entrada agora (escolhida com um toque ou digitada). */
export function maquinaDaTela(): { modelo: string; tensao: string; codigo: string; id?: string; versao?: string } {
  const v = (sel: string) => (document.querySelector<HTMLInputElement>(sel)?.value ?? "").trim();
  const escolhida = document.querySelector<HTMLInputElement>('input[name="maquina_id"]:checked');
  if (escolhida && escolhida.value !== "nova") {
    return {
      modelo: escolhida.dataset.modelo ?? "", tensao: escolhida.dataset.tensao ?? "", codigo: escolhida.dataset.codigo ?? "",
      id: escolhida.value, versao: escolhida.dataset.versao ?? "",
    };
  }
  return { modelo: v('input[name="modelo"]'), tensao: v('input[name="tensao"]:checked'), codigo: v('input[name="codigo_produto"]') };
}

/**
 * Na entrada: assim que o atendente diz qual é a máquina (modelo + tensão,
 * ou o código da plaqueta), liga sozinha à biblioteca técnica daquela versão.
 * Não grava nada: só mostra o botão. Sem versão, avisa e não atrapalha.
 */
export default function LigacaoBiblioteca() {
  const [achado, setAchado] = useState<Achado | null>(null);
  const [buscando, setBuscando] = useState(false);
  const ultima = useRef("");

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    let vivo = true;
    const conferir = () => {
      clearTimeout(espera);
      espera = setTimeout(async () => {
        const m = maquinaDaTela();
        const chave = JSON.stringify(m);
        if (chave === ultima.current) return;
        ultima.current = chave;
        if (m.modelo.replace(/\W/g, "").length < 3 && m.codigo.replace(/\W/g, "").length < 4) {
          setAchado(null);
          return;
        }
        setBuscando(true);
        try {
          const r = await procurarNaBiblioteca({ modelo: m.modelo, tensao: m.tensao, codigo: m.codigo });
          // Máquina que já existe: a troca de versão fica gravada nela.
          if (vivo && ultima.current === chave) setAchado({ ...r, maquinaId: m.id ?? null, escolhida: m.versao || null });
        } catch {
          if (vivo) setAchado(null);
        } finally {
          if (vivo) setBuscando(false);
        }
      }, 450);
    };
    conferir();
    document.addEventListener("input", conferir);
    document.addEventListener("change", conferir);
    // Escolher no catálogo / trocar máquina muda campos sem digitar.
    const eventos = ["bsh:servico-da-maquina", "bsh:marca-da-maquina"];
    eventos.forEach((e) => window.addEventListener(e, conferir));
    const relogio = setInterval(conferir, 2000);
    return () => {
      vivo = false;
      clearTimeout(espera);
      clearInterval(relogio);
      document.removeEventListener("input", conferir);
      document.removeEventListener("change", conferir);
      eventos.forEach((e) => window.removeEventListener(e, conferir));
    };
  }, []);

  return <BibliotecaTecnica achado={achado} buscando={buscando} />;
}
