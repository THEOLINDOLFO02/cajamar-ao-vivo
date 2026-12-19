// Testes do indicador "A atmosfera sustenta chuva no solo?" (js/suporte-chuva.js). Dados FICTÍCIOS.
import test from "node:test";
import assert from "node:assert/strict";
import { carregarScripts } from "./util.mjs";

const { SuporteChuva } = carregarScripts(["js/suporte-chuva.js"]);

function serie(valores) {
  const time = [];
  for (let h = 0; h < 24; h++) time.push(`2026-12-19T${String(h).padStart(2, "0")}:00`);
  const hourly = { time };
  for (const [k, v] of Object.entries(valores)) hourly[k] = time.map((_, i) => (typeof v === "function" ? v(i) : v));
  return hourly;
}

const BASE_UMIDA = {
  precipitation: 0.5, showers: 0.2, cape: 300, convective_inhibition: 10, total_column_integrated_water_vapour: 45,
  relative_humidity_850hPa: 90, relative_humidity_700hPa: 80, relative_humidity_500hPa: 70,
  wind_speed_850hPa: 20, wind_direction_850hPa: 130, cloud_cover_low: 80, cloud_cover_mid: 70, cloud_cover_high: 50
};

test("coluna úmida com fluxo de sudeste: favorável e avisa da chuva da serra", () => {
  const j = SuporteChuva.resumirJanela(serie(BASE_UMIDA), 1, 6);
  assert.equal(j.chuvaModelo, 3);
  assert.equal(j.tpwMax, 45);
  assert.equal(j.dir850, 130);
  const av = SuporteChuva.avaliar(j);
  assert.equal(av.nivel, "favoravel");
  assert.ok(av.alertasLeitura.some((t) => /serra/.test(t)));
});

test("topo frio sem umidade por baixo: pouco suporte e aviso de cirros/virga", () => {
  const h = serie(Object.assign({}, BASE_UMIDA, {
    precipitation: 0, showers: 0, total_column_integrated_water_vapour: 20, relative_humidity_850hPa: 50,
    relative_humidity_700hPa: 30, relative_humidity_500hPa: 35, cloud_cover_low: 5, cloud_cover_high: 90, wind_direction_850hPa: 320
  }));
  const av = SuporteChuva.avaliar(SuporteChuva.resumirJanela(h, 1, 6));
  assert.equal(av.nivel, "desfavoravel");
  assert.ok(av.alertasLeitura.some((t) => /virga/.test(t)));
});

test("hora faltando na chuva do modelo: soma fica null (nunca completa com zero)", () => {
  const h = serie(Object.assign({}, BASE_UMIDA, { precipitation: (i) => (i === 3 ? null : 1) }));
  assert.equal(SuporteChuva.resumirJanela(h, 1, 6).chuvaModelo, null);
});

test("sem as variáveis essenciais: 'dados insuficientes', nunca 'sem chuva'", () => {
  const h = serie({ precipitation: 1 });
  const av = SuporteChuva.avaliar(SuporteChuva.resumirJanela(h, 1, 6));
  assert.equal(av.nivel, "insuficiente");
});

test("CAPE alto com tampa forte não soma ponto e explica que precisa de gatilho", () => {
  const h = serie(Object.assign({}, BASE_UMIDA, { cape: 2000, convective_inhibition: -150 }));
  const av = SuporteChuva.avaliar(SuporteChuva.resumirJanela(h, 1, 6));
  assert.ok(av.motivos.some((t) => /tampa forte/.test(t)));
});

test("direção média vetorial perto do norte não vira 180°", () => {
  const h = serie(Object.assign({}, BASE_UMIDA, { wind_direction_850hPa: (i) => (i % 2 ? 350 : 10) }));
  const d = SuporteChuva.resumirJanela(h, 1, 6).dir850;
  assert.ok(d <= 5 || d >= 355, "esperado perto de 0°, veio " + d);
});

test("índice da hora atual ignora os minutos", () => {
  assert.equal(SuporteChuva.indiceHoraAtual(serie({}), "2026-12-19T11:15"), 11);
  assert.equal(SuporteChuva.indiceHoraAtual(serie({}), "2026-12-20T11:15"), -1);
});

test("a URL pede só variáveis do Open-Meteo e o fuso de Cajamar", () => {
  assert.match(SuporteChuva.URL, /total_column_integrated_water_vapour/);
  assert.match(SuporteChuva.URL, /relative_humidity_700hPa/);
  assert.match(SuporteChuva.URL, /timezone=America%2FSao_Paulo/);
});
