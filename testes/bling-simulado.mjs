// Bling SIMULADO para testes locais (dados fictícios). Só responde em
// 127.0.0.1. Rode com BLING_API_SIMULADO_LOCAL=http://127.0.0.1:3999 no
// next start e BLING_CLIENT_ID=id-teste / BLING_CLIENT_SECRET=segredo-teste.
//
// Uso: node testes/bling-simulado.mjs [porta]
import http from "node:http";

const porta = Number(process.argv[2] || 3999);
const BASIC = "Basic " + Buffer.from("id-teste:segredo-teste").toString("base64");
let tokens = { access: "acesso-1", refresh: "renova-1", n: 1 };
let pedidos = 0;
const ESCRITAS = [];
let semEscopo = false;
let semEscopoContatos = false;
// Estoque (26/12/2026): "alerta" = aviso que a troca de situação devolve; "falha" = status com que POST /estoques responde.
// Contas a pagar (28/12/2026): começam vazias; o teste põe as dele em /__teste/contas, com { falha } para o erro.
let CONTAS = [], falhaContas = 0;
// Quedas na gravação da OS (01/01/2027): "antes" = não grava e corta; "depois" = grava e corta; "fora" = erro 500 em tudo.
let queda = { modo: "", vezes: 0 };
let alerta = "", falhaEstoque = 0;
// Tela de OS do Bling (02/01/2027), para o robô do estoque: "login" = pede senha; "cai" = grava e a resposta não chega; "fora" = a página não abre.
let tela = { modo: "", cliques: 0 };

// A lista de OS do Bling com as mesmas classes, títulos e textos da tela real, lida em 01/01/2027 (só o que o robô usa).
const TELA_OS = `<!doctype html><meta charset="utf-8"><title>Ordens de serviço - Bling</title>
<div class="clear-all" id="filtro"><span>Situação: Em aberto</span> <a class="clr action-link">Limpar</a></div>
<input id="pesquisa-mini" class="search-input-action" placeholder="Pesquisar por nome, e-mail, CEP, CPF/CNPJ ou n° da ordem">
<table><tbody id="corpo"></tbody></table><div id="janela"></div>
<script>
let aberto = true; const $ = (s, p = document) => p.querySelector(s);
const ajax = (c, b) => fetch(c, b && { method: "POST", body: JSON.stringify(b) }).then((r) => r.json());
const fechar = () => { $("#janela").innerHTML = ""; };
async function listar() {
  const n = $("#pesquisa-mini").value.trim(), l = await ajax("/__tela/lista?n=" + n + (aberto ? "&aberto=1" : ""));
  $("#corpo").innerHTML = (aberto && n ? [] : l).map((o) => '<tr class="linhaItem" id="' + o.id + '"><td><input type="checkbox"></td><td><span class="visible-xs table-label" style="display:none">Número:</span><span>' + o.numero + '</span></td><td><span class="marcadores"><span class="fas fa-circle" title="' + o.situacao + '"></span>' + (o.lancado ? '<span class="bli bling-e-darkblue" title="Estoque lançado">E</span>' : '') + '</span></td><td class="context-menu-item"><div class="btn-group"><button class="btn-invisible dropdown-toggle">⋮</button><ul class="dropdown-menu" hidden><li><a>Lançar contas</a></li><li><a>' + (o.lancado ? "Estornar" : "Lançar") + ' estoque</a></li><li><a>Gerar nota fiscal</a></li></ul></div></td></tr>').join("");
}
$("#filtro a").onclick = () => { aberto = false; $("#filtro").remove(); listar(); };
$("#pesquisa-mini").onkeydown = (e) => { if (e.key === "Enter") listar(); };
$("#corpo").onclick = (e) => {
  const tr = e.target.closest("tr"), id = Number(tr.id);
  if (e.target.closest("button")) $("ul", tr).hidden = false;
  if (e.target.tagName !== "A") return;
  $("ul", tr).hidden = true;
  const ir = async (sinal) => { fechar(); const r = await ajax("/__tela/estoque", { id, sinal }); if (r.erro) $("#janela").innerHTML = '<div class="ui-dialog"><h3>Erro</h3><p>' + r.erro + '</p><button>Ok</button></div>'; else listar(); };
  if (e.target.textContent === "Estornar estoque") return ir(1);
  if (e.target.textContent !== "Lançar estoque") { document.title = "CLIQUE ERRADO"; return; }
  $("#janela").innerHTML = '<div class="ui-dialog"><h3>Depósitos</h3><select><option selected>Geral</option><option>Loja</option></select><button>Cancelar</button><button id="ok">Lançar</button></div>';
  $("#ok").onclick = () => ir(-1);
};
listar();
</script>`;
const hoje = new Date();
const diasAtras = (d) => new Date(hoje.getTime() - d * 86400e3).toISOString().slice(0, 10);

export const CONTATOS = [
  { id: 9001, nome: "Fulano Teste da Silva", fantasia: "", tipo: "F", numeroDocumento: "", telefone: "", celular: "(92) 99111-0001", situacao: "A" },
  { id: 9002, nome: "Oficina Teste Ltda", fantasia: "Oficina Teste", tipo: "J", numeroDocumento: "", telefone: "(92) 3222-0002", celular: "", situacao: "A" },
  { id: 9003, nome: "Beltrana Teste Souza", fantasia: "", tipo: "F", numeroDocumento: "", telefone: "", celular: "(92) 99333-0003", situacao: "A" },
  // Para a carga de clientes das OS: sem telefone, e dois contatos com o mesmo CPF (fictício de teste).
  { id: 9004, nome: "Xisto Sem Fone", fantasia: "", tipo: "F", numeroDocumento: "", telefone: "", celular: "", situacao: "A" },
  { id: 9005, nome: "Xisto Cpf Primeiro", fantasia: "", tipo: "F", numeroDocumento: "529.982.247-25", telefone: "", celular: "(92) 99555-0005", situacao: "A" },
  { id: 9007, nome: "TESTE BSH", fantasia: "", tipo: "F", numeroDocumento: "", telefone: "", celular: "(92) 99777-0007", situacao: "A" },
  { id: 9006, nome: "Xisto Cpf Repetido", fantasia: "", tipo: "F", numeroDocumento: "52998224725", telefone: "", celular: "(92) 99666-0006", situacao: "A" },
];
const SERVICOS = [
  { id: 7001, codigo: "MO-FUR", nome: "Mão de obra furadeira", preco: 95, tipo: "S", situacao: "A", formato: "S" },
  { id: 7002, codigo: "MO-ESM", nome: "Mão de obra esmerilhadeira", preco: 150, tipo: "S", situacao: "A", formato: "S" },
  { id: 7003, codigo: "MO-OLD", nome: "Serviço inativo antigo", preco: 50, tipo: "S", situacao: "I", formato: "S" },
  { id: 7004, codigo: "1187", nome: "SERVIÇO DE MANUTENÇÃO FURADEIRA DE IMPACTO GSB 13 RE BOSCH", preco: 40, tipo: "S", situacao: "A", formato: "S" },
  { id: 7005, codigo: "1300", nome: "SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA", preco: 60, tipo: "S", situacao: "A", formato: "S" },
];
const OS = [
  { id: 5001, numero: "1201", data: diasAtras(70), dataPrevista: diasAtras(66), dataConclusao: diasAtras(60), situacao: { id: 41403, valor: 1, nome: "Entregue" }, contato: { id: 9001 }, equipamento: "Furadeira Bosch GSB 13 RE", descricaoProblema: "não liga", observacoesServico: "trocado interruptor", total: 95, totalServicos: 95, totalPecas: 0, servicos: [{ produto: { id: 7001, nome: "Mão de obra furadeira", codigo: "MO-FUR" }, horas: 1, valorUnitario: 95, valorTotal: 95 }], pecas: [{ produto: { id: 8001, nome: "Interruptor GSB", codigo: "INT-GSB" }, quantidade: 1, valorUnitario: 40 }] },
  { id: 5002, numero: "1100", data: diasAtras(200), dataPrevista: diasAtras(196), dataConclusao: diasAtras(190), situacao: { id: 41403, valor: 1, nome: "Entregue" }, contato: { id: 9001 }, equipamento: "Esmerilhadeira Makita GA4530", descricaoProblema: "faísca", total: 150, totalServicos: 150, totalPecas: 0, servicos: [], pecas: [] },
  { id: 5003, numero: "1250", data: diasAtras(5), dataPrevista: diasAtras(1), dataConclusao: "0000-00-00", situacao: { id: 632, valor: 0, nome: "Em aberto" }, contato: { id: 9003 }, equipamento: "Serra Makita", descricaoProblema: "trava", total: 0, servicos: [], pecas: [] },
];

// Produtos fictícios para a aba Makita / Bling (códigos de teste ZT-).
const PRODUTOS = [
  { id: 6101, codigo: "ZT-7000-1", nome: "Furadeira teste ZT7000 220V", tipo: "P", situacao: "A", formato: "S", preco: 500, precoCusto: 300, estoque: { saldoVirtualTotal: 4, localizacao: "LOJA B2" }, depositos: [{ id: 1, saldoFisico: 4, saldoVirtual: 4 }] },
  { id: 6001, codigo: "ZT100Z", nome: "Parafusadeira teste ZT100 18V", tipo: "P", situacao: "A", formato: "S", estoque: { saldoVirtualTotal: 3, localizacao: "LOJA A1" }, depositos: [{ id: 1, saldoFisico: 3, saldoVirtual: 3 }] },
  { id: 6002, codigo: "ZT-0001-1", nome: "Rotor teste ZT100", tipo: "P", situacao: "A", formato: "S", estoque: { saldoVirtualTotal: 1, localizacao: "GAVETA 7" }, depositos: [{ id: 1, saldoFisico: 1, saldoVirtual: 1 }] },
  { id: 6094, codigo: "ZT-0009-9", nome: "Induzido teste com custo", tipo: "P", situacao: "A", formato: "S", precoCusto: 40, estoque: { saldoVirtualTotal: 0, localizacao: "" }, depositos: [{ id: 1, saldoFisico: 0, saldoVirtual: 0 }] },
  // Cadastrado no Bling sem o traço.
  { id: 6003, codigo: "ZT00022", nome: "Escova teste", tipo: "P", situacao: "A", formato: "S", estoque: { saldoVirtualTotal: 5, localizacao: "" }, depositos: [{ id: 1, saldoFisico: 4, saldoVirtual: 4 }, { id: 2, saldoFisico: 1, saldoVirtual: 1 }] },
];
// Pedidos de venda (Cotação rápida e Central de Fechamento). O 88001 é uma compra antiga do cliente 9001.
const PEDIDOS = [{ id: 88001, numero: 301, data: diasAtras(90), total: 230, contato: { id: 9001 }, observacoesInternas: "" }];
const SITUACOES = [{ id: 632, nome: "Em aberto" }, { id: 41403, nome: "Montar equipamento" }, { id: 44931, nome: "Sucata" }, { id: 635, nome: "Orçada" }, { id: 968721, nome: "Aguardando consultor" }, { id: 449531, nome: "Liberado p/ Negociação" }, { id: 42609, nome: "Aguardando aprovação" }, { id: 9002, nome: "Aprovada" }, { id: 9003, nome: "Consertar equipamento" }, { id: 9012, nome: "Impedida" }, { id: 9013, nome: "Não aprovada" }];
const DEPOSITOS = [{ id: 1, descricao: "Geral", situacao: 1, padrao: true }, { id: 2, descricao: "Oficina", situacao: 1 }];

function json(res, status, corpo) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(corpo));
}

const servidor = http.createServer((req, res) => {
  pedidos++;
  const u = new URL(req.url, `http://127.0.0.1:${porta}`);
  let corpo = "";
  req.on("data", (c) => (corpo += c));
  req.on("end", () => {
    if (u.pathname === "/__pedidos") return json(res, 200, { pedidos });
    // Só no simulador: o teste "cadastra" um serviço novo, como o gestor faria no Bling.
    if (req.method === "POST" && u.pathname === "/__teste/servico") {
      const novo = JSON.parse(corpo);
      if (!SERVICOS.some((s) => s.id === novo.id)) SERVICOS.push({ tipo: "S", situacao: "A", formato: "S", ...novo });
      return json(res, 201, { ok: true });
    }
    // Só no simulador: o teste muda a situação de uma OS ou cria uma OS nova, como se fosse no Bling.
    if (req.method === "POST" && u.pathname === "/__teste/os-situacao") {
      const { id, situacao } = JSON.parse(corpo);
      const o = OS.find((x) => x.id === id);
      if (o) o.situacao = situacao;
      return json(res, o ? 200 : 404, { ok: Boolean(o) });
    }
    // Só no simulador: muda campos de uma OS sem mudar a situação (ex.: observações internas).
    if (req.method === "POST" && u.pathname === "/__teste/os-campos") {
      const { id, ...campos } = JSON.parse(corpo);
      const o = OS.find((x) => x.id === id);
      if (o) Object.assign(o, campos);
      return json(res, o ? 200 : 404, { ok: Boolean(o) });
    }
    if (req.method === "POST" && u.pathname === "/__teste/os") {
      const nova = JSON.parse(corpo);
      if (!OS.some((x) => x.id === nova.id)) OS.unshift({ servicos: [], pecas: [], total: 0, ...nova });
      return json(res, 201, { ok: true });
    }
    if (req.method === "POST" && u.pathname === "/__teste/estoque") {
      const b = JSON.parse(corpo);
      if ("alerta" in b) alerta = b.alerta;
      if ("falha" in b) falhaEstoque = b.falha;
      for (const [id, saldo] of Object.entries(b.saldos ?? {})) { const p = PRODUTOS.find((x) => x.id === Number(id)); p.depositos = [{ id: 1, saldoFisico: saldo, saldoVirtual: saldo }]; p.estoque.saldoVirtualTotal = saldo; }
      return json(res, 200, { ok: true, saldos: Object.fromEntries(PRODUTOS.map((p) => [p.id, p.depositos[0].saldoFisico])) });
    }
    if (req.method === "POST" && u.pathname === "/__teste/contas") {
      const b = JSON.parse(corpo);
      CONTAS = b.contas ?? CONTAS; falhaContas = b.falha ?? 0;
      for (const c of b.contatos ?? []) if (!CONTATOS.some((x) => x.id === c.id)) CONTATOS.push({ fantasia: "", tipo: "J", telefone: "", celular: "", situacao: "A", ...c });
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && u.pathname === "/__teste/queda") { queda = { vezes: 1, ...JSON.parse(corpo) }; return json(res, 200, { ok: true }); }
    if (u.pathname === "/__expirar") { tokens.access = `vencido-${tokens.n}`; return json(res, 200, { ok: true }); }
    if (req.method === "POST" && u.pathname === "/oauth/token") {
      if (req.headers.authorization !== BASIC) return json(res, 401, { error: "invalid_client" });
      const p = new URLSearchParams(corpo);
      const okCodigo = p.get("grant_type") === "authorization_code" && p.get("code") === "codigo-ok";
      const okRenova = p.get("grant_type") === "refresh_token" && p.get("refresh_token") === tokens.refresh;
      if (!okCodigo && !okRenova) return json(res, 400, { error: "invalid_grant" });
      tokens = { n: tokens.n + 1, access: `acesso-${tokens.n + 1}`, refresh: `renova-${tokens.n + 1}` };
      return json(res, 200, { access_token: tokens.access, refresh_token: tokens.refresh, expires_in: 21600, token_type: "Bearer" });
    }
    if (u.pathname === "/__escritas") return json(res, 200, { escritas: ESCRITAS });
    // Só no simulador: liga/desliga a permissão de escrita (escopo) e a resposta 403.
    if (req.method === "POST" && u.pathname === "/__teste/escrita") {
      const b = JSON.parse(corpo);
      if ("semEscopo" in b) semEscopo = Boolean(b.semEscopo);
      if ("semEscopoContatos" in b) semEscopoContatos = Boolean(b.semEscopoContatos);
      return json(res, 200, { ok: true });
    }
    // OS posta pelo teste (telas-setor.cjs) e lida de volta depois da gravação.
    if (req.method === "POST" && u.pathname === "/__teste/os") { const b = JSON.parse(corpo); OS.splice(0, OS.length, b, ...OS.filter((o) => o.id !== b.id)); return json(res, 200, { ok: true }); }
    if (u.pathname === "/__teste/tela") { if (corpo) Object.assign(tela, JSON.parse(corpo)); return json(res, 200, tela); }
    if (u.pathname === "/ordem.servicos.php") {
      if (tela.modo === "fora") return req.socket.destroy();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(tela.modo === "login" ? '<form><input id="username"><input type="password"></form>' : TELA_OS);
    }
    if (u.pathname === "/__tela/lista") { const n = u.searchParams.get("n"); return json(res, 200, OS.filter((o) => (n ? String(o.numero).includes(n) : !u.searchParams.get("aberto") || o.situacao?.id === 632)).slice(0, 15).map((o) => ({ id: o.id, numero: o.numero, situacao: o.situacao?.nome ?? "", lancado: Boolean(o.lancado) }))); }
    if (req.method === "POST" && u.pathname === "/__tela/estoque") {
      const { id, sinal } = JSON.parse(corpo), o = OS.find((x) => x.id === id), dep = (p) => PRODUTOS.find((x) => x.id === p.produto.id)?.depositos[0];
      tela.cliques++;
      const falta = sinal < 0 ? o.pecas.find((p) => (dep(p)?.saldoFisico ?? 0) < p.quantidade) : null;
      // Como na tela real (teste de 01/01/2027): uma peça sem saldo recusa tudo e diz qual.
      if (falta) return json(res, 200, { erro: `Não foi possível lançar estoque da ordem de serviço pois há produtos com saldo insuficiente: ${falta.produto.nome}` });
      if (o.lancado !== (sinal > 0)) return json(res, 200, { erro: "Nada a fazer" });
      for (const p of o.pecas) { const d = dep(p); d.saldoFisico += sinal * p.quantidade; d.saldoVirtual = d.saldoFisico; }
      o.lancado = sinal < 0;
      // A resposta começa e é cortada: se só fechasse a ligação, o navegador reenviaria o pedido por conta própria.
      if (tela.modo === "cai") { tela.modo = ""; res.writeHead(200, { "Content-Type": "application/json", "Content-Length": 99 }); res.write("{"); return setTimeout(() => req.socket.destroy(), 100); }
      return json(res, 200, { ok: true });
    }
    if (u.pathname.startsWith("/__teste/os/")) return json(res, 200, OS.find((o) => o.id === Number(u.pathname.split("/").pop())) ?? {});
    if (req.method !== "GET" && !["POST", "PATCH", "PUT"].includes(req.method)) return json(res, 405, {});
    if (req.headers.authorization !== `Bearer ${tokens.access}`) return json(res, 401, { error: { type: "invalid_token" } });
    if (queda.modo === "fora") return json(res, 500, {});
    if (queda.modo && queda.vezes > 0 && ["PUT", "PATCH"].includes(req.method)) {
      queda.vezes--;
      if (queda.modo === "antes") return req.socket.destroy();
      res.writeHead = () => res; res.end = () => { req.socket.destroy(); return res; };
    }
    // Escrita de OS (pedaço 5), como a API v3: POST /ordens/servico e PATCH .../situacoes/{id}.
    if (req.method === "POST" && u.pathname === "/ordens/servico") {
      if (semEscopo) return json(res, 403, { error: { type: "FORBIDDEN", message: "insufficient scope" } });
      const b = JSON.parse(corpo || "{}");
      // Como o Bling real (16/12/2026): número e vendedor obrigatórios; número repetido é recusado.
      const campos = [];
      if (!b.contato?.id) campos.push({ element: "contato", msg: "Contato obrigatório" });
      if (!b.numero || OS.some((o) => String(o.numero) === String(b.numero))) campos.push({ element: "numeroOrdemServico", msg: "Já foi lançado uma ordem de serviço com este número." });
      if (!b.vendedor?.id) campos.push({ element: "nomeVendedor", msg: "O campo vendedor é obrigatório." });
      if (campos.length) return json(res, 400, { error: { type: "VALIDATION_ERROR", description: "A ordem de serviço não pôde ser criada, pois ocorreram problemas em sua validação.", fields: campos } });
      const id = 5900 + ESCRITAS.length + 1;
      const numero = String(b.numero);
      // Como o Bling real (16/12/2026): a API NÃO calcula totais; guarda horas, valorTotal,
      // totalServicos e total como vieram ("quantidade" é ignorada). Sem eles a OS fica R$ 0,00.
      const servicos = (b.servicos ?? []).map((s) => ({ produto: s.produto, precoLista: s.precoLista, valorUnitario: s.valorUnitario, horas: Number(s.horas) || 0, valorTotal: Number(s.valorTotal) || 0 }));
      OS.unshift({ pecas: [], ...b, servicos, total: Number(b.total) || 0, totalServicos: Number(b.totalServicos) || 0, id, numero, situacao: { id: 632, valor: 0 } });
      ESCRITAS.push({ metodo: "POST", caminho: u.pathname, corpo: b });
      return json(res, 201, { data: { id } });
    }
    if (req.method === "POST" && u.pathname === "/pedidos/vendas") {
      const b = JSON.parse(corpo || "{}"), n = PEDIDOS.length + 1;
      if (!b.contato?.id || !b.itens?.length) return json(res, 400, { error: { type: "VALIDATION_ERROR", description: "Pedido inválido." } });
      PEDIDOS.push({ ...b, id: 88000 + n, numero: 300 + n, total: b.itens.reduce((s, i) => s + i.quantidade * i.valor, 0) });
      ESCRITAS.push({ metodo: "POST", caminho: u.pathname, corpo: b });
      return json(res, 201, { data: { id: 88000 + n, numero: 300 + n } });
    }
    // Lançamento direto no estoque, como a API v3: 201 com o id.
    if (req.method === "POST" && u.pathname === "/estoques") {
      if (falhaEstoque) return json(res, falhaEstoque, { error: { type: "FORBIDDEN" } });
      const b = JSON.parse(corpo || "{}"), p = PRODUTOS.find((x) => x.id === b.produto?.id), d = p?.depositos.find((x) => x.id === b.deposito?.id);
      if (!d || !["S", "E", "B"].includes(b.operacao) || !(b.quantidade > 0)) return json(res, 400, { error: { type: "VALIDATION_ERROR", description: "Lançamento inválido." } });
      const antes = d.saldoFisico;
      d.saldoFisico = b.operacao === "B" ? b.quantidade : d.saldoFisico + (b.operacao === "E" ? b.quantidade : -b.quantidade);
      d.saldoVirtual = d.saldoFisico; p.estoque.saldoVirtualTotal += d.saldoFisico - antes;
      ESCRITAS.push({ metodo: "POST", caminho: u.pathname, corpo: b });
      return json(res, 201, { data: { id: 40000 + ESCRITAS.length } });
    }
    // Criar contato (cliente novo pelo sistema, 16/12/2026): precisa do escopo "Gerenciar Contatos".
    if (req.method === "POST" && u.pathname === "/contatos") {
      if (semEscopoContatos) return json(res, 403, { error: { type: "FORBIDDEN", message: "insufficient scope" } });
      const b = JSON.parse(corpo || "{}");
      if (!b.nome) return json(res, 400, { error: { type: "VALIDATION_ERROR", fields: [{ element: "nome", msg: "Nome obrigatório" }] } });
      const id = 9100 + CONTATOS.length;
      CONTATOS.push({ id, nome: b.nome, fantasia: "", tipo: b.tipo || "F", numeroDocumento: b.numeroDocumento || "", telefone: "", celular: b.celular || "", situacao: b.situacao || "A" });
      ESCRITAS.push({ metodo: "POST", caminho: u.pathname, corpo: b });
      return json(res, 201, { data: { id } });
    }
    // PUT /ordens/servico/{id}: troca a OS inteira, como a API v3.
    if (req.method === "PUT") {
      const mm = u.pathname.match(/^\/ordens\/servico\/(\d+)$/), o = mm && OS.find((x) => x.id === Number(mm[1]));
      if (!o) return json(res, 404, {});
      Object.assign(o, JSON.parse(corpo));
      ESCRITAS.push({ metodo: "PUT", caminho: u.pathname, corpo: JSON.parse(corpo) });
      return json(res, 200, { data: { id: o.id } });
    }
    if (req.method === "PATCH") {
      const mm = u.pathname.match(/^\/ordens\/servico\/(\d+)\/situacoes\/(\d+)$/);
      const o = mm && OS.find((x) => x.id === Number(mm[1]));
      if (!o) return json(res, 404, {});
      o.situacao = { id: Number(mm[2]), valor: 0, nome: SITUACOES.find((x) => x.id === Number(mm[2]))?.nome };
      ESCRITAS.push({ metodo: "PATCH", caminho: u.pathname });
      // Como o Bling real (25/12/2026): muda a situação e responde 200 com o aviso quando a baixa automática falha.
      if (alerta) return json(res, 200, { data: { alertas: [alerta] } });
      res.writeHead(204); return res.end();
    }
    if (req.method !== "GET") return json(res, 405, {});
    const q = u.searchParams;
    const pagina = Number(q.get("pagina") || 1);
    const limite = Number(q.get("limite") || 100);
    const paginar = (l) => l.slice((pagina - 1) * limite, pagina * limite);
    if (u.pathname === "/situacoes/modulos") return json(res, 200, { data: [{ id: 1, nome: "Vendas" }, { id: 8696976, nome: "OrdemServico" }] });
    if (u.pathname === "/situacoes/modulos/8696976") return json(res, 200, { data: SITUACOES });
    if (u.pathname === "/contatos") {
      // Como o Bling real (conferido 07/12/2026): pesquisa acha pelo COMEÇO do nome;
      // telefone só pelo parâmetro "telefone".
      const t = (q.get("pesquisa") || "").toLowerCase();
      const fone = (q.get("telefone") || "").replace(/\D/g, "");
      const l = CONTATOS.filter((c) =>
        fone ? [c.celular, c.telefone].some((x) => x.replace(/\D/g, "") === fone) : !t || c.nome.toLowerCase().startsWith(t) || c.fantasia.toLowerCase().startsWith(t));
      return json(res, 200, { data: paginar(l) });
    }
    if (u.pathname.startsWith("/contas/pagar")) {
      if (falhaContas) return json(res, falhaContas, {});
      const id = Number(u.pathname.split("/")[3]);
      if (id) { const c = CONTAS.find((x) => x.id === id); return c ? json(res, 200, { data: c }) : json(res, 404, {}); }
      const l = CONTAS.filter((c) => (!q.get("idContato") || c.contato.id === Number(q.get("idContato"))) && (!q.get("situacao") || c.situacao === Number(q.get("situacao")))
        && c.dataEmissao >= (q.get("dataEmissaoInicial") || "") && c.dataEmissao <= (q.get("dataEmissaoFinal") || "9999"));
      return json(res, 200, { data: paginar(l).map(({ id, situacao, vencimento, valor, contato }) => ({ id, situacao, vencimento, valor, contato })) });
    }
    let m = u.pathname.match(/^\/contatos\/(\d+)$/);
    if (m) { const c = CONTATOS.find((x) => x.id === Number(m[1])); return c ? json(res, 200, { data: c }) : json(res, 404, {}); }
    if (u.pathname === "/produtos" && q.getAll("codigos[]").length) {
      const cs = q.getAll("codigos[]");
      const l = PRODUTOS.filter((p) => cs.includes(p.codigo)).map(({ id, codigo, nome, tipo, situacao, formato, preco, precoCusto, estoque }) => ({ id, codigo, nome, tipo, situacao, formato, preco, precoCusto, estoque: { saldoVirtualTotal: estoque.saldoVirtualTotal } }));
      return json(res, 200, { data: l });
    }
    m = u.pathname.match(/^\/produtos\/(\d+)$/);
    if (m) { const p = PRODUTOS.find((x) => x.id === Number(m[1])); return p ? json(res, 200, { data: { id: p.id, codigo: p.codigo, nome: p.nome, estoque: p.estoque } }) : json(res, 404, {}); }
    if (u.pathname === "/estoques/saldos") {
      const ids = q.getAll("idsProdutos[]").map(Number);
      const l = PRODUTOS.filter((p) => ids.includes(p.id)).map((p) => ({ produto: { id: p.id, codigo: p.codigo }, saldoFisicoTotal: p.depositos.reduce((s, d) => s + d.saldoFisico, 0), saldoVirtualTotal: p.estoque.saldoVirtualTotal, depositos: p.depositos }));
      return json(res, 200, { data: l });
    }
    if (u.pathname === "/pedidos/vendas") {
      const de = q.get("dataInicial") ?? "", ate = q.get("dataFinal") ?? "9999";
      return json(res, 200, { data: paginar(PEDIDOS.filter((p) => p.contato.id === Number(q.get("idContato")) && p.data >= de && p.data <= ate).map(({ id, numero, data, total, contato }) => ({ id, numero, data, total, contato }))) });
    }
    m = u.pathname.match(/^\/pedidos\/vendas\/(\d+)$/);
    if (m) { const p = PEDIDOS.find((x) => x.id === Number(m[1])); return p ? json(res, 200, { data: p }) : json(res, 404, {}); }
    if (u.pathname === "/depositos") return json(res, 200, { data: DEPOSITOS });
    if (u.pathname === "/produtos") {
      const l = SERVICOS.filter((s) => !q.get("tipo") || s.tipo === q.get("tipo"));
      return json(res, 200, { data: paginar(l) });
    }
    if (u.pathname === "/ordens/servico") {
      const id = Number(q.get("idContato") || 0);
      const num = q.get("numero");
      const sits = q.getAll("idsSituacoes[]").map(Number);
      const l = OS.filter((o) => (!id || o.contato.id === id) && (!num || String(o.numero) === num) && (!sits.length || sits.includes(o.situacao.id))).map(({ id, numero, data, dataPrevista, situacao, contato, total }) => ({ id, numero, data, dataPrevista, situacao, contato, total }));
      return json(res, 200, { data: paginar(l) });
    }
    m = u.pathname.match(/^\/ordens\/servico\/(\d+)$/);
    if (m) { const o = OS.find((x) => x.id === Number(m[1])); return o ? json(res, 200, { data: o }) : json(res, 404, {}); }
    return json(res, 404, { error: "rota simulada inexistente" });
  });
});
servidor.listen(porta, "127.0.0.1", () => console.log(`Bling simulado em http://127.0.0.1:${porta}`));
