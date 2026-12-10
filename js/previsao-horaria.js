// Painel: previsão hora a hora (gráfico e tabela) e comparativo Hoje x Amanhã. Fonte: Open-Meteo (modelo, não é medição).
(function () {
  "use strict";
  var P = window.Painel;
  if (!P || !document.getElementById("prevHoraria")) return;
  var el = P.el, aviso = P.aviso;
  var NS = "http://www.w3.org/2000/svg";

  var dados = null;                  // { dias: [ {data, h:[24 x {t,chuva,prob,vento,dir,umid}]}, ... ] }
  var estado = { dia: 0, grandeza: "temp", vista: "grafico" };

  var GRANDEZAS = {
    temp:  { rotulo: "Temperatura", unid: "°C",   cor: "var(--org)", campo: "t",     dec: 0 },
    chuva: { rotulo: "Chuva",       unid: "mm",   cor: "var(--bar)", campo: "chuva", dec: 1 },
    vento: { rotulo: "Vento",       unid: "km/h", cor: "var(--ok)",  campo: "vento", dec: 0 },
    umid:  { rotulo: "Umidade",     unid: "%",    cor: "var(--acc)", campo: "umid",  dec: 0 }
  };

  function svg(tag, attrs, pai) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]);
    if (pai) pai.appendChild(n);
    return n;
  }
  function fmt(v, dec) { return v == null ? "–" : v.toFixed(dec).replace(".", ","); }
  function ok(x) { return typeof x === "number" && isFinite(x) ? x : null; }

  // ---------- dados ----------
  function montar(j) {
    var h = j.hourly, dias = [], mapa = {};
    for (var i = 0; i < h.time.length; i++) {
      var d = String(h.time[i]).slice(0, 10), hora = parseInt(String(h.time[i]).slice(11, 13), 10);
      if (!mapa[d]) { mapa[d] = { data: d, h: [] }; dias.push(mapa[d]); }
      mapa[d].h[hora] = {
        t: ok(h.temperature_2m[i]), chuva: ok(h.precipitation[i]), prob: ok(h.precipitation_probability[i]),
        vento: ok(h.wind_speed_10m[i]), dir: ok(h.wind_direction_10m[i]), umid: ok(h.relative_humidity_2m[i])
      };
    }
    return { dias: dias.filter(function (d) { return d.h.length === 24; }), agora: j.current ? String(j.current.time) : "" };
  }
  function serie(dia, campo) { return dia.h.map(function (x) { return x ? x[campo] : null; }); }
  function validos(a) { return a.filter(function (x) { return x != null; }); }
  function resumoDia(dia) {
    var t = validos(serie(dia, "t")), c = validos(serie(dia, "chuva")), v = validos(serie(dia, "vento")), u = validos(serie(dia, "umid"));
    return {
      tmax: t.length ? Math.max.apply(null, t) : null, tmin: t.length ? Math.min.apply(null, t) : null,
      chuva: c.length ? c.reduce(function (a, b) { return a + b; }, 0) : null,
      vento: v.length ? Math.max.apply(null, v) : null, umid: u.length ? Math.max.apply(null, u) : null
    };
  }

  // ---------- gráfico ----------
  // curva suave que não "estoura" entre os pontos (interpolação monotônica)
  function caminho(pts) {
    var n = pts.length; if (n < 2) return "";
    var dx = [], m = [], t = [], i;
    for (i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      var a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { var k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    var d = "M" + pts[0][0].toFixed(1) + "," + pts[0][1].toFixed(1);
    for (i = 0; i < n - 1; i++) {
      var h = dx[i] / 3;
      d += " C" + (pts[i][0] + h).toFixed(1) + "," + (pts[i][1] + t[i] * h).toFixed(1) + " " +
        (pts[i + 1][0] - h).toFixed(1) + "," + (pts[i + 1][1] - t[i + 1] * h).toFixed(1) + " " +
        pts[i + 1][0].toFixed(1) + "," + pts[i + 1][1].toFixed(1);
    }
    return d;
  }
  function escala(min, max, passos) {
    var amp = max - min || 1, bruto = amp / passos, mag = Math.pow(10, Math.floor(Math.log(bruto) / Math.LN10));
    var f = bruto / mag, passo = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
    var lo = Math.floor(min / passo) * passo, hi = Math.ceil(max / passo) * passo;
    if (hi === lo) hi = lo + passo;
    return { lo: lo, hi: hi, passo: passo };
  }

  function desenhar() {
    var caixa = document.getElementById("prevHorariaCorpo");
    caixa.textContent = "";
    if (!dados || !dados.dias[estado.dia]) { caixa.appendChild(el("p", "mut", "Sem dados para este dia.")); return; }
    if (estado.vista === "tabela") { caixa.appendChild(tabela(dados.dias[estado.dia])); return; }
    caixa.appendChild(grafico(dados.dias[estado.dia]));
  }

  function grafico(dia) {
    var g = GRANDEZAS[estado.grandeza], vals = serie(dia, g.campo), W = Math.max(300, document.getElementById("prevHorariaCorpo").clientWidth || 640), H = 290;
    var estreito = W < 560, passoRot = estreito ? 4 : 2;
    var m = { l: 40, r: 14, t: 30, b: 34 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var v = validos(vals), min = estado.grandeza === "chuva" || estado.grandeza === "vento" ? 0 : Math.min.apply(null, v), max = Math.max.apply(null, v);
    if (estado.grandeza === "umid") { min = Math.min(min, 40); max = 100; }
    if (estado.grandeza === "chuva") max = Math.max(max, 1);
    var esc = escala(min, max, 4);
    function X(i) { return m.l + (iw * (i + 0.5)) / 24; }
    function Y(val) { return m.t + ih - ((val - esc.lo) / (esc.hi - esc.lo)) * ih; }

    var s = svg("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", height: H, role: "img", "class": "ph-svg",
      "aria-label": g.rotulo + " por hora em " + dia.data.split("-").reverse().join("/") + ". Os mesmos valores estão na vista Tabela." });
    var defs = svg("defs", {}, s), gr = svg("linearGradient", { id: "phGrad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    svg("stop", { offset: "0%", "stop-color": g.cor, "stop-opacity": ".28" }, gr);
    svg("stop", { offset: "100%", "stop-color": g.cor, "stop-opacity": "0" }, gr);

    // grade e eixo Y
    for (var yv = esc.lo; yv <= esc.hi + esc.passo / 1000; yv += esc.passo) {
      svg("line", { x1: m.l, x2: W - m.r, y1: Y(yv), y2: Y(yv), "class": "ph-grade" }, s);
      var ty = svg("text", { x: m.l - 8, y: Y(yv) + 4, "text-anchor": "end", "class": "ph-eixo" }, s); ty.textContent = Math.round(yv * 10) / 10;
    }
    // eixo X
    for (var i = 0; i < 24; i += passoRot) {
      var tx = svg("text", { x: X(i), y: H - 10, "text-anchor": "middle", "class": "ph-eixo" }, s);
      tx.textContent = (i < 10 ? "0" : "") + i + ":00";
    }
    // marca da hora atual
    var hoje = dia.data === dados.agora.slice(0, 10);
    if (hoje) {
      var ha = parseInt(dados.agora.slice(11, 13), 10);
      svg("line", { x1: X(ha), x2: X(ha), y1: m.t - 6, y2: m.t + ih, "class": "ph-agora" }, s);
      var tl = svg("text", { x: X(ha), y: m.t - 12, "text-anchor": "middle", "class": "ph-agora-t" }, s); tl.textContent = "agora";
    }

    if (estado.grandeza === "chuva") {
      var bw = Math.max(4, Math.min(22, iw / 24 - 5));
      vals.forEach(function (val, k) {
        if (val == null) return;
        var h = Math.max(val > 0 ? 2 : 0, m.t + ih - Y(val));
        var r = svg("rect", { x: X(k) - bw / 2, y: m.t + ih - h, width: bw, height: h, rx: 2, fill: g.cor, "fill-opacity": ".85" }, s);
        var p = dia.h[k].prob;
        svg("title", {}, r).textContent = (k < 10 ? "0" : "") + k + ":00 · " + fmt(val, 1) + " mm" + (p != null ? " · probabilidade " + Math.round(p) + "%" : "");
        if (val > 0 && k % passoRot === 0 || val >= 2) {
          var tv = svg("text", { x: X(k), y: m.t + ih - h - 6, "text-anchor": "middle", "class": "ph-valor", style: "fill:" + g.cor }, s); tv.textContent = fmt(val, 1);
        }
      });
    } else {
      var pts = [];
      vals.forEach(function (val, k) { if (val != null) pts.push([X(k), Y(val)]); });
      var linha = caminho(pts);
      svg("path", { d: linha + " L" + pts[pts.length - 1][0] + "," + (m.t + ih) + " L" + pts[0][0] + "," + (m.t + ih) + " Z", fill: "url(#phGrad)" }, s);
      svg("path", { d: linha, fill: "none", stroke: g.cor, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }, s);
      vals.forEach(function (val, k) {
        if (val == null) return;
        var c = svg("circle", { cx: X(k), cy: Y(val), r: k % passoRot === 0 ? 3.4 : 2, fill: "var(--card)", stroke: g.cor, "stroke-width": 2 }, s);
        svg("title", {}, c).textContent = (k < 10 ? "0" : "") + k + ":00 · " + fmt(val, g.dec) + " " + g.unid;
        if (k % passoRot === 0) {
          var tv = svg("text", { x: X(k), y: Y(val) - 10, "text-anchor": "middle", "class": "ph-valor", style: "fill:" + g.cor }, s);
          tv.textContent = fmt(val, g.dec) + (estado.grandeza === "temp" ? "°" : estado.grandeza === "umid" ? "%" : "");
        }
        if (estado.grandeza === "vento" && dia.h[k].dir != null && k % passoRot === 0) {
          var a = svg("path", { d: "M0,-7 L4.5,5 L0,2.5 L-4.5,5 Z", "class": "ph-seta", transform: "translate(" + X(k) + "," + (m.t - 8) + ") rotate(" + ((dia.h[k].dir + 180) % 360) + ")" }, s);
          svg("title", {}, a).textContent = "Vento de " + Math.round(dia.h[k].dir) + "°";
        }
      });
    }
    var env = el("div", "ph-grafico"); env.appendChild(s);
    if (estado.grandeza === "chuva") env.appendChild(el("p", "mut ph-nota", "Milímetros por hora. Passe o cursor sobre uma barra para ver a probabilidade de chuva."));
    if (estado.grandeza === "vento") env.appendChild(el("p", "mut ph-nota", "As setas indicam para onde o vento sopra."));
    return env;
  }

  function nomeDir(d) {
    if (d == null) return "–";
    return ["N", "NE", "L", "SE", "S", "SO", "O", "NO"][Math.round(d / 45) % 8];
  }
  function tabela(dia) {
    var t = el("table", "ph-tabela");
    var cap = el("caption", "sr-only", "Previsão hora a hora"); t.appendChild(cap);
    var tr = el("tr"); ["Hora", "Temp.", "Chuva (mm)", "Prob. chuva", "Vento", "Umidade"].forEach(function (x) { var th = el("th", "", x); th.scope = "col"; tr.appendChild(th); });
    var th0 = el("thead"); th0.appendChild(tr); t.appendChild(th0);
    var tb = el("tbody");
    dia.h.forEach(function (x, i) {
      if (!x) return;
      var r = el("tr");
      [(i < 10 ? "0" : "") + i + ":00", fmt(x.t, 0) + "°", fmt(x.chuva, 1), x.prob == null ? "–" : Math.round(x.prob) + "%",
        fmt(x.vento, 0) + " km/h " + nomeDir(x.dir), x.umid == null ? "–" : Math.round(x.umid) + "%"].forEach(function (c) { r.appendChild(el("td", "", c)); });
      if (dia.data === dados.agora.slice(0, 10) && i === parseInt(dados.agora.slice(11, 13), 10)) r.className = "ph-linha-agora";
      tb.appendChild(r);
    });
    t.appendChild(tb);
    var e = el("div", "ph-rolagem"); e.appendChild(t); return e;
  }

  // ---------- comparativo ----------
  function comparativo() {
    var c = document.getElementById("prevComparativo");
    c.textContent = "";
    if (!dados || dados.dias.length < 2) return;
    var a = resumoDia(dados.dias[0]), b = resumoDia(dados.dias[1]);
    c.appendChild(el("h3", "", "Comparativo: hoje e amanhã"));
    var t = el("table", "ph-comp");
    var cab = el("tr"); ["Dado", "Hoje", "Amanhã"].forEach(function (x, i) { var th = el("th", i ? "num" : "", x); th.scope = "col"; cab.appendChild(th); });
    var th0 = el("thead"); th0.appendChild(cab); t.appendChild(th0);
    var tb = el("tbody");
    [["Temperatura máxima", a.tmax, b.tmax, "°", 0], ["Temperatura mínima", a.tmin, b.tmin, "°", 0], ["Chuva acumulada", a.chuva, b.chuva, " mm", 1],
     ["Vento máximo", a.vento, b.vento, " km/h", 0], ["Umidade máxima", a.umid, b.umid, "%", 0]].forEach(function (l) {
      var r = el("tr"); r.appendChild(el("th", "", l[0])); r.firstChild.scope = "row";
      r.appendChild(el("td", "num", fmt(l[1], l[4]) + l[3])); r.appendChild(el("td", "num", fmt(l[2], l[4]) + l[3])); tb.appendChild(r);
    });
    t.appendChild(tb); var e = el("div", "ph-rolagem"); e.appendChild(t); c.appendChild(e);
    c.appendChild(el("p", "ph-resumo", frase(a, b)));
  }
  function frase(a, b) {
    if (a.tmax == null || b.tmax == null) return "";
    var p = [], dt = Math.round(b.tmax) - Math.round(a.tmax);
    p.push(Math.abs(dt) < 1 ? "A temperatura máxima fica parecida amanhã (" + Math.round(b.tmax) + "°C)."
      : "A temperatura máxima " + (dt > 0 ? "sobe" : "cai") + " amanhã, de " + Math.round(a.tmax) + "°C para " + Math.round(b.tmax) + "°C.");
    var dc = (b.chuva || 0) - (a.chuva || 0);
    if ((a.chuva || 0) < 0.5 && (b.chuva || 0) < 0.5) p.push("Sem chuva significativa prevista nos dois dias.");
    else if (Math.abs(dc) < 1) p.push("A chuva prevista é parecida nos dois dias (cerca de " + fmt(b.chuva, 0) + " mm).");
    else p.push("A chuva " + (dc > 0 ? "aumenta" : "diminui") + " amanhã (" + fmt(a.chuva, 0) + " mm hoje, " + fmt(b.chuva, 0) + " mm amanhã).");
    if (Math.abs((b.vento || 0) - (a.vento || 0)) < 3 && Math.abs((b.umid || 0) - (a.umid || 0)) < 4) p.push("Vento e umidade permanecem praticamente iguais.");
    else {
      if (Math.abs((b.vento || 0) - (a.vento || 0)) >= 3) p.push("O vento máximo " + (b.vento > a.vento ? "aumenta" : "diminui") + " para " + fmt(b.vento, 0) + " km/h.");
      if (Math.abs((b.umid || 0) - (a.umid || 0)) >= 4) p.push("A umidade máxima " + (b.umid > a.umid ? "sobe" : "cai") + " para " + fmt(b.umid, 0) + "%.");
    }
    return p.join(" ") + " Dados do modelo Open-Meteo.";
  }

  // ---------- controles ----------
  function marcar(grupo, attr, valor) {
    var bs = document.querySelectorAll(grupo + " button");
    for (var i = 0; i < bs.length; i++) {
      var on = bs[i].getAttribute(attr) === valor;
      bs[i].classList.toggle("ativo-modo", on);
      bs[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
  }
  function ligar() {
    var raiz = document.getElementById("prevHoraria");
    raiz.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-g],button[data-d],button[data-v]");
      if (!b) return;
      if (b.hasAttribute("data-g")) { estado.grandeza = b.getAttribute("data-g"); marcar("#phGrandezas", "data-g", estado.grandeza); }
      if (b.hasAttribute("data-d")) { estado.dia = parseInt(b.getAttribute("data-d"), 10); marcar("#phDias", "data-d", String(estado.dia)); }
      if (b.hasAttribute("data-v")) {
        estado.vista = b.getAttribute("data-v"); marcar("#phVistas", "data-v", estado.vista);
        document.getElementById("phGrandezas").hidden = estado.vista === "tabela";
      }
      desenhar();
    });
    var tmr = null, larg = 0;
    window.addEventListener("resize", function () {
      clearTimeout(tmr);
      tmr = setTimeout(function () {
        var w = document.getElementById("prevHorariaCorpo").clientWidth;
        if (w && w !== larg) { larg = w; if (dados && estado.vista === "grafico") desenhar(); }
      }, 150);
    });
  }

  async function iniciar() {
    var corpo = document.getElementById("prevHorariaCorpo");
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + P.LAT + "&longitude=" + P.LON +
      "&current=temperature_2m&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_direction_10m,relative_humidity_2m" +
      "&forecast_days=2&timezone=America%2FSao_Paulo";
    try {
      var r = await Fontes.consultar("prevhoraria", url, function (j) { return j && j.hourly && j.hourly.time && j.hourly.time.length >= 48 && j.current; });
      dados = montar(r.dados);
      var av = document.getElementById("prevHorariaAviso"); av.textContent = ""; aviso(av, r);
      corpo.classList.remove("carregando");
      desenhar(); comparativo();
    } catch (e) {
      corpo.classList.remove("carregando");
      corpo.textContent = "Não foi possível carregar a previsão hora a hora agora. Tente novamente em alguns minutos.";
    }
  }
  ligar();
  iniciar();
})();
