// Segurança das rotas que gravam ou enviam no Worker (worker/cemaden-proxy.js) e o handler do cron.
// Nenhum teste acessa a internet: o envio ao Telegram é simulado por env.buscar.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { escritaAutorizada, iguaisTempoConstante, segredoEquipe } from "../worker/cemaden-proxy.js";

const SEGREDO = "equipe-cajamar-2026";
const ORIGEM = "https://theolindolfo02.github.io";

function telegramFalso(chamadas) {
  return async (url, init) => {
    chamadas.push({ url: String(url), corpo: init && init.body });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
  };
}

test("segredoEquipe exige 12 caracteres ou mais", () => {
  assert.equal(segredoEquipe({}), "");
  assert.equal(segredoEquipe({ SYNC_SECRET: "curto" }), "");
  assert.equal(segredoEquipe({ SYNC_SECRET: SEGREDO }), SEGREDO);
});

test("iguaisTempoConstante compara sem aceitar vazio", () => {
  assert.equal(iguaisTempoConstante("", ""), false);
  assert.equal(iguaisTempoConstante("abc", "abd"), false);
  assert.equal(iguaisTempoConstante(SEGREDO, SEGREDO), true);
});

test("escritaAutorizada aceita cabeçalho ou ?sala= e recusa sem secret configurado", () => {
  const comCab = new Request("https://w.test/alerta-telegram", { method: "POST", headers: { "X-Equipe-Chave": SEGREDO } });
  assert.equal(escritaAutorizada(comCab, { SYNC_SECRET: SEGREDO }), true);
  assert.equal(escritaAutorizada(comCab, {}), false, "sem SYNC_SECRET no Worker, nenhuma escrita passa");
  assert.equal(escritaAutorizada(new Request("https://w.test/sync?sala=" + SEGREDO), { SYNC_SECRET: SEGREDO }), true);
  assert.equal(escritaAutorizada(new Request("https://w.test/sync?sala=outra-sala-qualquer"), { SYNC_SECRET: SEGREDO }), false);
});

test("/alerta-telegram sem o código da equipe é recusado e não chama o Telegram", async () => {
  const chamadas = [];
  const env = { SYNC_SECRET: SEGREDO, TELEGRAM_BOT_TOKEN: "T", TELEGRAM_CHAT_ID: "-1", buscar: telegramFalso(chamadas) };
  const r = await worker.fetch(new Request("https://w.test/alerta-telegram", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGEM }, body: JSON.stringify({ texto: "teste" })
  }), env);
  assert.equal(r.status, 401);
  assert.equal(chamadas.length, 0);
});

test("/alerta-telegram com o código envia e não grava o token vindo do navegador", async () => {
  const chamadas = [];
  const env = { SYNC_SECRET: SEGREDO, buscar: telegramFalso(chamadas) };
  const r = await worker.fetch(new Request("https://w.test/alerta-telegram", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Equipe-Chave": SEGREDO },
    body: JSON.stringify({ texto: "teste", botToken: "TOKEN-DO-CELULAR", chatId: "-99" })
  }), env);
  assert.equal(r.status, 200);
  assert.equal(chamadas.length, 1);
  const cfg = await (await worker.fetch(new Request("https://w.test/config-alertas"), env)).json();
  assert.equal(cfg.config.tokenConfigurado, false, "o token enviado pelo navegador não pode ficar guardado no Worker");
});

test("POST /config-alertas sem o código é recusado", async () => {
  const r = await worker.fetch(new Request("https://w.test/config-alertas", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intervaloMinutos: 10, chatId: "-123" })
  }), { SYNC_SECRET: SEGREDO });
  assert.equal(r.status, 401);
});

test("/sync sem SYNC_SECRET no Worker fica desativado (não abre sala para qualquer código)", async () => {
  const r = await worker.fetch(new Request("https://w.test/sync?sala=abcd"), {});
  assert.equal(r.status, 503);
  const r2 = await worker.fetch(new Request("https://w.test/sync?sala=abcd"), { SYNC_SECRET: SEGREDO });
  assert.equal(r2.status, 403);
});

test("scheduled existe e não envia nada sem credenciais do Telegram", async () => {
  assert.equal(typeof worker.scheduled, "function");
  const pendentes = [];
  const res = await worker.scheduled({ scheduledTime: Date.now() }, { buscar: async () => { throw new Error("não devia buscar"); } }, { waitUntil: (p) => pendentes.push(p) });
  assert.equal(pendentes.length, 1);
  assert.equal(res.enviado, false);
});
