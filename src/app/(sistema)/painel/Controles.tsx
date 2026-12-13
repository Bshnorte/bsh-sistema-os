"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Lista suspensa que já filtra ao escolher (envia o formulário dos filtros). */
export function AutoSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      onChange={(e) => {
        const f = e.currentTarget.form;
        if (f) f.requestSubmit();
      }}
    />
  );
}

/**
 * Campo de texto dos filtros: apagar o texto já vale como filtro novo
 * (envia na hora); ao sair do campo ou apertar Enter com texto mudado, também envia.
 */
export function AutoTexto(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      onInput={(e) => {
        const c = e.currentTarget;
        if (c.value.trim() === "" && c.defaultValue.trim() !== "") c.form?.requestSubmit();
      }}
      onBlur={(e) => {
        const c = e.currentTarget;
        if (c.value.trim() !== c.defaultValue.trim()) c.form?.requestSubmit();
      }}
    />
  );
}

/** Escolher uma visão salva abre o painel com os filtros dela. */
export function EscolhaVisao({ visoes, atual }: { visoes: { id: string; nome: string; filtros: string }[]; atual: string }) {
  const router = useRouter();
  return (
    <select
      aria-label="Visões salvas"
      value={visoes.find((v) => v.filtros === atual)?.id ?? ""}
      onChange={(e) => {
        const v = visoes.find((x) => x.id === e.target.value);
        router.push(v ? `/painel?${v.filtros}` : "/painel");
      }}
      data-teste="visoes"
    >
      <option value="">⭐ Visões salvas{visoes.length ? ` (${visoes.length})` : ""}…</option>
      {visoes.map((v) => (
        <option key={v.id} value={v.id}>{v.nome}</option>
      ))}
    </select>
  );
}

/**
 * Aviso "Atualizando…" enquanto um filtro, cartão ou ordem está sendo aplicado.
 * Some sozinho quando a lista nova chega (a busca da página muda).
 */
export function Atualizando() {
  const busca = useSearchParams().toString();
  const [pendente, setPendente] = useState<string | null>(null);
  useEffect(() => {
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const ligar = () => { setPendente(busca); clearTimeout(relogio); relogio = setTimeout(() => setPendente(null), 15000); };
    const marcar = (e: Event) => {
      const alvo = e.target as HTMLElement | null;
      if (e.type === "submit" && (alvo as HTMLFormElement | null)?.id === "filtros") ligar();
      if (e.type === "click") {
        const a = alvo?.closest?.("a[href^='/painel']") as HTMLAnchorElement | null;
        if (a && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).metaKey && a.href !== location.href) ligar();
      }
    };
    document.addEventListener("submit", marcar, true);
    document.addEventListener("click", marcar, true);
    return () => {
      document.removeEventListener("submit", marcar, true);
      document.removeEventListener("click", marcar, true);
      clearTimeout(relogio);
    };
  }, [busca]);
  if (pendente === null || pendente !== busca) return null;
  return <div className="atualizando-painel" role="status" data-teste="atualizando">Atualizando a lista…</div>;
}

