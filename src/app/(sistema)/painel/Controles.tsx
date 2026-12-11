"use client";

import { useRouter } from "next/navigation";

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
