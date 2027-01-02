// Salvar primeiro: as leituras automáticas esperam quem está salvando, e cada "Bling ocupado" fica anotado.
// Usa o código real de src/lib com um banco e um Bling de mentira em 127.0.0.1. Dados FICTÍCIOS. Leva ~35 s.
// Uso: npm run teste:salvar-primeiro
import http from "node:http";
import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";

const SEGREDO = "segredo-teste";
const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", SEGREDO, "bsh-sistema-os", "credenciais-bling-v1", 32)), iv);
const corpoC = Buffer.concat([c.update(JSON.stringify({ access_token: "a", refresh_token: "r" }), "utf8"), c.final()]);
const cifrado = ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), corpoC.toString("base64")].join(".");

let ate: string | null = null, semTabela = false, lotado = false;
const ocupados: { metodo: string; caminho: string }[] = [], pedidos: number[] = [], locais: number[] = [];
const servir = (f: (m: string, u: URL, corpo: string) => [number, unknown]) => new Promise<string>((ok) => {
  const s = http.createServer((q, r) => { let b = ""; q.on("data", (x) => (b += x)).on("end", () => { const [st, j] = f(q.method!, new URL(q.url!, "http://x"), b); r.writeHead(st, { "content-type": "application/json" }).end(JSON.stringify(j)); }); });
  s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as { port: number }).port}`)); s.unref();
});
const banco = await servir((m, u, b) => {
  const t = u.pathname.replace("/rest/v1/", "");
  if (t === "credenciais_integracao") return [200, [{ dados_cifrados: cifrado, expira_em: new Date(Date.now() + 36e5).toISOString(), versao: 1 }]];
  if (t === "salvar_prioridade") {
    if (semTabela) return [404, { code: "PGRST205", message: "sem tabela" }];
    if (m === "PATCH") { const so = u.searchParams.get("ate"); if (!so || so === `eq.${ate}`) ate = JSON.parse(b).ate; return [200, []]; }
    return [200, [{ ate }]];
  }
  if (t === "bling_ocupado") { ocupados.push(JSON.parse(b)); return [201, []]; }
  if (t === "estoque_fotos") return [200, [{ dia: "2999-01-01", produtos: 1 }]];
  if (t === "estoque_pecas") return [200, [1, 2, 3, 4, 5].map((produto_id) => ({ produto_id }))];
  if (t === "rpc/gravar_locais_estoque") { locais.push(JSON.parse(b).p_itens[0].id); return [200, 1]; }
  return [404, { message: t }];
});
const bling = await servir((_m, u) => { pedidos.push(Date.now()); return lotado ? [429, {}] : [200, { data: { id: 1, estoque: { localizacao: "A1" }, caminho: u.pathname } }]; });
Object.assign(process.env, { BLING_API_SIMULADO_LOCAL: bling, BLING_CLIENT_ID: "id-teste", BLING_CLIENT_SECRET: SEGREDO, NEXT_PUBLIC_SUPABASE_URL: banco, SUPABASE_SECRET_KEY: "x" });

const { blingGet, blingEscrever } = await import("../src/lib/bling.ts");
const { salvarPrimeiro, esperarQuemSalva, pausaDaRotina } = await import("../src/lib/bling-prioridade.ts");
const { rodadaDoEstoque } = await import("../src/lib/otimizacao-estoque-servidor.ts");
let falhas = 0;
const confere = (nome: string, ok: boolean, obs: unknown = "") => { console.log(ok ? "ok   " : "FALHA", nome, ok ? "" : obs); if (!ok) falhas++; };
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tempo = async (f: () => Promise<unknown>) => { const t = Date.now(); await f(); return Date.now() - t; };

confere("ninguém salvando: não espera", (await tempo(esperarQuemSalva)) < 500);
let fim = 0;
const salvando = salvarPrimeiro(async () => { await dormir(2500); fim = Date.now(); return 7; });
await dormir(200);
await pausaDaRotina();
confere("a leitura só segue depois de salvar", fim > 0, { fim });
confere("devolve o resultado da gravação", (await salvando) === 7);
confere("a marca sai ao terminar", ate === null, ate);
await salvarPrimeiro(async () => { throw new Error("x"); }).catch(() => 0);
confere("a marca sai também quando dá erro", ate === null, ate);
await salvarPrimeiro(async () => { ate = "2999-01-01T00:00:00.000Z"; });
confere("não tira a marca de outra pessoa", ate !== null);

// Alguém salvando sem parar: a espera tem teto. Junto, o Bling lotado (4 tentativas, ~20 s).
lotado = true;
const erros: string[] = [];
const [espera] = await Promise.all([
  tempo(esperarQuemSalva),
  blingGet("/contatos", { telefone: "92999990000" }).catch((e) => erros.push(e.codigo)),
  blingEscrever("POST", "/ordens/servico", {}).catch((e) => erros.push(e.codigo)),
]);
confere("a espera para em ~20 s", espera >= 19_000 && espera < 23_000, espera);
confere("as duas chamadas dizem LIMITE", erros.join() === "LIMITE,LIMITE", erros);
confere("as duas ficam anotadas", ocupados.map((o) => `${o.metodo} ${o.caminho}`).sort().join() === "GET /contatos,POST /ordens/servico", ocupados);
confere("sem celular no registro", !JSON.stringify(ocupados).includes("99999"));

lotado = false; ate = null; pedidos.length = 0;
await rodadaDoEstoque();
confere("os locais vão um por vez, ~1 por segundo", locais.join() === "1,2,3,4,5" && pedidos.every((p, i) => !i || p - pedidos[i - 1] >= 950), { locais, pedidos });
semTabela = true;
confere("sem o SQL: salva e não espera", (await salvarPrimeiro(async () => 1)) === 1 && (await tempo(esperarQuemSalva)) < 500);
console.log(falhas ? `${falhas} falha(s)` : "tudo certo");
process.exit(falhas ? 1 : 0);
