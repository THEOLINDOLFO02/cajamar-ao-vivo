// Painel: mapa operacional (Leaflet), radar, satélites, avisos do INMET, focos, pontos de Cajamar, GPS e tela cheia.
(function () {
  "use strict";
  var P = window.Painel, $ = P.$, el = P.el, hm = P.hm, dh = P.dh, fdia = P.fdia, fhora = P.fhora, num = P.num, fail = P.fail, aviso = P.aviso;
  var LAT = P.LAT, LON = P.LON;

  var avisosMapa = [], avisosProximosMapa = [], layerAvisos = null;
  function corAvisoMapa(a) {
    if (a.cor) return a.cor;
    var s = String(a.severidade || "").toLowerCase();
    return s.indexOf("grande") > -1 ? "#d92d20" : s.indexOf("potencial") > -1 ? "#eab308" : "#f97316";
  }
  function desenharAvisosNoMapa() {
    var msg = $("amsg");
    if (layerAvisos) layerAvisos.clearLayers();
    if (msg) msg.textContent = "";
    if (!layerAvisos || typeof L === "undefined") return;
    function camada(a, inclui) {
      var cor = inclui ? corAvisoMapa(a) : "#64748b";
      var g = L.geoJSON(a.poligono, { style: { color: cor, weight: inclui ? 3 : 2, fillColor: cor, fillOpacity: inclui ? 0.10 : 0.04, dashArray: inclui ? null : "6 6" } });
      var tip = el("div");
      tip.appendChild(el("b", "", (a.evento || "Aviso") + " — " + (a.severidade || "")));
      tip.appendChild(el("br"));
      tip.appendChild(el("small", "", fhora(a.inicio || "") + " até " + fhora(a.fim || "")));
      tip.appendChild(el("br"));
      tip.appendChild(el("small", "", inclui ? "Área inclui Cajamar" : "Área próxima, NÃO inclui Cajamar"));
      g.bindTooltip(tip, { sticky: true });
      return g;
    }
    avisosProximosMapa.forEach(function (a) { camada(a, false).addTo(layerAvisos); });
    avisosMapa.filter(function (a) { return a.poligono; }).forEach(function (a) { camada(a, true).addTo(layerAvisos); });
    var n = avisosMapa.filter(function (a) { return a.poligono; }).length;
    if (msg) msg.textContent = n || avisosProximosMapa.length
      ? "Áreas dos avisos do INMET: " + n + " incluem Cajamar (contorno cheio); " + avisosProximosMapa.length + " próximo(s) sem incluir Cajamar (tracejado). Ligue/desligue em “Camadas”."
      : "Nenhuma área de aviso do INMET para Cajamar ou arredores neste momento.";
  }

  var map = null, frames = [], layers = [], cur = 0, timer = null, host = "", pastCount = 0;
  var layerFogo = null, layerPontos = null, layerRisco = null, camadaGoesGeo = null, camadaGoesIr = null, camadaViirsSnpp = null, camadaViirsNoaa20 = null, camadaTermicaNasa = null;
  var modoMapaAtual = "radar", extrasGibs = {};

  // 1.1 Polígonos referenciais de Áreas de Risco Geológico (G1–G4) e Hidrológico (Inundação do Rio Juquery) em Cajamar
  var AREAS_RISCO_CAJAMAR = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { id: "risco_jord_encosta", nome: "Jordanésia · Encostas e Taludes", bairro: "Jordanésia", tipo: "Geológico (Escorregamento)", grau: "G3 — Alto (Referencial)", cor: "#ea580c", desc: "Setor de encostas íngremes e cortes de talude em Jordanésia (próximo à Estação 1)." },
        geometry: { type: "Polygon", coordinates: [[[-46.8320, -23.3300], [-46.8190, -23.3300], [-46.8190, -23.3405], [-46.8320, -23.3405], [-46.8320, -23.3300]]] }
      },
      {
        type: "Feature",
        properties: { id: "risco_jord_rio", nome: "Várzea do Rio Juquery · Jordanésia", bairro: "Jordanésia", tipo: "Hidrológico (Inundação / Alagamento)", grau: "Risco Hidrológico (Régua Jordanésia)", cor: "#0284c7", desc: "Planície de inundação marginal ao Rio Juquery em Jordanésia." },
        geometry: { type: "Polygon", coordinates: [[[-46.8490, -23.3320], [-46.8360, -23.3320], [-46.8360, -23.3415], [-46.8490, -23.3415], [-46.8490, -23.3320]]] }
      },
      {
        type: "Feature",
        properties: { id: "risco_polvilho", nome: "Polvilho / Portal · Drenagem Urbana e Taludes", bairro: "Polvilho", tipo: "Hidrológico e Geológico", grau: "G2/G3 — Médio a Alto (Referencial)", cor: "#eab308", desc: "Área urbana adensada sujeita a enxurradas rápidas, alagamentos e pontos de talude no Polvilho." },
        geometry: { type: "Polygon", coordinates: [[[-46.8530, -23.4040], [-46.8380, -23.4040], [-46.8380, -23.4165], [-46.8530, -23.4165], [-46.8530, -23.4040]]] }
      },
      {
        type: "Feature",
        properties: { id: "risco_ponunduva", nome: "Ponunduva · Encostas e Serra", bairro: "Ponunduva", tipo: "Geológico (Escorregamento) e Florestal", grau: "G3 — Alto (Referencial)", cor: "#dc2626", desc: "Setor serrano e de encostas com vegetação em Ponunduva (monitorado pela Estação 3)." },
        geometry: { type: "Polygon", coordinates: [[[-46.9270, -23.3220], [-46.9100, -23.3220], [-46.9100, -23.3365], [-46.9270, -23.3365], [-46.9270, -23.3220]]] }
      },
      {
        type: "Feature",
        properties: { id: "risco_km43", nome: "KM 43 / Anhanguera · Encostas e Mata", bairro: "KM 43", tipo: "Geológico (Taludes Rodoviários e Encostas)", grau: "G3 — Alto (Referencial)", cor: "#ea580c", desc: "Trecho de serra e taludes ao longo do eixo KM 43 / Anhanguera (monitorado pela Estação 4)." },
        geometry: { type: "Polygon", coordinates: [[[-46.8710, -23.3080], [-46.8560, -23.3080], [-46.8560, -23.3200], [-46.8710, -23.3200], [-46.8710, -23.3080]]] }
      },
      {
        type: "Feature",
        properties: { id: "risco_natura_rio", nome: "Calha do Rio Juquery · Setor Natura / Centro", bairro: "Cajamar Centro / Natura", tipo: "Hidrológico (Inundação)", grau: "Risco Hidrológico (Régua Natura)", cor: "#0284c7", desc: "Trecho monitorado pela régua de nível Natura no eixo do Rio Juquery." },
        geometry: { type: "Polygon", coordinates: [[[-46.8420, -23.3950], [-46.8280, -23.3950], [-46.8280, -23.4050], [-46.8420, -23.4050], [-46.8420, -23.3950]]] }
      }
    ]
  };

  function carregarGeoJsonPersonalizado() {
    try {
      var salvo = JSON.parse(localStorage.getItem("cajamar:areas_risco_custom:v1") || "null");
      if (salvo && salvo.type === "FeatureCollection" && Array.isArray(salvo.features)) return salvo;
    } catch (e) {}
    return null;
  }

  function obterGeoJsonAreasRisco() {
    var custom = carregarGeoJsonPersonalizado();
    if (!custom) return AREAS_RISCO_CAJAMAR;
    return {
      type: "FeatureCollection",
      features: AREAS_RISCO_CAJAMAR.features.concat(custom.features)
    };
  }

  function verificarIntersecaoRisco(lon, lat) {
    if (typeof Geo === "undefined" || !Geo.pontoDentro) return [];
    var col = obterGeoJsonAreasRisco();
    return (col.features || []).filter(function (f) {
      return Geo.pontoDentro(lon, lat, f);
    }).map(function (f) { return f.properties || {}; });
  }

  function desenharAreasRiscoNoMapa() {
    if (!layerRisco || typeof L === "undefined") return;
    layerRisco.clearLayers();
    var col = obterGeoJsonAreasRisco();
    (col.features || []).forEach(function (feat) {
      var pr = feat.properties || {};
      var cor = pr.cor || "#ea580c";
      var g = L.geoJSON(feat, {
        style: { color: cor, weight: 2, dashArray: "5 4", fillColor: cor, fillOpacity: 0.18 }
      });
      var pop = el("div");
      pop.appendChild(el("b", "", "⚠️ " + (pr.nome || "Setor de Risco Mapeado")));
      pop.appendChild(el("br"));
      pop.appendChild(el("small", "", "Tipo: " + (pr.tipo || "Geológico/Hidrológico") + " · Grau: " + (pr.grau || "Referencial")));
      if (pr.desc) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "", pr.desc));
      }
      var btnVist = el("button", "btn small", "🚨 Abrir Vistoria neste Setor");
      btnVist.type = "button";
      btnVist.style.marginTop = "6px";
      btnVist.style.minHeight = "28px";
      btnVist.style.padding = "2px 8px";
      btnVist.onclick = function () { P.desliz.abrirOcorrencia(pr.nome || pr.bairro || "Setor de Risco"); };
      pop.appendChild(el("br"));
      pop.appendChild(btnVist);
      g.bindPopup(pop);
      g.bindTooltip("⚠️ " + (pr.nome || "Área de Risco") + " (" + (pr.grau || "Referencial") + ")", { sticky: true });
      g.addTo(layerRisco);
    });
  }

  var layerLimite = null, limiteEnquadrado = false;
  function desenharLimite() {
    if (!layerLimite || typeof L === "undefined") return;
    layerLimite.clearLayers();
    var est = typeof Municipio !== "undefined" ? Municipio.dados() : null;
    var msg = $("imsg");
    if (!est || !est.geo) { if (msg) msg.textContent = est && est.carregado ? "Não foi possível carregar o limite oficial do município (IBGE) agora." : ""; return; }
    var tip = el("div");
    tip.appendChild(el("b", "", "Município de Cajamar"));
    tip.appendChild(el("br"));
    tip.appendChild(el("small", "", "Limite oficial (IBGE)" + (est.populacao ? " · " + est.populacao.toLocaleString("pt-BR") + " habitantes (Censo 2022)" : "")));
    var camadaLimite = L.geoJSON(est.geo, { style: { color: "#1d4ed8", weight: 4, dashArray: "9 6", fillColor: "#2563eb", fillOpacity: 0.04 } })
      .bindTooltip(tip, { sticky: true }).addTo(layerLimite);
    // na primeira vez, enquadra o mapa no município (sem aproximar demais)
    if (!limiteEnquadrado && map) { limiteEnquadrado = true; map.fitBounds(camadaLimite.getBounds(), { padding: [30, 30], maxZoom: 11 }); }
    if (msg) {
      var partes = ["Linha tracejada azul: limite oficial do município (IBGE)."];
      if (est.populacao) partes.push("População: " + est.populacao.toLocaleString("pt-BR") + " (Censo 2022)");
      if (est.densidade) partes.push("densidade: " + est.densidade.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " hab/km²");
      msg.textContent = partes.join(" · ");
    }
  }
  document.addEventListener("cajamar:municipio", function () { desenharLimite(); atualizarPontosCajamarNoMapa(); });

  var PONTOS_CAJAMAR = [
    // Coordenadas informadas pela Defesa Civil de Cajamar (10/11/2026). Os slots est1 a est4 seguem a numeração das estações.
    { nome: "Jordanésia · Pluviômetro (Estação 1)", lat: -23.335132, lon: -46.825585, cor: "#c2410c", tipo: "Pluviômetro / Área de Encosta", slotId: "est1" },
    { nome: "Polvilho · Pluviômetro (Estação 2)", lat: -23.410408, lon: -46.845375, cor: "#c2410c", tipo: "Pluviômetro / Área Urbana", slotId: "est2" },
    { nome: "Ponunduva · Pluviômetro (Estação 3)", lat: -23.329440, lon: -46.918672, cor: "#c2410c", tipo: "Pluviômetro / Encostas e Zona Rural", slotId: "est3" },
    { nome: "KM 43 · Pluviômetro (Estação 4)", lat: -23.314125, lon: -46.8635147, cor: "#c2410c", tipo: "Pluviômetro / Encostas e Mata", slotId: "est4" },
    { nome: "Jordanésia · Pluviométrica e Nível", lat: -23.336754, lon: -46.842581, cor: "#0284c7", tipo: "Pluviométrica e Nível do rio (régua)", slotId: "regua" },
    { nome: "Natura · Pluviométrica e Nível", lat: -23.400109, lon: -46.834746, cor: "#0284c7", tipo: "Pluviométrica e Nível do rio (régua)", slotId: "regua2" },
    { nome: "Base Defesa Civil", lat: -23.407150, lon: -46.858613, cor: "#b91c1c", tipo: "Base Operacional COMPDEC", slotId: null }
  ];

  function atualizarPontosCajamarNoMapa() {
    if (!layerPontos || typeof L === "undefined") return;
    layerPontos.clearLayers();
    var banco = (typeof Estacao !== "undefined") ? Estacao.carregarBanco() : null;
    var cotas = (typeof Estacao !== "undefined") ? Estacao.carregarCotasRio() : null;

    PONTOS_CAJAMAR.forEach(function (pt) {
      var corPino = pt.cor;
      var raioPino = pt.slotId ? 8 : 6;
      var sl = banco && pt.slotId && banco.slots ? banco.slots[pt.slotId] : null;
      var datas = sl && sl.dias ? Object.keys(sl.dias).sort() : [];
      var ultData = datas.length ? datas[datas.length - 1] : null;
      var dUlt = ultData ? sl.dias[ultData] : null;

      var avDesl = null;
      var avRio = null;
      if (typeof Estacao !== "undefined" && Estacao.ehSlotNivel(pt.slotId) && dUlt && dUlt.nvMax !== null && typeof Estacao !== "undefined") {
        avRio = Estacao.avaliarNivelRio(dUlt.nvMax, dUlt.nvDelta, cotas, Estacao.qualidadeNivel(dUlt));
        corPino = avRio.corFundo;
      } else if (pt.slotId && dUlt && typeof Deslizamento !== "undefined") {
        avDesl = Deslizamento.avaliarDiaEstacao(sl.dias, ultData, sl.estacao || pt.nome);
        if (avDesl) corPino = avDesl.corFundo;
      } else if (P.desliz.ultima() && pt.tipo.indexOf("Encosta") > -1) {
        avDesl = P.desliz.ultima();
        if (avDesl.conclusivo && avDesl.nivel >= 1) corPino = avDesl.corFundo;
      }

      var estMun = typeof Municipio !== "undefined" ? Municipio.dados() : null;
      var foraDoLimite = !!(estMun && estMun.geo && !Geo.pontoDentro(pt.lon, pt.lat, estMun.geo));
      var circ = L.circleMarker([pt.lat, pt.lon], {
        radius: raioPino,
        dashArray: foraDoLimite ? "3 3" : null,
        color: foraDoLimite ? "#dc2626" : "#0f172a",
        fillColor: corPino,
        fillOpacity: 0.92,
        weight: 2
      });

      var pop = el("div");
      pop.appendChild(el("b", "", "📍 " + (sl && sl.estacao ? sl.estacao + " (" + pt.nome + ")" : pt.nome)));
      pop.appendChild(el("br"));
      pop.appendChild(el("small", "", pt.tipo));

      if (avRio && dUlt) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "", "🌊 " + avRio.icone + " " + avRio.estado + " [" + ultData.slice(8, 10) + "/" + ultData.slice(5, 7) + "]"));
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "", "Nível Máx: " + dUlt.nvMax.toFixed(2).replace(".", ",") + " m · Δ: +" + Math.round((dUlt.nvDelta || 0) * 100) + " cm"));
      } else if (avDesl) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "", "⛰️ Indicador referencial (não oficial): " + avDesl.icone + " " + avDesl.estado));
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "", "1h: " + Deslizamento.fmtMm(avDesl.mm1h) + " mm · 24h: " + Deslizamento.fmtMm(avDesl.mm24h) + " mm · 168h: " + Deslizamento.fmtMm(avDesl.mm168h) + " mm"));
      }

      if (foraDoLimite) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "err", "⚠ Esta coordenada está a " + Geo.distanciaBordaKm(pt.lon, pt.lat, estMun.geo).toFixed(1).replace(".", ",") + " km FORA do limite do município (IBGE): confira o local."));
      }
      var btnOc = el("button", "btn small", "🚨 Abrir Vistoria aqui");
      btnOc.type = "button";
      btnOc.style.marginTop = "6px";
      btnOc.style.minHeight = "28px";
      btnOc.style.padding = "2px 8px";
      btnOc.onclick = function () { P.desliz.abrirOcorrencia(pt.nome); };
      pop.appendChild(el("br"));
      pop.appendChild(btnOc);

      circ.bindPopup(pop);
      circ.bindTooltip("<b>" + pt.nome + "</b><br><small>" + (avRio ? avRio.icone + " " + avRio.estado : avDesl ? avDesl.icone + " " + avDesl.estado : pt.tipo) + "</small>", { direction: "top" });
      layerPontos.addLayer(circ);
    });
  }

  function inicializarMapa() {
    if (map || typeof L === "undefined") return;
    map = L.map("mapa", { zoomControl: true }).setView([LAT, LON], 10);
    var camadaRuas = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 14, attribution: "© OpenStreetMap" });
    var camadaSatelite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 14, attribution: "Tiles © Esri" });
    var camadaRelevo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 14, attribution: "© OpenTopoMap" });
    camadaRuas.addTo(map);

    // Camadas de Satélite NASA GIBS / NOAA / CPTEC (tempo real / quase real, sem necessidade de chave)
    camadaGoesGeo = L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_GeoColor/default/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.jpg", {
      opacity: 0.72, maxNativeZoom: 7, maxZoom: 14, attribution: "NASA GIBS / NOAA GOES-East (GOES-16/19)"
    });
    camadaGoesIr = L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.jpg", {
      opacity: 0.72, maxNativeZoom: 6, maxZoom: 14, attribution: "NASA GIBS / GOES-East Banda 13 IR (10.3 µm)"
    });
    camadaViirsSnpp = L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg", {
      opacity: 0.78, maxNativeZoom: 9, maxZoom: 14, attribution: "NASA GIBS / Suomi-NPP VIIRS (NPP-375)"
    });
    camadaViirsNoaa20 = L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg", {
      opacity: 0.78, maxNativeZoom: 9, maxZoom: 14, attribution: "NASA GIBS / NOAA-20 VIIRS"
    });
    // Camadas extras da NASA GIBS (sem chave). Todas são imagem de satélite ou estimativa por satélite, não medição local.
    var gibs = function (id, nivel, ext, op, atrib) {
      return L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/" + id + "/default/default/GoogleMapsCompatible_Level" + nivel + "/{z}/{y}/{x}." + ext, {
        opacity: op, maxNativeZoom: nivel, maxZoom: 14, attribution: "NASA GIBS / " + atrib
      });
    };
    extrasGibs = {
      "🌧️ Estimativa de chuva por satélite (GPM IMERG)": gibs("IMERG_Precipitation_Rate", 6, "png", 0.7, "GPM IMERG (estimativa, pixel ~10 km, atraso de horas)"),
      "☁️ GOES-East Visível (Banda 2, 1 km, só de dia)": gibs("GOES-East_ABI_Band2_Red_Visible_1km", 7, "png", 0.8, "NOAA GOES-East ABI Banda 2"),
      "🌫️ GOES-East Poeira e fumaça": gibs("GOES-East_ABI_Dust", 7, "png", 0.7, "NOAA GOES-East ABI Dust"),
      "🌐 GOES-East Massas de ar": gibs("GOES-East_ABI_Air_Mass", 6, "png", 0.7, "NOAA GOES-East ABI Air Mass"),
      "🔥 GOES-East Pontos quentes (FireTemp)": gibs("GOES-East_ABI_FireTemp", 7, "png", 0.85, "NOAA GOES-East ABI FireTemp"),
      "🛰️ Terra MODIS (cor real, diária)": gibs("MODIS_Terra_CorrectedReflectance_TrueColor", 9, "jpg", 0.85, "Terra MODIS"),
      "🛰️ Aqua MODIS (cor real, diária)": gibs("MODIS_Aqua_CorrectedReflectance_TrueColor", 9, "jpg", 0.85, "Aqua MODIS"),
      "🛰️ NOAA-21 VIIRS (cor real, diária)": gibs("VIIRS_NOAA21_CorrectedReflectance_TrueColor", 9, "jpg", 0.85, "NOAA-21 VIIRS")
    };
    camadaTermicaNasa = L.tileLayer.wms("https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi", {
      layers: "MODIS_Combined_Thermal_Anomalies_All,VIIRS_SNPP_Thermal_Anomalies_375m_All,VIIRS_NOAA20_Thermal_Anomalies_375m_All,VIIRS_NOAA21_Thermal_Anomalies_375m_All",
      format: "image/png",
      transparent: true,
      opacity: 0.85,
      attribution: "NASA GIBS FIRMS (VIIRS 375m NOAA-20/21/S-NPP & MODIS)"
    });

    layerLimite = L.layerGroup().addTo(map);
    layerRisco = L.layerGroup().addTo(map);
    layerPontos = L.layerGroup().addTo(map);
    desenharLimite();
    desenharAreasRiscoNoMapa();
    atualizarPontosCajamarNoMapa();
    layerAvisos = L.layerGroup().addTo(map);
    layerFogo = L.layerGroup().addTo(map);

    L.control.layers(
      { "Ruas": camadaRuas, "Satélite (Base Esri)": camadaSatelite, "Relevo/Topografia": camadaRelevo },
      Object.assign({
        "🗺️ Limite do município (IBGE)": layerLimite,
        "⚠️ Setores de Risco (Encostas G1–G4 e Várzea do Juquery)": layerRisco,
        "📍 Estações, Rio e Encostas de Cajamar": layerPontos,
        "⚠️ Áreas dos avisos do INMET": layerAvisos,
        "🔥 Focos de Calor INPE (BDQueimadas)": layerFogo,
        "🔥 Anomalias Térmicas NASA (VIIRS/MODIS)": camadaTermicaNasa,
        "🛰️ Satélite GOES-East GeoColor (GOES-16/19)": camadaGoesGeo,
        "🌡️ Satélite GOES-East Infravermelho (Banda 13)": camadaGoesIr,
        "🛰️ Satélite Suomi-NPP (NPP-375 TrueColor)": camadaViirsSnpp,
        "🛰️ Satélite NOAA-20 (VIIRS TrueColor)": camadaViirsNoaa20
      }, extrasGibs),
      { position: "topright" }
    ).addTo(map);
  }

  function show(i) {
    if (!layers.length || !frames[i]) return;
    if (layers[cur]) layers[cur].setOpacity(0);
    cur = i;
    if (modoMapaAtual === "radar") layers[cur].setOpacity(0.7);
    $("slider").value = i;
    var hora = new Date(frames[i].time * 1000).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    var ehFuturo = i >= pastCount;
    var rt = $("rt"); rt.textContent = hora + " ";
    rt.appendChild(el("span", "badge-frame " + (ehFuturo ? "futuro" : "passado"), ehFuturo ? "Projeção (Nowcast)" : "Chuva detectada"));
  }

  function play(on) {
    clearInterval(timer); timer = null;
    $("play").textContent = on ? "Pausar" : "Reproduzir";
    if (on && modoMapaAtual === "radar" && frames.length) {
      timer = setInterval(function () { show((cur + 1) % frames.length); }, 700);
    }
  }

  function alternarModoMapa(modo) {
    inicializarMapa();
    if (!map) return;
    modoMapaAtual = modo;
    var botoes = document.querySelectorAll(".modo-mapa");
    for (var i = 0; i < botoes.length; i++) {
      if (botoes[i].getAttribute("data-modo") === modo) botoes[i].classList.add("ativo-modo");
      else botoes[i].classList.remove("ativo-modo");
    }
    // Oculta ou mostra quadros do radar de chuva
    if (modo !== "radar") {
      play(false);
      layers.forEach(function (l) { l.setOpacity(0); });
      if ($("radarControles")) $("radarControles").hidden = true;
    } else {
      if ($("radarControles")) $("radarControles").hidden = false;
      if (layers[cur]) layers[cur].setOpacity(0.7);
      play(true);
    }

    // Remove camadas de satélite automáticas antes de ativar a do modo selecionado
    [camadaGoesGeo, camadaGoesIr, camadaTermicaNasa].forEach(function (c) {
      if (c && map.hasLayer(c)) map.removeLayer(c);
    });

    var m = $("rmsg");
    if (modo === "goes_geocolor") {
      if (camadaGoesGeo) camadaGoesGeo.addTo(map);
      if (m) m.textContent = "Satélite GOES-East (GOES-16 / GOES-19) GeoColor ativo — cobertura de nuvens sobre Cajamar e Sudeste (NASA GIBS / NOAA).";
    } else if (modo === "goes_ir") {
      if (camadaGoesIr) camadaGoesIr.addTo(map);
      if (m) m.textContent = "Satélite GOES-East Banda 13 (infravermelho, 10,3 µm) ativo. Mostra a TEMPERATURA DO TOPO da nuvem, não a chuva: cirros e bigornas são frios e podem não chover (virga), e a chuva de nuvens baixas (garoa, chuva orográfica na serra) quase não aparece fria. Confirme no radar e nos pluviômetros antes de concluir. A imagem da NASA GIBS pode ter atraso de 30 min ou mais.";
    } else if (modo === "fogo_sat") {
      if (camadaTermicaNasa) camadaTermicaNasa.addTo(map);
      if (layerFogo && !map.hasLayer(layerFogo)) layerFogo.addTo(map);
      if (m) m.textContent = "Monitoramento de Fogo por Satélite ativo: Focos INPE BDQueimadas + Anomalias Térmicas NASA (VIIRS 375m NOAA-20/21/NPP-375 e MODIS).";
    } else if (modo === "pontos_cajamar") {
      atualizarPontosCajamarNoMapa();
      desenharAreasRiscoNoMapa();
      if (layerPontos && !map.hasLayer(layerPontos)) layerPontos.addTo(map);
      if (layerRisco && !map.hasLayer(layerRisco)) layerRisco.addTo(map);
      map.setView([LAT, LON], 12);
      if (m) m.textContent = "Pontos monitorados e Setores de Risco de Cajamar: clique em qualquer marcador ou polígono (Jordanésia, Polvilho, Ponunduva, KM 43, Natura ou Base da Defesa Civil) para ver o indicador referencial, o nível do rio e abrir vistoria.";
    } else if (modo === "areas_risco") {
      desenharAreasRiscoNoMapa();
      if (layerRisco && !map.hasLayer(layerRisco)) layerRisco.addTo(map);
      map.setView([LAT, LON], 12);
      if (m) m.textContent = "Polígonos referenciais de Áreas de Risco Geológico (encostas G2/G3) e Hidrológico (várzea de inundação do Rio Juquery) em Cajamar. Você também pode importar um arquivo GeoJSON abaixo.";
    } else {
      if (m && frames.length) {
        m.textContent = pastCount + " quadros passados (chuva detectada) + " + (frames.length - pastCount) + " de projeção (nowcast).";
      }
    }
  }

  var botoesModo = document.querySelectorAll(".modo-mapa");
  for (var bm = 0; bm < botoesModo.length; bm++) {
    botoesModo[bm].onclick = function () {
      alternarModoMapa(this.getAttribute("data-modo"));
    };
  }

  async function radar() {
    var m = $("rmsg");
    if (typeof L === "undefined") {
      Fontes.marcarErro("radar", "biblioteca do mapa não carregou");
      m.textContent = "Mapa indisponível (biblioteca não carregou). Use o atalho do RainViewer.";
      return;
    }
    inicializarMapa();
    try {
      var r = await Fontes.consultar("radar", "https://api.rainviewer.com/public/weather-maps.json", function (x) { return x && x.host && x.radar; });
      if (r.antigo) { Fontes.marcarErro("radar", "sem resposta nova"); throw new Error("sem resposta nova"); }
      var j = r.dados;
      host = j.host;
      var pastFrames = j.radar.past || [];
      var nowcastFrames = j.radar.nowcast || [];
      pastCount = pastFrames.length;
      frames = pastFrames.concat(nowcastFrames);
      if (!frames.length) throw new Error("sem quadros");

      desenharAvisosNoMapa();
      layers.forEach(function (l) { map.removeLayer(l); }); layers = [];
      frames.forEach(function (f) {
        var l = L.tileLayer(host + f.path + "/256/{z}/{x}/{y}/2/1_1.png", { opacity: 0, maxNativeZoom: 7, maxZoom: 14 });
        l.addTo(map); layers.push(l);
      });
      var s = $("slider"); s.max = frames.length - 1; cur = 0;
      var quadroInicial = pastCount > 0 ? pastCount - 1 : frames.length - 1;
      show(quadroInicial);
      if (modoMapaAtual === "radar") {
        play(true);
        m.textContent = pastFrames.length + " quadros passados (chuva detectada) + " + nowcastFrames.length + " de projeção (nowcast).";
      }
    } catch (e) {
      if (modoMapaAtual === "radar") {
        m.textContent = "Não foi possível carregar o radar de chuva agora. Você ainda pode usar os modos de Satélite GOES e Focos de Fogo acima.";
      }
    }
  }

  function desenharFocosNoMapa(listaFiltrada) {
    inicializarMapa();
    if (!layerFogo || typeof L === "undefined") return;
    layerFogo.clearLayers();
    listaFiltrada.forEach(function (f) {
      var cor = f.emCajamar || f.distanciaKm <= 12 ? "#dc2626" : f.distanciaKm <= 30 ? "#ea580c" : "#f59e0b";
      var raio = f.emCajamar || f.distanciaKm <= 12 ? 8 : 6;
      var m = L.circleMarker([f.lat, f.lon], {
        radius: raio,
        color: "#7f1d1d",
        fillColor: cor,
        fillOpacity: 0.9,
        weight: 2
      });
      var pop = el("div");
      pop.appendChild(el("b", "", "🔥 Foco de Calor — " + f.municipio));
      pop.appendChild(el("br"));
      pop.appendChild(el("small", "", "Satélite: " + f.rotuloSat + " (" + f.satelite + ")"));
      pop.appendChild(el("br"));
      pop.appendChild(el("small", "", "Detecção (BRT): " + f.dataHoraBrt + " · Distância de Cajamar: " + f.distanciaKm.toFixed(1).replace(".", ",") + " km"));
      if (f.frp !== null || f.riscoFogo !== null) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "",
          (f.frp !== null ? "FRP: " + f.frp.toFixed(1) + " MW " : "") +
          (f.riscoFogo !== null ? "· Risco Fogo INPE: " + f.riscoFogo.toFixed(2) : "") +
          (f.diasSemChuva !== null ? " · " + f.diasSemChuva + " dia(s) s/ chuva" : "")
        ));
      }
      var zonasFoco = verificarIntersecaoRisco(f.lon, f.lat);
      if (zonasFoco.length) {
        pop.appendChild(el("br"));
        pop.appendChild(el("small", "err", "⚠️ DENTRO DE SETOR DE RISCO MAPEADO: " + zonasFoco.map(function (z) { return z.nome; }).join(", ")));
      }
      m.bindPopup(pop);
      m.bindTooltip("🔥 " + f.municipio + " · " + f.rotuloSat + " (" + f.distanciaKm.toFixed(0) + " km)", { direction: "top" });
      layerFogo.addLayer(m);
    });
  }

  function focarFocoNoMapa(f) {
    inicializarMapa();
    if (!map) return;
    if (layerFogo && !map.hasLayer(layerFogo)) layerFogo.addTo(map);
    var card = $("mapaCard");
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView([f.lat, f.lon], 12);
    layerFogo.eachLayer(function (l) {
      if (l.getLatLng && Math.abs(l.getLatLng().lat - f.lat) < 0.0005 && Math.abs(l.getLatLng().lng - f.lon) < 0.0005) {
        l.openPopup();
      }
    });
  }

  // Controles do mapa: GPS e Tela Cheia
  var marcadorGps = null;
  if ($("btnGps")) {
    $("btnGps").onclick = function () {
      if (!navigator.geolocation) { alert("Geolocalização não suportada no seu navegador."); return; }
      var b = this; b.disabled = true; b.textContent = "📍 Localizando…";
      navigator.geolocation.getCurrentPosition(function (pos) {
        b.disabled = false; b.textContent = "📍 Onde estou";
        var lat = pos.coords.latitude, lon = pos.coords.longitude;
        if (!map) return;
        if (marcadorGps) map.removeLayer(marcadorGps);
        marcadorGps = L.circleMarker([lat, lon], {
          radius: 8, color: "#2563eb", fillColor: "#3b82f6", fillOpacity: 1, weight: 3
        }).addTo(map).bindPopup("<b>Sua localização</b><br>Precisão: ~" + Math.round(pos.coords.accuracy) + " m").openPopup();
        map.setView([lat, lon], 12);
      }, function () {
        b.disabled = false; b.textContent = "📍 Onde estou";
        alert("Não foi possível obter sua localização. Verifique as permissões de GPS.");
      }, { enableHighAccuracy: true, timeout: 10000 });
    };
  }

  if ($("btnFull")) {
    $("btnFull").onclick = function () {
      var card = $("mapaCard");
      if (!document.fullscreenElement) {
        if (card.requestFullscreen) card.requestFullscreen();
        else if (card.webkitRequestFullscreen) card.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    };
    document.addEventListener("fullscreenchange", function () {
      if ($("btnFull")) $("btnFull").textContent = document.fullscreenElement ? "Sair da tela cheia" : "Tela cheia";
      if (map) setTimeout(function () { map.invalidateSize(); }, 200);
    });
  }

  $("play").onclick = function () { play(!timer); };
  $("slider").oninput = function () { play(false); show(+this.value); };

  if ($("btnImportarGeoRisco") && $("arqGeoRisco")) {
    $("btnImportarGeoRisco").onclick = function () { $("arqGeoRisco").click(); };
    $("arqGeoRisco").onchange = function () {
      var f = this.files && this.files[0];
      this.value = "";
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var j = JSON.parse(String(rd.result));
          if (!j || j.type !== "FeatureCollection" || !Array.isArray(j.features)) throw new Error("Use um arquivo GeoJSON FeatureCollection válido.");
          localStorage.setItem("cajamar:areas_risco_custom:v1", JSON.stringify(j));
          desenharAreasRiscoNoMapa();
          if ($("rmsg")) $("rmsg").textContent = "" + j.features.length + " polígono(s) de área de risco importado(s) e desenhado(s) no mapa.";
        } catch (e) {
          if ($("rmsg")) $("rmsg").textContent = "Erro ao importar GeoJSON: " + (e && e.message ? e.message : "formato inválido");
        }
      };
      rd.readAsText(f);
    };
  }

  P.mapa = {
    carregarRadar: radar, desenharFocos: desenharFocosNoMapa, focarFoco: focarFocoNoMapa, atualizarPontos: atualizarPontosCajamarNoMapa,
    AREAS_RISCO_CAJAMAR: AREAS_RISCO_CAJAMAR, verificarIntersecaoRisco: verificarIntersecaoRisco,
    definirAvisos: function (dentro, proximos) { avisosMapa = dentro; avisosProximosMapa = proximos; desenharAvisosNoMapa(); }
  };
  window.focarFocoNoMapa = focarFocoNoMapa;
})();
