import { notFound, redirect } from "next/navigation";

// Endereço antigo do atendimento: agora tudo fica na tela de trabalho (/?os=<id>).
export default async function Atendimento({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { ok, erro } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const extra = ok ? `&ok=${encodeURIComponent(ok)}` : erro ? `&erro=${encodeURIComponent(erro)}` : "";
  redirect(`/?os=${id}${extra}`);
}
