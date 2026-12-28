// PrintNode simulado para os testes de tela (nada é impresso de verdade).
// Uso: node testes/printnode-simulado.mjs [porta]   (padrão 4011)
// GET /_controle?pc=connected|disconnected&fim=done|error  muda o comportamento.
// GET /_trabalhos devolve os trabalhos recebidos (com o conteúdo decodificado).
import http from "node:http";

const porta = Number(process.argv[2] || 4011);
let pc = "connected";
let fim = "done";
const trabalhos = [];

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const json = (s, d) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (url.pathname === "/_controle") { pc = url.searchParams.get("pc") || pc; fim = url.searchParams.get("fim") || fim; return json(200, { pc, fim }); }
  if (url.pathname === "/_trabalhos") return json(200, trabalhos);
  if (req.headers.authorization !== `Basic ${Buffer.from("chave-de-teste:").toString("base64")}`) return json(401, { message: "sem chave" });
  let m;
  if ((m = /^\/printers\/(\d+)$/.exec(url.pathname))) return json(200, [{ id: Number(m[1]), name: m[1] === "76071879" ? "MP-4200 TH" : "Argox OS-214 plus", state: "online", computer: { id: 1, name: "BALCAO", state: pc } }]);
  if (url.pathname === "/printjobs" && req.method === "POST") {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => {
      const d = JSON.parse(corpo);
      const id = 9000000 + trabalhos.length + 1;
      trabalhos.push({ id, ...d, texto: Buffer.from(d.content, "base64").toString("latin1"), consultas: 0, fim });
      json(201, id);
    });
    return;
  }
  if ((m = /^\/printjobs\/(\d+)$/.exec(url.pathname))) {
    const t = trabalhos.find((x) => x.id === Number(m[1]));
    if (!t) return json(200, []);
    t.consultas += 1;
    return json(200, [{ id: t.id, state: t.consultas < 2 ? "sent_to_client" : t.fim }]);
  }
  json(404, { message: "não existe" });
}).listen(porta, () => console.log(`PrintNode simulado em http://127.0.0.1:${porta}`));
