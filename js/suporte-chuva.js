// "A atmosfera sustenta chuva no solo?" — indicadores de modelo que separam nuvem alta sem chuva de chuva real.
// Complementa o satélite infravermelho (topo frio ≠ chuva) com: água precipitável (TPW), umidade em 850/700/500 hPa,
// CAPE com inibição (CIN), fluxo úmido de leste/sudeste em 850 hPa (chuva orográfica na serra) e a chuva que os
// modelos preveem. Os limiares são REGRA DESTE PAINEL, não padrão oficial: é previsão de modelo, não medição.
// Funções de cálculo sem DOM (testáveis no Node). Dado ausente fica ausente: nunca vira zero.
(function (w) {
  "use strict";
  var LAT = -23.3547, LON = -46.8764;
  var VARS = [
    "precipitation", "showers", "cape", "convective_inhibition", "total_column_integrated_water_vapour",
    "relative_humidity_850hPa", "relative_humidity_700hPa", "relative_humidity_500hPa",
    "wind_speed_850hPa", "wind_direction_850hPa", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"
  ];
  var URL = "https://api.open-meteo.com/v1/forecast?latitude=" + LAT + "&longitude=" + LON +
    "&current=precipitation&hourly=" + VARS.join(",") + "&forecast_days=2&timezone=America%2FSao_Paulo";

  // Limiares de referência (regra do sistema; ajuste com a experiência local e registre a fonte se mudar).
  var LIM = {
    tpwAlto: 40, tpwMedio: 30, tpwSeco: 25,           // mm de água precipitável na coluna
    rhMedioUmido: 70, rhMedioOk: 50, rhMedioSeco: 40, // % média de 700 e 500 hPa
    rh850Umido: 85,                                   // % em 850 hPa
    vento850Min: 15,                                  // km/h para fluxo úmido de leste/sudeste
    capeConv: 1000, cinTampa: 100,                    // J/kg
    chuvaModelo: 1,                                   // mm somados na janela
    nuvemAlta: 60, nuvemBaixaPouca: 30                // % de cobertura
  };
  var MIN_HORAS = 4; // em janela de 6 h, exige ao menos 4 horas com dado em cada variável

  function ok(v) { return typeof v === "number" && isFinite(v); }
  function r1(v) { return v === null ? null : Math.round(v * 10) / 10; }
  function br(v) { return String(v).replace(".", ","); } // número no formato brasileiro (vírgula decimal)

  function serie(h, nome, ini, n) {
    var a = h && Array.isArray(h[nome]) ? h[nome] : [];
    var out = [];
    for (var i = ini; i < ini + n && i < a.length; i++) if (ok(a[i])) out.push(a[i]);
    return out;
  }
  function media(xs) { return xs.length >= MIN_HORAS ? xs.reduce(function (s, x) { return s + x; }, 0) / xs.length : null; }
  function maximo(xs) { return xs.length >= MIN_HORAS ? Math.max.apply(null, xs) : null; }
  function soma(xs, n) { return xs.length === n ? xs.reduce(function (s, x) { return s + x; }, 0) : null; } // soma só com janela completa

  // Direção média de 850 hPa (média vetorial, para não errar perto de 0°/360°).
  function direcaoMedia(dirs) {
    if (dirs.length < MIN_HORAS) return null;
    var sx = 0, sy = 0;
    dirs.forEach(function (d) { sx += Math.sin(d * Math.PI / 180); sy += Math.cos(d * Math.PI / 180); });
    var g = Math.atan2(sx, sy) * 180 / Math.PI;
    return Math.round((g + 360) % 360);
  }

  // Resume uma janela de n horas que começa no índice ini da série horária do Open-Meteo.
  function resumirJanela(h, ini, n) {
    n = n || 6;
    var rh7 = media(serie(h, "relative_humidity_700hPa", ini, n)), rh5 = media(serie(h, "relative_humidity_500hPa", ini, n));
    var cin = serie(h, "convective_inhibition", ini, n).map(Math.abs); // a API pode informar CIN com sinal; usamos a magnitude
    return {
      chuvaModelo: r1(soma(serie(h, "precipitation", ini, n), n)),
      pancadasModelo: r1(soma(serie(h, "showers", ini, n), n)),
      tpwMax: r1(maximo(serie(h, "total_column_integrated_water_vapour", ini, n))),
      rh850: r1(media(serie(h, "relative_humidity_850hPa", ini, n))),
      rhMedio: rh7 !== null && rh5 !== null ? r1((rh7 + rh5) / 2) : null,
      capeMax: r1(maximo(serie(h, "cape", ini, n))),
      cinMin: cin.length >= MIN_HORAS ? r1(Math.min.apply(null, cin)) : null,
      vento850: r1(media(serie(h, "wind_speed_850hPa", ini, n))),
      dir850: direcaoMedia(serie(h, "wind_direction_850hPa", ini, n)),
      nuvemBaixa: r1(media(serie(h, "cloud_cover_low", ini, n))),
      nuvemAlta: r1(media(serie(h, "cloud_cover_high", ini, n)))
    };
  }

  // Classifica o suporte para chuva no solo. Devolve { nivel, rotulo, motivos[], alertasLeitura[], faltando[] }.
  // nivel: "favoravel" | "possivel" | "desfavoravel" | "insuficiente".
  function avaliar(j) {
    var motivos = [], leitura = [], faltando = [], pontos = 0;
    var essenciais = { tpwMax: "água precipitável", rhMedio: "umidade em 700–500 hPa", chuvaModelo: "chuva do modelo" };
    Object.keys(essenciais).forEach(function (k) { if (j[k] === null) faltando.push(essenciais[k]); });
    if (faltando.length >= 2) return { nivel: "insuficiente", rotulo: "Dados insuficientes", motivos: [], alertasLeitura: [], faltando: faltando, janela: j };

    if (j.tpwMax !== null) {
      if (j.tpwMax >= LIM.tpwAlto) { pontos += 2; motivos.push("Muita água na coluna (" + br(j.tpwMax) + " mm de água precipitável)."); }
      else if (j.tpwMax >= LIM.tpwMedio) { pontos += 1; motivos.push("Água na coluna moderada (" + br(j.tpwMax) + " mm)."); }
      else if (j.tpwMax < LIM.tpwSeco) { pontos -= 1; motivos.push("Coluna seca (" + br(j.tpwMax) + " mm de água precipitável)."); }
    }
    if (j.rhMedio !== null) {
      if (j.rhMedio >= LIM.rhMedioUmido) { pontos += 2; motivos.push("Níveis médios úmidos (" + br(j.rhMedio) + "% em 700–500 hPa)."); }
      else if (j.rhMedio >= LIM.rhMedioOk) { pontos += 1; }
      else if (j.rhMedio < LIM.rhMedioSeco) { pontos -= 1; motivos.push("Níveis médios secos (" + br(j.rhMedio) + "%): a chuva tende a evaporar antes de chegar ao chão."); }
    }
    if (j.chuvaModelo !== null && j.chuvaModelo >= LIM.chuvaModelo) { pontos += 1; motivos.push("O modelo prevê " + br(j.chuvaModelo) + " mm na janela."); }
    if (j.capeMax !== null && j.capeMax >= LIM.capeConv) {
      if (j.cinMin !== null && j.cinMin >= LIM.cinTampa) motivos.push("Energia para temporal (CAPE " + br(j.capeMax) + " J/kg), mas com tampa forte (CIN " + br(j.cinMin) + " J/kg): precisa de gatilho.");
      else { pontos += 1; motivos.push("Energia para pancadas fortes (CAPE " + br(j.capeMax) + " J/kg) sem tampa relevante."); }
    }

    // Leituras que evitam engano no satélite e no radar
    var fluxoLeste = j.dir850 !== null && j.dir850 >= 70 && j.dir850 <= 200;
    if (j.rh850 !== null && j.rh850 >= LIM.rh850Umido && fluxoLeste && j.vento850 !== null && j.vento850 >= LIM.vento850Min) {
      pontos += 1;
      leitura.push("Ar úmido de leste/sudeste em 850 hPa (" + br(j.rh850) + "%, " + br(j.vento850) + " km/h de " + j.dir850 + "°): favorece garoa e chuva persistente na serra (Jordanésia, Polvilho, cabeceiras do Juqueri) que o infravermelho quase não mostra.");
    }
    if (j.nuvemAlta !== null && j.nuvemAlta >= LIM.nuvemAlta && j.nuvemBaixa !== null && j.nuvemBaixa < LIM.nuvemBaixaPouca && j.rhMedio !== null && j.rhMedio < LIM.rhMedioOk) {
      leitura.push("Nuvem alta com ar seco por baixo: o satélite pode mostrar topo frio e céu carregado sem chuva no solo (cirros ou virga).");
    }

    var nivel = pontos >= 4 ? "favoravel" : pontos >= 2 ? "possivel" : "desfavoravel";
    var rotulo = nivel === "favoravel" ? "Atmosfera favorável a chuva no solo" : nivel === "possivel" ? "Chuva possível no solo" : "Pouco suporte para chuva no solo";
    return { nivel: nivel, rotulo: rotulo, pontos: pontos, motivos: motivos, alertasLeitura: leitura, faltando: faltando, janela: j };
  }

  function indiceHoraAtual(h, horaAtual) {
    if (!h || !Array.isArray(h.time) || !horaAtual) return -1;
    var alvo = String(horaAtual).slice(0, 13); // "AAAA-MM-DDTHH"
    for (var i = 0; i < h.time.length; i++) if (String(h.time[i]).slice(0, 13) === alvo) return i;
    return -1;
  }

  async function carregar() {
    var box = typeof document !== "undefined" ? document.getElementById("suporteChuva") : null;
    if (!box || !w.Fontes || !w.Painel) return;
    var P = w.Painel, el = P.el;
    try {
      var r = await w.Fontes.consultar("suporte_chuva", URL, function (j) { return j && j.hourly && Array.isArray(j.hourly.time) && j.current && j.current.time; });
      var h = r.dados.hourly, i0 = indiceHoraAtual(h, r.dados.current.time);
      box.textContent = ""; box.className = "";
      P.aviso(box, r);
      if (i0 < 0) { P.fail(box, "Hora atual não encontrada na série do modelo: indicador indisponível."); return; }
      [["Próximas 6 h", i0 + 1], ["De 6 a 12 h", i0 + 7]].forEach(function (par) {
        var av = avaliar(resumirJanela(h, par[1], 6));
        var classe = av.nivel === "favoravel" ? "alert l" : av.nivel === "possivel" ? "alert" : "alert ok-alert";
        var b = el("div", av.nivel === "insuficiente" ? "alert" : classe);
        b.appendChild(el("strong", "", par[0] + ": " + av.rotulo + " (modelo)"));
        if (av.nivel === "insuficiente") b.appendChild(el("small", "", "Faltam: " + av.faltando.join(", ") + ". Ausência de dado não indica tempo seco."));
        av.motivos.forEach(function (m) { b.appendChild(el("small", "", "• " + m)); });
        av.alertasLeitura.forEach(function (m) { b.appendChild(el("small", "", "⚠ " + m)); });
        box.appendChild(b);
      });
      box.appendChild(el("p", "mut", "Regra deste painel (não oficial) com dados de modelo do Open-Meteo. Confirme com os pluviômetros (CEMADEN e estações) e o radar: só medição confirma chuva."));
      if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("cajamar:suporteChuva", { detail: avaliar(resumirJanela(h, i0 + 1, 6)) }));
    } catch (e) {
      P.fail(box, "Não foi possível consultar os indicadores de chuva do modelo agora.");
    }
  }

  w.SuporteChuva = { URL: URL, LIM: LIM, resumirJanela: resumirJanela, avaliar: avaliar, indiceHoraAtual: indiceHoraAtual, carregar: carregar };
})(typeof window !== "undefined" ? window : globalThis);
