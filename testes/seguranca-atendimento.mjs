// Teste automático de segurança e regras do pedaço 3 (atendimento, taxa e fotos).
// Confere pela chave PÚBLICA (como o navegador) os critérios CA-08 a CA-11,
// CA-13 e CA-35 e as proteções do banco e do armazenamento de fotos.
// Cria contas e dados fictícios. Só roda no banco local.
// Antes de rodar: testes/limpar-clientes-local.sh (base de clientes vazia).
//
// Uso: node --env-file=.env.local testes/seguranca-atendimento.mjs

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publica = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const secreta = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !publica || !secreta) { console.error("Faltam variáveis do Supabase."); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url)) { console.error("Recusado: só no banco local."); process.exit(2); }

const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secreta, opcoes);
const novo = () => createClient(url, publica, opcoes);
let falhas = 0;
const conferir = (ok, texto) => { console.log(`${ok ? "OK   " : "FALHA"} ${texto}`); if (!ok) falhas++; };

const sufixo = Date.now();
const contas = [];
async function conta(perfil) {
  const email = `${perfil}.atd.${sufixo}.${contas.length}@exemplo.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: "Teste-12345", email_confirm: true, app_metadata: { perfil }, user_metadata: { nome: `Teste ${perfil}` },
  });
  if (error) throw error;
  contas.push(data.user.id);
  await admin.from("usuarios").update({ perfil }).eq("id", data.user.id);
  const c = novo();
  await c.auth.signInWithPassword({ email, password: "Teste-12345" });
  return { id: data.user.id, c };
}

// JPEG mínimo válido (1x1), dado fictício.
const JPG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

const cel = `9297${String(sufixo).slice(-7)}`;
try {
  const anonimo = novo();
  const vend = await conta("vendedor");
  const outro = await conta("vendedor");

  const cli = (await vend.c.rpc("criar_cliente", { p: { nome: "Cliente Atendimento Teste", celular: cel } })).data;
  const maq = (await vend.c.from("maquinas").insert({
    cliente_id: cli.id, marca: "Bosch", modelo: "GSB 13 RE", tipo: "Furadeira", numero_serie: `ATD-${sufixo}`, tensao: "127V",
  }).select("id").single()).data;

  // Começo
  const i1 = await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id });
  conferir(!i1.error && Boolean(i1.data), "vendedor começa um atendimento (rascunho)");
  const os = i1.data;
  const a1 = await anonimo.from("ordens_servico").select("id");
  conferir((a1.data ?? []).length === 0, "sem login não lê atendimentos");
  const a2 = await anonimo.rpc("iniciar_atendimento", { p_maquina: maq.id });
  conferir(Boolean(a2.error), "sem login não começa atendimento");

  // CA-08: taxa
  const taxa = async (valor) => (await vend.c.from("ordens_servico").update({ valor_servico: valor }).eq("id", os).select("taxa_analise").single()).data?.taxa_analise;
  conferir(Number(await taxa(95)) === 70, "serviço R$ 95,00 → taxa R$ 70,00 (CA-08)");
  conferir(Number(await taxa(100)) === 70, "serviço R$ 100,00 → taxa R$ 70,00 (CA-08)");
  conferir(Number(await taxa(150)) === 105, "serviço R$ 150,00 → taxa R$ 105,00 (CA-08)");

  // Campos protegidos
  const p1 = await vend.c.from("ordens_servico").update({ taxa_analise: 0 }).eq("id", os).select();
  conferir(Boolean(p1.error), "ninguém grava a taxa à mão");
  const p2 = await vend.c.from("ordens_servico").update({ situacao: "aguardando_bling" }).eq("id", os).select();
  conferir(Boolean(p2.error), "ninguém muda a situação à mão");
  const p3 = await vend.c.from("ordens_servico").update({ ciencia_em: new Date().toISOString() }).eq("id", os).select();
  conferir(Boolean(p3.error), "ninguém grava a ciência à mão");
  const p4 = await vend.c.from("ordens_servico").delete().eq("id", os).select();
  conferir(Boolean(p4.error) || (p4.data ?? []).length === 0, "ninguém apaga atendimento");

  // Preenche o obrigatório (menos a ciência)
  await vend.c.from("ordens_servico").update({
    defeito_relatado: "não liga", condicao: ["Sem avarias aparentes"], acessorios: [{ item: "punho" }],
  }).eq("id", os);

  // CA-09: ciência
  const c1 = await vend.c.rpc("abrir_os", { p_ordem: os });
  conferir(c1.error?.message?.includes("aviso da taxa"), "sem o aviso da taxa registrado, o banco não abre a OS (CA-09)");
  const c2 = await vend.c.rpc("registrar_ciencia", { p_ordem: os });
  const ev = await vend.c.from("eventos").select("dados, usuario_id, criado_em").eq("ordem_id", os).eq("tipo", "ciencia_taxa").single();
  conferir(!c2.error && Number(ev.data?.dados?.valor) === 105 && ev.data?.usuario_id === vend.id && Boolean(ev.data?.criado_em),
    "ciência grava valor, data, hora e atendente (CA-09)");
  await taxa(200);
  const c3 = (await vend.c.from("ordens_servico").select("ciencia_em").eq("id", os).single()).data;
  conferir(c3.ciencia_em === null, "se o valor muda, a ciência cai e precisa ser refeita");
  await vend.c.rpc("registrar_ciencia", { p_ordem: os });

  // CA-13: fotos (antes de abrir), pela câmera e por arquivo
  const caminho1 = `os/${os}/${sufixo}-1.jpg`;
  const up1 = await vend.c.storage.from("fotos-os").upload(caminho1, JPG, { contentType: "image/jpeg" });
  const f1 = await vend.c.rpc("registrar_foto", { p_ordem: os, p_caminho: caminho1, p_origem: "camera", p_categoria: "acessorios" });
  const caminho2 = `os/${os}/${sufixo}-2.jpg`;
  await vend.c.storage.from("fotos-os").upload(caminho2, JPG, { contentType: "image/jpeg" });
  const f2 = await vend.c.rpc("registrar_foto", { p_ordem: os, p_caminho: caminho2, p_origem: "upload", p_categoria: "maquina" });
  const fotos = (await outro.c.from("fotos").select("*").eq("ordem_id", os)).data ?? [];
  conferir(!up1.error && !f1.error && !f2.error && fotos.length === 2 && fotos.every((f) => f.da_entrada && f.criado_por === vend.id),
    "foto da câmera e por arquivo ficam ligadas à OS com autor e hora (CA-13)");
  const anonFoto = await anonimo.storage.from("fotos-os").upload(`os/${os}/intruso.jpg`, JPG, { contentType: "image/jpeg" });
  conferir(Boolean(anonFoto.error), "sem login não envia foto");
  const anonLe = await anonimo.storage.from("fotos-os").download(caminho1);
  conferir(Boolean(anonLe.error), "sem login não vê foto");
  const alheia = await outro.c.rpc("registrar_foto", { p_ordem: os, p_caminho: caminho1, p_origem: "upload", p_categoria: "outra" });
  conferir(Boolean(alheia.error), "não dá para registrar como sua a foto enviada por outra pessoa");
  const foraDaOs = await vend.c.storage.from("fotos-os").upload(`os/${crypto.randomUUID()}/x.jpg`, JPG, { contentType: "image/jpeg" });
  conferir(Boolean(foraDaOs.error), "foto só entra na pasta de uma OS que existe");

  // CA-35: imutável
  const t1 = await vend.c.storage.from("fotos-os").upload(caminho1, JPG, { contentType: "image/jpeg", upsert: true });
  conferir(Boolean(t1.error), "ninguém troca uma foto (CA-35)");
  await vend.c.storage.from("fotos-os").remove([caminho1]);
  const aindaLa = await vend.c.storage.from("fotos-os").download(caminho1);
  conferir(!aindaLa.error, "ninguém apaga a foto do armazenamento (CA-35)");
  const t2 = await vend.c.from("fotos").delete().eq("ordem_id", os).select();
  const t3 = await vend.c.from("fotos").update({ categoria: "outra" }).eq("ordem_id", os).select();
  const t4 = await admin.from("fotos").delete().eq("ordem_id", os);
  conferir((Boolean(t2.error) || (t2.data ?? []).length === 0) && (Boolean(t3.error) || (t3.data ?? []).length === 0) && Boolean(t4.error),
    "o registro da foto não se apaga nem se altera, nem com a chave secreta (CA-35)");

  // Abre
  const ab = await vend.c.rpc("abrir_os", { p_ordem: os });
  const depois = (await vend.c.from("ordens_servico").select("situacao, aberta_por, bling_os_id").eq("id", os).single()).data;
  conferir(!ab.error && depois.situacao === "aguardando_bling" && depois.aberta_por === vend.id && depois.bling_os_id === null,
    "com tudo preenchido, a OS abre e fica aguardando o Bling");
  const fechada = await vend.c.from("ordens_servico").update({ defeito_relatado: "mudou" }).eq("id", os).select();
  conferir(Boolean(fechada.error) || (fechada.data ?? []).length === 0, "OS aberta não se altera por aqui");
  const caminho3 = `os/${os}/${sufixo}-3.jpg`;
  await outro.c.storage.from("fotos-os").upload(caminho3, JPG, { contentType: "image/jpeg" });
  await outro.c.rpc("registrar_foto", { p_ordem: os, p_caminho: caminho3, p_origem: "upload", p_categoria: "avaria" });
  const f3 = (await vend.c.from("fotos").select("da_entrada, criado_por").eq("caminho", caminho3).single()).data;
  conferir(f3?.da_entrada === false && f3?.criado_por === outro.id, "foto depois da abertura fica como \"adicionada depois\", com autor (CA-35)");

  // CA-10: dispensa
  const os2 = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  await vend.c.from("ordens_servico").update({ valor_servico: 95 }).eq("id", os2);
  const d1 = await vend.c.rpc("dispensar_taxa", { p_ordem: os2, p_motivo: "" });
  conferir(d1.error?.message?.includes("MOTIVO_OBRIGATORIO"), "sem motivo não dispensa a taxa (CA-10)");
  const d2 = await vend.c.rpc("dispensar_taxa", { p_ordem: os2, p_motivo: "cliente antigo" });
  const evd = (await vend.c.from("eventos").select("dados, usuario_id").eq("ordem_id", os2).eq("tipo", "taxa_dispensada").single()).data;
  conferir(!d2.error && evd?.usuario_id === vend.id && evd?.dados?.motivo === "cliente antigo", "dispensa grava quem dispensou e o motivo (CA-10)");

  // CA-11: desistência
  const os3 = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  await vend.c.from("ordens_servico").update({ valor_servico: 120 }).eq("id", os3);
  const ds = await vend.c.rpc("registrar_desistencia", { p_ordem: os3, p_motivo: "achou caro" });
  const r3 = (await vend.c.from("ordens_servico").select("situacao, bling_os_id, bling_numero").eq("id", os3).single()).data;
  conferir(!ds.error && r3.situacao === "desistiu_na_entrada" && r3.bling_os_id === null && r3.bling_numero === null,
    "cliente que não aceita: \"desistiu na entrada\", sem OS no Bling (CA-11)");
  const ab3 = await vend.c.rpc("abrir_os", { p_ordem: os3 });
  conferir(Boolean(ab3.error), "atendimento desistido não pode ser aberto depois");

  // Gestor 21/12/2026 (substitui REC-05): garantia em análise; a taxa é sempre informada
  const os4 = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  const r4 = (await vend.c.from("ordens_servico").update({
    tipo_atendimento: "retorno", os_anterior_numero: "1234", retorno_dentro_prazo: true, mau_uso: false, valor_servico: 150,
  }).eq("id", os4).select("taxa_analise").single()).data;
  conferir(Number(r4.taxa_analise) === 105, "retorno no prazo sem mau uso visível: taxa informada (garantia em análise)");
  const r5 = (await vend.c.from("ordens_servico").update({ mau_uso: true }).eq("id", os4).select("taxa_analise").single()).data;
  conferir(Number(r5.taxa_analise) === 105, "retorno com mau uso visível calcula a taxa normal");

  // Garantia de fabricante sem nota fiscal não abre (decisão 1C)
  const os5 = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  await vend.c.from("ordens_servico").update({
    tipo_atendimento: "garantia_fabricante", garantia_fabricante: "bosch", garantia_linha: "profissional",
    garantia_data_compra: "2026-06-01", valor_servico: 95, defeito_relatado: "não liga", condicao: ["Sem avarias aparentes"], acessorios_nenhum: true,
  }).eq("id", os5);
  await vend.c.rpc("registrar_ciencia", { p_ordem: os5 });
  const g1 = await vend.c.rpc("abrir_os", { p_ordem: os5 });
  conferir(g1.error?.message?.includes("nota fiscal"), "garantia de fabricante sem foto da nota fiscal não abre");

  // Descartar rascunho (gestor, 07/12): nada é apagado
  const x1 = await vend.c.rpc("descartar_rascunho", { p_ordem: os });
  conferir(Boolean(x1.error), "OS já aberta não pode ser descartada");
  const osDesc = (await vend.c.rpc("iniciar_atendimento", { p_maquina: maq.id })).data;
  const x2 = await anonimo.rpc("descartar_rascunho", { p_ordem: osDesc });
  conferir(Boolean(x2.error), "sem login não descarta rascunho");
  const x3 = await vend.c.rpc("descartar_rascunho", { p_ordem: osDesc });
  const desc = (await admin.from("ordens_servico").select("situacao, descartado_por").eq("id", osDesc).single()).data;
  const evx = (await admin.from("eventos").select("usuario_id").eq("ordem_id", osDesc).eq("tipo", "rascunho_descartado").maybeSingle()).data;
  conferir(!x3.error && desc?.situacao === "descartado" && desc?.descartado_por === vend.id && evx?.usuario_id === vend.id,
    "rascunho descartado fica guardado como \"descartado\", com quem e quando");
  const x4 = await vend.c.from("ordens_servico").update({ defeito_relatado: "mudou" }).eq("id", osDesc).select("id");
  conferir(Boolean(x4.error) || (x4.data ?? []).length === 0, "rascunho descartado não se altera mais");

  // Usuário desativado perde acesso
  await admin.from("usuarios").update({ ativo: false }).eq("id", outro.id);
  const inat = await outro.c.from("ordens_servico").select("id");
  const inatFoto = await outro.c.storage.from("fotos-os").download(caminho2);
  conferir((inat.data ?? []).length === 0 && Boolean(inatFoto.error), "usuário desativado não vê atendimentos nem fotos");
} catch (e) {
  console.error("Erro inesperado:", e?.message ?? e);
  falhas++;
} finally {
  for (const id of contas) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      await admin.from("usuarios").update({ ativo: false }).eq("id", id);
      await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });
    }
  }
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
