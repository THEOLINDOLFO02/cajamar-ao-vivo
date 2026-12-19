// Cartão "Chuva observada (CEMADEN)": lê data/cemaden.json, gerado pelo robô do GitHub Actions.
(function (w) {
  "use strict";
  var LIMITE_MIN = 360; // estações com leitura mais velha que isso (em relação à rede) não entram na lista
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }
  function mm(v) { return v === null || v === undefined ? "sem dado" : String(v).replace(".", ",") + " mm"; }
  function dh(ts) { return new Date(ts).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  function atraso(min) {
    if (min === null) return "—";
    if (min < 60) return min + " min";
    return Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : "");
  }
  // Horário do CEMADEN ("dd/mm/aa HH:MM", sem fuso) -> horário de Brasília. Só converte quando a coleta confirmou que o feed está em UTC.
  function paraBrasilia(txt, utc) {
    var m = /^(\d{2})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})$/.exec(String(txt || ""));
    if (!m || !utc) return null;
    var d = new Date(Date.UTC(2000 + +m[3], +m[2] - 1, +m[1], +m[4], +m[5]));
    return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  }
  function nome(s) { return String(s).toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/ (Da|De|Do|Das|Dos) /g, function (m) { return m.toLowerCase(); }); }
  function validar(j) { return !!(j && Array.isArray(j.estacoes) && j.coletadoEm); }

  async function carregar() {
    var B = document.getElementById("cemaden");
    if (!B) return;
    try {
      // 1) Worker da Cloudflare (dado de poucos minutos), se configurado; 2) robô do GitHub (arquivo do site).
      var proxy = String((w.CAJAMAR_CONFIG || {}).cemadenProxy || "").replace(/\/+$/, "");
      var sufixo = "?t=" + Math.floor(Date.now() / 60000);
      var mesmaOrigemProxy = typeof location !== "undefined" && proxy && location.origin === proxy;
      var urls = [];
      if (proxy) {
        urls.push(proxy + "/cemaden");
        if (!mesmaOrigemProxy) urls.push(proxy);
      }
      urls.push("data/cemaden.json" + sufixo);
      urls.push("https://theolindolfo02.github.io/cajamar-ao-vivo/data/cemaden.json" + sufixo);
      var r = null, ultimoRes = null, ultimoErro = null;
      for (var uIdx = 0; uIdx < urls.length; uIdx++) {
        try {
          var tent = await Fontes.consultar("cemaden", urls[uIdx], validar);
          ultimoRes = tent;
          if (tent && !tent.antigo) { r = tent; break; }
        } catch (e) {
          ultimoErro = e;
        }
      }
      if (!r) {
        if (ultimoRes) r = ultimoRes;
        else throw (ultimoErro || new Error("CEMADEN indisponível"));
      }
      var j = r.dados;
      B.textContent = ""; B.className = "";
      if (r.antigo) B.appendChild(el("p", "stale", "Não foi possível atualizar agora. Mostrando dados antigos, coletados em " + dh(r.de) + "."));
      var idadeColeta = Math.round((Date.now() - new Date(j.coletadoEm).getTime()) / 60000);
      B.appendChild(el("p", "mut", "Coletado do CEMADEN em " + dh(j.coletadoEm) + " (há " + atraso(idadeColeta) + "). Leitura mais recente da rede: " + (paraBrasilia(j.referenciaRede, j.fusoConfirmado === true) ? paraBrasilia(j.referenciaRede, true) + " (horário de Brasília; o CEMADEN informa " + j.referenciaRede + " em UTC)." : j.referenciaRede + " (horário informado pelo CEMADEN, sem fuso confirmado).")));
      if (j.fusoConfirmado === false) B.appendChild(el("p", "stale", "Os horários do CEMADEN não trazem fuso e não foi possível confirmar que estão em UTC: a idade das leituras pode estar imprecisa."));
      if (j.leiturasFuturas > 0) B.appendChild(el("p", "mut", j.leiturasFuturas + " estação(ões) da rede informam leitura à frente do horário da coleta (relógio da estação). Essas leituras não definem a “leitura mais recente da rede”."));
      if (idadeColeta > 180) B.appendChild(el("p", "stale", "Coleta com mais de 3 h: a coleta automática do GitHub às vezes atrasa por horas. Para dado em tempo real, confira o site do CEMADEN."));

      var vivas = j.estacoes.filter(function (e) { return e.minutosAntes !== null && e.minutosAntes <= LIMITE_MIN; });
      var paradas = j.estacoes.length - vivas.length;
      var caj = j.estacoes.filter(function (e) { return e.ibge === 3509205; });
      var cajVivas = vivas.filter(function (e) { return e.ibge === 3509205; });
      if (!cajVivas.length) B.appendChild(el("p", "err", "Nenhuma estação de Cajamar com leitura recente no CEMADEN (" + caj.length + " cadastrada(s), todas paradas). A chuva em Cajamar só pode ser avaliada pela estação local ou pelo radar."));

      // Maior acumulado de 72 h entre as estações recentes. Só informa o valor: não há limites municipais
      // definidos para classificar risco, então nada é rotulado como "normal", "atenção" ou "alerta".
      // Resumo do que foi MEDIDO em Cajamar, para o topo do painel e o texto de compartilhamento.
      var obs = { antigo: !!r.antigo, coletadoEm: j.coletadoEm, estacoes: cajVivas.length, h1: null, est1: null, h24: null, est24: null };
      cajVivas.forEach(function (e) {
        if (e.acc.h1 !== null && (obs.h1 === null || e.acc.h1 > obs.h1)) { obs.h1 = e.acc.h1; obs.est1 = e.nome; }
        if (e.acc.h24 !== null && (obs.h24 === null || e.acc.h24 > obs.h24)) { obs.h24 = e.acc.h24; obs.est24 = e.nome; }
      });
      if (typeof document !== "undefined" && typeof CustomEvent !== "undefined") document.dispatchEvent(new CustomEvent("cajamar:observado", { detail: obs }));

      var max72 = null, estMax72 = null;
      vivas.forEach(function (e) {
        if (e.acc.h72 !== null && (max72 === null || e.acc.h72 > max72)) { max72 = e.acc.h72; estMax72 = e; }
      });
      if (max72 !== null) {
        B.appendChild(el("p", "", "Maior acumulado em 72 h entre as estações com leitura recente: " + mm(max72) + " (" + nome(estMax72.cidade) + " · " + estMax72.nome + "). Valor informado pelo CEMADEN, sem classificação de risco."));
      }

      function celulaChuva(v) {
        return el("td", "", mm(v));
      }

      function tabela(lista) {
        var tw = el("div", "tw"), tb = el("table"), th = el("tr");
        ["Estação", "Leitura", "1 h", "24 h", "72 h"].forEach(function (x) { th.appendChild(el("th", "", x)); });
        tb.appendChild(th);
        lista.forEach(function (e) {
          var tr = el("tr");
          tr.appendChild(el("td", "", (e.ibge === 3509205 ? "★ " : "") + nome(e.cidade) + " · " + e.nome));
          tr.appendChild(el("td", "", (paraBrasilia(e.leitura, j.fusoConfirmado === true) ? paraBrasilia(e.leitura, true).slice(6) : e.leitura.slice(9)) + " (−" + atraso(e.minutosAntes) + ")" + (e.leituraFutura ? " ⚠ horário à frente da coleta" : "")));
          tr.appendChild(celulaChuva(e.acc.h1));
          tr.appendChild(celulaChuva(e.acc.h24));
          tr.appendChild(celulaChuva(e.acc.h72));
          tb.appendChild(tr);
        });
        tw.appendChild(tb); return tw;
      }
      // Cajamar à vista; as demais estações da região só ao clicar.
      var outras = vivas.filter(function (e) { return e.ibge !== 3509205; });
      if (cajVivas.length) {
        B.appendChild(tabela(cajVivas));
        if (outras.length) {
          var det = el("details", "mais-acoes");
          det.appendChild(el("summary", "", "Ver outras " + outras.length + " estações da região"));
          det.appendChild(tabela(outras));
          B.appendChild(det);
        }
      } else B.appendChild(tabela(vivas));
      var nota = el("details", "mais-acoes");
      nota.appendChild(el("summary", "", "Como ler esta tabela"));
      nota.appendChild(el("p", "mut", "“sem dado” significa que o CEMADEN não informou o valor (não é zero). Este quadro apenas repassa os números: não classifica risco. " + paradas + " estação(ões) sem leitura recente foram omitidas."));
      B.appendChild(nota);
    } catch (e) {
      var msg = "Chuva observada do CEMADEN indisponível agora. ";
      B.textContent = ""; B.className = "";
      B.appendChild(el("span", "err", msg + "O arquivo é gerado pelo robô do GitHub; ele só existe depois de publicado. Veja o mapa do CEMADEN (mapainterativo.cemaden.gov.br)."));
    }
  }
  w.Cemaden = { carregar: carregar, paraBrasilia: paraBrasilia };
})(window);
