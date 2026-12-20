// 2.6 Sincronização em Nuvem entre Celulares e Computadores da Equipe + 2.7 Alertas Automáticos via Telegram.
// Funciona em todas as páginas que carregam este módulo (index.html, quadro.html, observacoes.html, historico.html).
(function (w) {
  "use strict";

  var CHAVE_CFG = "cajamar:sync_cfg:v1";
  var CHAVE_OC = "cajamar:ocorrencias:v1";
  var CHAVE_OB = "cajamar:observacoes:v1";
  var CHAVE_COTAS = "cajamar:cotas_rio:v1";
  var CHAVE_RISCO_GEO = "cajamar:areas_risco_custom:v1";
  var CHAVE_AVISOS_TG = "cajamar:tg_avisos_enviados:v1";

  var $ = function (id) { return typeof document !== "undefined" ? document.getElementById(id) : null; };

  // ---------- Banco IndexedDB de Espelho Local para as Estações CSV (protege contra limpeza ou quota do localStorage) ----------
  var DB_EST_NOME = "cajamar_estacoes_idb", DB_EST_STORE = "banco";
  function abrirDbEstacoes() {
    return new Promise(function (resolve) {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      try {
        var req = indexedDB.open(DB_EST_NOME, 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(DB_EST_STORE)) db.createObjectStore(DB_EST_STORE, { keyPath: "id" });
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  async function salvarBancoNoIdb(bancoObj) {
    if (!bancoObj || !bancoObj.slots) return;
    var db = await abrirDbEstacoes();
    if (!db) return;
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(DB_EST_STORE, "readwrite");
        tx.objectStore(DB_EST_STORE).put({ id: "principal", atualizadoEm: Date.now(), banco: bancoObj });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  }
  async function restaurarBancoDoIdbSeVazio() {
    if (typeof Estacao === "undefined" || !Estacao.carregarBanco || !Estacao.salvarBanco) return false;
    var atual = Estacao.carregarBanco();
    var temAlgumDia = Object.keys(atual.slots || {}).some(function (id) {
      return Object.keys((atual.slots[id] && atual.slots[id].dias) || {}).length > 0;
    });
    if (temAlgumDia) {
      // Atualiza o espelho IDB com os dados atuais do localStorage
      salvarBancoNoIdb(atual);
      return false;
    }
    var db = await abrirDbEstacoes();
    if (!db) return false;
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(DB_EST_STORE, "readonly");
        var req = tx.objectStore(DB_EST_STORE).get("principal");
        req.onsuccess = function () {
          var reg = req.result;
          if (reg && reg.banco && reg.banco.slots) {
            var temIdb = Object.keys(reg.banco.slots).some(function (id) {
              return Object.keys((reg.banco.slots[id] && reg.banco.slots[id].dias) || {}).length > 0;
            });
            if (temIdb) {
              Estacao.salvarBanco(reg.banco);
              try { w.dispatchEvent(new StorageEvent("storage", { key: "cajamar:estacoes:v2" })); } catch (e) {}
              resolve(true);
              return;
            }
          }
          resolve(false);
        };
        req.onerror = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  }

  function urlPadraoWorker() {
    if (w.CAJAMAR_CONFIG && w.CAJAMAR_CONFIG.cemadenProxy) {
      return String(w.CAJAMAR_CONFIG.cemadenProxy).replace(/\/+$/, "");
    }
    return "https://cajamar-cemaden.theolindolfo02.workers.dev";
  }

  function lerConfig() {
    try {
      var c = JSON.parse(localStorage.getItem(CHAVE_CFG) || "null");
      if (c && typeof c === "object") {
        var intMin = typeof c.tgIntervaloMin === "number" && isFinite(c.tgIntervaloMin) ? c.tgIntervaloMin : 180;
        return {
          urlWorker: (c.urlWorker || urlPadraoWorker()).replace(/\/+$/, ""),
          sala: String(c.sala || "").trim(),
          autoSync: c.autoSync !== false,
          tgChatId: String(c.tgChatId || "").trim(),
          tgBotToken: String(c.tgBotToken || "").trim(),
          tgIntervaloMin: intMin,
          tgHorariosFixos: String(c.tgHorariosFixos || "").trim()
        };
      }
    } catch (e) {}
    return { urlWorker: urlPadraoWorker(), sala: "", autoSync: true, tgChatId: "", tgBotToken: "", tgIntervaloMin: 180, tgHorariosFixos: "" };
  }

  function salvarConfig(cfg) {
    try {
      var intMin = typeof cfg.tgIntervaloMin === "number" && isFinite(cfg.tgIntervaloMin) ? Math.max(0, Math.round(cfg.tgIntervaloMin)) : 180;
      localStorage.setItem(CHAVE_CFG, JSON.stringify({
        urlWorker: String(cfg.urlWorker || urlPadraoWorker()).replace(/\/+$/, ""),
        sala: String(cfg.sala || "").trim(),
        autoSync: cfg.autoSync !== false,
        tgChatId: String(cfg.tgChatId || "").trim(),
        tgBotToken: String(cfg.tgBotToken || "").trim(),
        tgIntervaloMin: intMin,
        tgHorariosFixos: String(cfg.tgHorariosFixos || "").trim()
      }));
      return true;
    } catch (e) { return false; }
  }

  function montarPacoteLocal() {
    var ocorrencias = [], observacoes = [], cotasRio = null, areasRiscoCustom = null, estacoesResumo = null;
    try { ocorrencias = JSON.parse(localStorage.getItem(CHAVE_OC) || "[]"); } catch (e) {}
    try { observacoes = JSON.parse(localStorage.getItem(CHAVE_OB) || "[]"); } catch (e) {}
    try { cotasRio = JSON.parse(localStorage.getItem(CHAVE_COTAS) || "null"); } catch (e) {}
    try { areasRiscoCustom = JSON.parse(localStorage.getItem(CHAVE_RISCO_GEO) || "null"); } catch (e) {}
    if (typeof Estacao !== "undefined" && Estacao.carregarBanco) {
      try {
        var b = Estacao.carregarBanco();
        if (b && b.slots) {
          estacoesResumo = {};
          Object.keys(b.slots).forEach(function (id) {
            var sl = b.slots[id];
            if (!sl || !sl.dias) return;
            var ds = Object.keys(sl.dias).sort().slice(-400); // mantém histórico salvo completo (até ~400 dias por estação)
            var recorte = {};
            ds.forEach(function (d) { recorte[d] = sl.dias[d]; });
            estacoesResumo[id] = { id: sl.id, rotulo: sl.rotulo, estacao: sl.estacao, sn: sl.sn, ultimoRegistro: sl.ultimoRegistro, codigo: sl.codigo, atualizadoEm: sl.atualizadoEm, dias: recorte };
          });
        }
      } catch (e) {}
    }
    return {
      enviadoEm: new Date().toISOString(),
      ocorrencias: Array.isArray(ocorrencias) ? ocorrencias : [],
      observacoes: Array.isArray(observacoes) ? observacoes : [],
      cotasRio: cotasRio,
      areasRiscoCustom: areasRiscoCustom,
      estacoesResumo: estacoesResumo
    };
  }

  function aplicarPacoteRecebido(dadosRemotos) {
    if (!dadosRemotos || typeof dadosRemotos !== "object") return { ocNovas: 0, obNovas: 0 };
    var ocLoc = [], obLoc = [];
    try { ocLoc = JSON.parse(localStorage.getItem(CHAVE_OC) || "[]"); } catch (e) {}
    try { obLoc = JSON.parse(localStorage.getItem(CHAVE_OB) || "[]"); } catch (e) {}

    var mapaOc = {};
    (Array.isArray(ocLoc) ? ocLoc : []).forEach(function (o) { if (o && o.id) mapaOc[o.id] = o; });
    var ocAntes = Object.keys(mapaOc).length;
    (Array.isArray(dadosRemotos.ocorrencias) ? dadosRemotos.ocorrencias : []).forEach(function (o) {
      if (!o || !o.id) return;
      var ex = mapaOc[o.id];
      if (!ex) { mapaOc[o.id] = o; return; }
      var tRem = Date.parse(o.atualizadoEm || o.criadoEm || o.quando || 0) || 0;
      var tLoc = Date.parse(ex.atualizadoEm || ex.criadoEm || ex.quando || 0) || 0;
      if (tRem >= tLoc) mapaOc[o.id] = o;
    });
    var ocFinais = Object.keys(mapaOc).map(function (k) { return mapaOc[k]; }).sort(function (a, b) {
      return (Date.parse(b.quando || 0) || 0) - (Date.parse(a.quando || 0) || 0);
    });
    try { localStorage.setItem(CHAVE_OC, JSON.stringify(ocFinais)); } catch (e) {}

    var mapaOb = {};
    (Array.isArray(obLoc) ? obLoc : []).forEach(function (o) { if (o && o.id) mapaOb[o.id] = o; });
    var obAntes = Object.keys(mapaOb).length;
    (Array.isArray(dadosRemotos.observacoes) ? dadosRemotos.observacoes : []).forEach(function (o) {
      if (!o || !o.id) return;
      mapaOb[o.id] = o;
    });
    var obFinais = Object.keys(mapaOb).map(function (k) { return mapaOb[k]; }).sort(function (a, b) {
      return String(b.quando || "").localeCompare(String(a.quando || ""));
    });
    try { localStorage.setItem(CHAVE_OB, JSON.stringify(obFinais)); } catch (e) {}

    if (dadosRemotos.cotasRio && typeof Estacao !== "undefined" && Estacao.salvarCotasRio) {
      try { Estacao.salvarCotasRio(dadosRemotos.cotasRio); } catch (e) {}
    }
    if (dadosRemotos.areasRiscoCustom && dadosRemotos.areasRiscoCustom.type === "FeatureCollection") {
      try { localStorage.setItem(CHAVE_RISCO_GEO, JSON.stringify(dadosRemotos.areasRiscoCustom)); } catch (e) {}
    }
    if (dadosRemotos.estacoesResumo && typeof Estacao !== "undefined" && Estacao.carregarBanco && Estacao.salvarBanco) {
      try {
        var banco = Estacao.carregarBanco();
        Object.keys(dadosRemotos.estacoesResumo).forEach(function (id) {
          var rem = dadosRemotos.estacoesResumo[id];
          if (!rem || !rem.dias || !banco.slots[id]) return;
          var sl = banco.slots[id];
          if (!sl.dias) sl.dias = {};
          Object.keys(rem.dias).forEach(function (d) {
            if (!sl.dias[d]) {
              sl.dias[d] = rem.dias[d];
            } else if (typeof Estacao.mesclarDia === "function") {
              sl.dias[d] = Estacao.mesclarDia(sl.dias[d], rem.dias[d]).dia;
            } else if ((rem.dias[d].n || 0) >= (sl.dias[d].n || 0)) {
              sl.dias[d] = rem.dias[d];
            }
          });
          if (rem.estacao && !sl.estacao) sl.estacao = rem.estacao;
          if (rem.sn && !sl.sn) sl.sn = rem.sn;
          if (rem.ultimoRegistro && (!sl.ultimoRegistro || String(rem.ultimoRegistro) > String(sl.ultimoRegistro))) sl.ultimoRegistro = rem.ultimoRegistro;
          if (rem.atualizadoEm) sl.atualizadoEm = rem.atualizadoEm;
        });
        Estacao.salvarBanco(banco);
        salvarBancoNoIdb(banco);
      } catch (e) {}
    }

    try { w.dispatchEvent(new StorageEvent("storage", { key: CHAVE_OC })); } catch (e) {}
    try { w.dispatchEvent(new StorageEvent("storage", { key: "cajamar:estacoes:v2" })); } catch (e) {}
    return {
      ocTotal: ocFinais.length,
      ocNovas: Math.max(0, ocFinais.length - ocAntes),
      obTotal: obFinais.length,
      obNovas: Math.max(0, obFinais.length - obAntes)
    };
  }

  async function sincronizarAgora(opcoes) {
    var opc = opcoes || {};
    var cfg = lerConfig();
    if (!cfg.sala || cfg.sala.length < 4) {
      throw new Error("Informe um Código da Equipe (mínimo 4 caracteres) para sincronizar.");
    }
    var endpoint = cfg.urlWorker + "/sync?sala=" + encodeURIComponent(cfg.sala);
    var pacote = montarPacoteLocal();
    var r;
    try {
      // text/plain e sem cabeçalho personalizado: evita o "preflight" CORS (a sala vai na URL)
      r = await fetch(endpoint, opc.somenteBaixar ? { method: "GET" } : { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(pacote) });
    } catch (eNet) {
      throw new Error("Não consegui falar com o servidor (" + cfg.urlWorker + "). Verifique a internet e se o Worker da Cloudflare foi ATUALIZADO com o cemaden-proxy.js mais recente (a rota /sync é nova).");
    }
    var j = await r.json().catch(function () { return {}; });
    if (r.status === 404 || r.status === 405) {
      throw new Error("O Worker da Cloudflare está desatualizado (sem a rota /sync). Cole o worker/cemaden-proxy.js novo no editor do Worker e clique em Deploy.");
    }
    if (!r.ok || !j.ok) {
      throw new Error(j.erro || ("Servidor de sincronização respondeu HTTP " + r.status));
    }
    var res = aplicarPacoteRecebido(j.dados);
    return {
      ok: true,
      backend: j.backend || "nuvem",
      atualizadoEm: j.dados && j.dados.atualizadoEm,
      ocTotal: res.ocTotal,
      obTotal: res.obTotal
    };
  }

  // Rotas do Worker que gravam ou enviam exigem o código da equipe (o mesmo do campo "Código da equipe").
  function cabecalhosEquipe(cfgAtual) {
    var h = { "Content-Type": "application/json" };
    var c = cfgAtual || lerConfig();
    if (c && c.sala) h["X-Equipe-Chave"] = c.sala;
    return h;
  }

  async function enviarAlertaTelegram(textoMensagem) {
    var cfg = lerConfig();
    var texto = String(textoMensagem || "").trim();
    if (!texto) throw new Error("Texto do alerta vazio.");

    // Se o usuário preencheu Bot Token + Chat ID direto no aparelho, chama a API oficial do Telegram (suporta CORS) ou via Worker
    if (cfg.tgBotToken && cfg.tgChatId) {
      var r = await fetch("https://api.telegram.org/bot" + cfg.tgBotToken + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.tgChatId,
          text: texto,
          parse_mode: "Markdown",
          disable_web_page_preview: true
        })
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || j.ok === false) throw new Error(j.description || ("Telegram HTTP " + r.status));
      return { ok: true, via: "api_direta" };
    }

    // Caso contrário, envia pelo Cloudflare Worker (/alerta-telegram) que usa os Secrets do servidor
    var rW = await fetch(cfg.urlWorker + "/alerta-telegram", {
      method: "POST",
      headers: cabecalhosEquipe(cfg),
      body: JSON.stringify({
        botToken: cfg.tgBotToken || undefined,
        chatId: cfg.tgChatId || undefined,
        texto: texto
      })
    });
    var jW = await rW.json().catch(function () { return {}; });
    if (!rW.ok || !jW.ok) {
      throw new Error(jW.erro || ("Worker respondeu HTTP " + rW.status));
    }
    return { ok: true, via: "worker" };
  }

  function iniciarInterface() {
    var cfg = lerConfig();
    if ($("inpSyncSala")) $("inpSyncSala").value = cfg.sala;
    if ($("inpSyncUrl")) $("inpSyncUrl").value = cfg.urlWorker;
    if ($("chkSyncAuto")) $("chkSyncAuto").checked = cfg.autoSync;
    if ($("inpTgChatId")) $("inpTgChatId").value = cfg.tgChatId;
    if ($("inpTgBotToken")) $("inpTgBotToken").value = cfg.tgBotToken;

    function sincronizarCamposIntervalo(minVal, horariosVal) {
      var m = typeof minVal === "number" && isFinite(minVal) ? minVal : 180;
      if ($("inpTgIntervaloCustom")) $("inpTgIntervaloCustom").value = String(m);
      if ($("inpTgHorariosFixos") && horariosVal !== undefined) $("inpTgHorariosFixos").value = horariosVal;
      if ($("selTgIntervalo")) {
        var opcoesPadrao = ["0", "60", "120", "180", "240", "360", "720", "1440"];
        $("selTgIntervalo").value = opcoesPadrao.indexOf(String(m)) > -1 ? String(m) : "custom";
      }
      atualizarTextoStatusAgenda(m, horariosVal !== undefined ? horariosVal : ($("inpTgHorariosFixos") ? $("inpTgHorariosFixos").value.trim() : ""));
    }

    var CHAVE_ULTIMO_PERIODICO = "cajamar:tg_ultimo_periodico:v1";
    var enviandoPeriodico = false;

    function lerUltimoEnvioMs() {
      try {
        var v = localStorage.getItem(CHAVE_ULTIMO_PERIODICO);
        var ts = v ? Date.parse(v) : NaN;
        return isNaN(ts) ? 0 : ts;
      } catch (e) { return 0; }
    }

    function gravarUltimoEnvioIso(iso) {
      try {
        localStorage.setItem(CHAVE_ULTIMO_PERIODICO, iso || new Date().toISOString());
      } catch (e) {}
    }

    function formatarHoraCurtaBrt(ms) {
      if (!ms || isNaN(ms)) return "—";
      return new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    }

    function atualizarTextoStatusAgenda(minVal, horariosVal) {
      var st = $("statusAgendaTg");
      if (!st) return;
      var partes = [];
      if (minVal > 0) {
        var rot = (minVal % 60 === 0) ? ("de " + (minVal / 60) + " em " + (minVal / 60) + " hora(s) (" + minVal + " min)") : ("a cada " + minVal + " minutos");
        partes.push("envio periódico " + rot);
      }
      if (horariosVal) {
        partes.push("horários fixos: " + horariosVal + " BRT");
      }
      if (!partes.length) {
        st.textContent = "⏸️ Boletim periódico desativado (você continuará recebendo os alertas imediatos quando mudar de faixa).";
        return;
      }
      var ultMs = lerUltimoEnvioMs();
      var extraTempo = "";
      if (ultMs > 0 && minVal > 0) {
        var proxMs = ultMs + minVal * 60000;
        var restMin = Math.max(0, Math.ceil((proxMs - Date.now()) / 60000));
        var txtRest = restMin >= 60
          ? (Math.floor(restMin / 60) + "h " + (restMin % 60) + "min")
          : (restMin + " min");
        extraTempo = " · Último envio: " + formatarHoraCurtaBrt(ultMs) + " · Próximo: " + formatarHoraCurtaBrt(proxMs) + " (em " + txtRest + ")";
      }
      st.textContent = "⏱️ Agendamento ativo: " + partes.join(" · ") + extraTempo + ".";
    }

    sincronizarCamposIntervalo(cfg.tgIntervaloMin, cfg.tgHorariosFixos);

    if ($("selTgIntervalo")) {
      $("selTgIntervalo").onchange = function () {
        var v = this.value;
        if (v !== "custom" && $("inpTgIntervaloCustom")) {
          $("inpTgIntervaloCustom").value = v;
          atualizarTextoStatusAgenda(Number(v), $("inpTgHorariosFixos") ? $("inpTgHorariosFixos").value.trim() : "");
        }
      };
    }
    if ($("inpTgIntervaloCustom")) {
      $("inpTgIntervaloCustom").oninput = function () {
        var vNum = Math.max(0, parseInt(this.value, 10) || 0);
        var opcoesPadrao = ["0", "60", "120", "180", "240", "360", "720", "1440"];
        if ($("selTgIntervalo")) {
          $("selTgIntervalo").value = opcoesPadrao.indexOf(String(vNum)) > -1 ? String(vNum) : "custom";
        }
        atualizarTextoStatusAgenda(vNum, $("inpTgHorariosFixos") ? $("inpTgHorariosFixos").value.trim() : "");
      };
    }

    function lerIntervaloDaTela() {
      if ($("selTgIntervalo") && $("selTgIntervalo").value !== "custom") {
        return Math.max(0, parseInt($("selTgIntervalo").value, 10) || 0);
      }
      return $("inpTgIntervaloCustom") ? Math.max(0, parseInt($("inpTgIntervaloCustom").value, 10) || 0) : cfg.tgIntervaloMin;
    }

    function salvarDaTela() {
      var intMin = lerIntervaloDaTela();
      var horFix = $("inpTgHorariosFixos") ? $("inpTgHorariosFixos").value.trim() : cfg.tgHorariosFixos;
      var nova = {
        sala: $("inpSyncSala") ? $("inpSyncSala").value.trim() : cfg.sala,
        urlWorker: $("inpSyncUrl") ? $("inpSyncUrl").value.trim() : cfg.urlWorker,
        autoSync: $("chkSyncAuto") ? $("chkSyncAuto").checked : cfg.autoSync,
        tgChatId: $("inpTgChatId") ? $("inpTgChatId").value.trim() : cfg.tgChatId,
        tgBotToken: $("inpTgBotToken") ? $("inpTgBotToken").value.trim() : cfg.tgBotToken,
        tgIntervaloMin: intMin,
        tgHorariosFixos: horFix
      };
      salvarConfig(nova);
      sincronizarCamposIntervalo(intMin, horFix);
      return nova;
    }

    async function montarTextoBoletimOperacional(ehPeriodico, intMin) {
      var hora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      var tit = $("heroTitulo") ? $("heroTitulo").textContent.trim() : "Monitoramento ativo";
      var sub = $("heroSub") ? $("heroSub").textContent.trim() : "";
      var rotInt = (intMin && intMin % 60 === 0) ? ((intMin / 60) + " em " + (intMin / 60) + "h") : ((intMin || 180) + " min");
      var cabecalho = ehPeriodico
        ? "⏱️ *BOLETIM PERIÓDICO AUTOMÁTICO DAS ESTAÇÕES (" + rotInt + ") — DEFESA CIVIL DE CAJAMAR*"
        : "🛡️ *DEFESA CIVIL DE CAJAMAR — BOLETIM OPERACIONAL COMPLETO*";

      var partesBol = [
        cabecalho,
        "",
        "🕒 *Emissão:* " + hora + " (BRT)",
        "📌 *Situação Geral:* " + tit + (sub ? " — " + sub : "")
      ];

      // 1. Condição meteorológica atual no painel (#agora)
      var boxAgora = $("agora");
      if (boxAgora && boxAgora.textContent && boxAgora.textContent.indexOf("Carregando") < 0) {
        var kItens = boxAgora.querySelectorAll(".k > div");
        var medAgora = [];
        for (var ki = 0; ki < kItens.length; ki++) {
          var sp = kItens[ki].querySelector("span"), st = kItens[ki].querySelector("strong");
          if (sp && st) medAgora.push(sp.textContent.trim() + ": *" + st.textContent.trim() + "*");
        }
        if (medAgora.length) {
          partesBol.push(
            "",
            "━━━━━━━━━━━━━━━━━━━━",
            "🌡️ *Condição Agora em Cajamar:*",
            "",
            "• " + medAgora.join(" | ")
          );
        }
      }

      // 2. Todos os avisos ativos do INMET (#alertas) — com linha em branco entre cada aviso
      var boxAlertas = $("alertas");
      if (boxAlertas) {
        var cardsInmet = boxAlertas.querySelectorAll(".alert");
        if (cardsInmet.length > 0) {
          partesBol.push(
            "",
            "━━━━━━━━━━━━━━━━━━━━",
            "⚠️ *Avisos do INMET Ativos para Cajamar (" + cardsInmet.length + "):*"
          );
          for (var ai = 0; ai < cardsInmet.length; ai++) {
            var stTit = cardsInmet[ai].querySelector("strong");
            var seloSev = cardsInmet[ai].querySelector(".selo-sev");
            var smVig = cardsInmet[ai].querySelector("small");
            var spRisco = cardsInmet[ai].querySelector("p, span:not(.selo-sev)");
            if (stTit) {
              var txtSev = seloSev && seloSev.textContent ? " — " + seloSev.textContent.trim() : "";
              var txtRisco = spRisco && spRisco.textContent ? spRisco.textContent.trim() : "";
              partesBol.push(
                "",
                (ai + 1) + ". *" + stTit.textContent.trim() + txtSev + "*" +
                (smVig ? " (" + smVig.textContent.trim() + ")" : "") +
                (txtRisco ? "\n↳ " + txtRisco : "")
              );
            }
          }
        }
      }

      // 3. Painel de Deslizamento (#deslizamentoPainel) — com espaçamento entre linhas
      var boxDesl = $("deslizamentoPainel");
      if (boxDesl) {
        var banDesl = boxDesl.querySelector(".desliz-banner strong");
        var cxsDesl = boxDesl.querySelectorAll(".desliz-cx");
        if (banDesl) {
          var vols = [];
          for (var di = 0; di < cxsDesl.length; di++) {
            var rD = cxsDesl[di].querySelector("span"), vD = cxsDesl[di].querySelector("strong");
            if (rD && vD) vols.push(rD.textContent.replace(/^[^A-Za-z0-9]+/, "").trim() + ": *" + vD.textContent.trim() + "*");
          }
          partesBol.push(
            "",
            "━━━━━━━━━━━━━━━━━━━━",
            "⛰️ *Risco de Deslizamento (Pinheiro / AlertaRio):*",
            "",
            "• " + banDesl.textContent.trim()
          );
          if (vols.length) {
            partesBol.push("", "• " + vols.join(" | "));
          }
        }
      }

      // 4. Estações e Réguas de Cajamar AO VIVO (Catavento-Surya em tempo real) — com linha em branco entre cada estação
      var catLive = null;
      var cfgAt = lerConfig();
      var urlsCat = [
        cfgAt.urlWorker + "/catavento",
        "data/catavento.json?t=" + Math.floor(Date.now() / 60000),
        "https://theolindolfo02.github.io/cajamar-ao-vivo/data/catavento.json?t=" + Math.floor(Date.now() / 60000)
      ];
      for (var ci = 0; ci < urlsCat.length; ci++) {
        try {
          var rCat = await fetch(urlsCat[ci], { cache: "no-store" });
          if (rCat.ok) {
            var jCat = await rCat.json();
            if (jCat && Array.isArray(jCat.estacoes) && jCat.estacoes.length) { catLive = jCat; break; }
          }
        } catch (eCat) {}
      }

      if (catLive && Array.isArray(catLive.estacoes)) {
        var refMs = Date.now();
        var linOnline = [], linOffline = [];
        catLive.estacoes.forEach(function (e) {
          var tsL = e.leitura ? Date.parse(e.leitura) : NaN;
          var dhBrt = !isNaN(tsL)
            ? new Date(tsL).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "")
            : (e.leitura || "—");
          var offline = !isNaN(tsL) && (refMs - tsL > 6 * 3600000);
          if (offline) {
            linOffline.push("• *" + e.nome + ":* ⚠️ _Sem conexão (último sinal em " + dhBrt + ")_");
            return;
          }
          var p = [];
          if (typeof e.chuva1h === "number" || typeof e.chuva24h === "number") {
            var ch1 = typeof e.chuva1h === "number" ? e.chuva1h.toFixed(1).replace(".", ",") + " mm" : "—";
            var ch24 = typeof e.chuva24h === "number" ? e.chuva24h.toFixed(1).replace(".", ",") + " mm" : "—";
            p.push("🌧️ Chuva 1h: " + ch1 + " / 24h: *" + ch24 + "*");
          }
          if (typeof e.temperatura === "number") p.push("🌡️ " + e.temperatura.toFixed(1).replace(".", ",") + "°C");
          if (typeof e.umidade === "number") p.push("💧 " + Math.round(e.umidade) + "%");
          if (typeof e.vento === "number") p.push("💨 Vento " + e.vento.toFixed(1).replace(".", ",") + " km/h");
          if (typeof e.pressao === "number") p.push("🧭 " + Math.round(e.pressao) + " hPa");
          if (typeof e.nivelRio === "number") {
            var stR = e.statusRio ? " (" + (e.statusRio === "normal" ? "Normal" : e.statusRio) + ")" : "";
            p.push("🌊 Rio: *" + e.nivelRio.toFixed(2).replace(".", ",") + " m*" + stR);
          }
          linOnline.push("• *" + e.nome + "* (" + dhBrt + "):\n  " + p.join(" · "));
        });
        var todasLinhasEst = linOnline.concat(linOffline);
        if (todasLinhasEst.length) {
          partesBol.push(
            "",
            "━━━━━━━━━━━━━━━━━━━━",
            "📍 *Estações e Réguas de Cajamar (Ao Vivo — Catavento):*",
            "",
            todasLinhasEst.join("\n\n")
          );
        }
      }

      partesBol.push(
        "",
        "━━━━━━━━━━━━━━━━━━━━",
        "🔗 *Painel ao vivo:* https://theolindolfo02.github.io/cajamar-ao-vivo/"
      );
      return partesBol.join("\n");
    }

    async function registrarEnvioNoWorker(urlWorker, isoEnvio) {
      gravarUltimoEnvioIso(isoEnvio);
      try {
        await fetch(urlWorker + "/config-alertas", {
          method: "POST",
          headers: cabecalhosEquipe(),
          body: JSON.stringify({ marcarEnvio: true, ultimoBoletimEm: isoEnvio })
        });
      } catch (e) {}
    }

    if ($("btnSalvarIntervaloTg")) {
      $("btnSalvarIntervaloTg").onclick = async function () {
        var b = this;
        var nova = salvarDaTela();
        if (!lerUltimoEnvioMs()) gravarUltimoEnvioIso(new Date().toISOString());
        b.disabled = true;
        try {
          var r = await fetch(nova.urlWorker + "/config-alertas", {
            method: "POST",
            headers: cabecalhosEquipe(nova),
            body: JSON.stringify({
              intervaloMinutos: nova.tgIntervaloMin,
              horariosFixos: nova.tgHorariosFixos,
              chatId: nova.tgChatId || undefined,
              ultimoBoletimEm: new Date(lerUltimoEnvioMs() || Date.now()).toISOString()
            })
          });
          var j = await r.json().catch(function () { return {}; });
          if (r.ok && j.ok) {
            if (j.config && j.config.ultimoBoletimEm) gravarUltimoEnvioIso(j.config.ultimoBoletimEm);
            atualizarTextoStatusAgenda(j.config.intervaloMinutos, j.config.horariosFixos);
            if ($("statusAgendaTg")) $("statusAgendaTg").textContent += " ✅ Salvo e sincronizado com o robô 24h!";
          } else {
            atualizarTextoStatusAgenda(nova.tgIntervaloMin, nova.tgHorariosFixos);
            if ($("statusAgendaTg")) $("statusAgendaTg").textContent += " ✅ Salvo neste aparelho.";
          }
        } catch (e) {
          atualizarTextoStatusAgenda(nova.tgIntervaloMin, nova.tgHorariosFixos);
          if ($("statusAgendaTg")) $("statusAgendaTg").textContent += " ✅ Salvo neste aparelho.";
        } finally {
          b.disabled = false;
        }
      };
    }

    // Busca a configuração atual e o horário do último envio no Worker ao abrir
    if (typeof fetch === "function") {
      fetch(cfg.urlWorker + "/config-alertas", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (j && j.ok && j.config) {
            var cAt = lerConfig();
            if (j.config.atualizadoEm) {
              cAt.tgIntervaloMin = j.config.intervaloMinutos;
              cAt.tgHorariosFixos = j.config.horariosFixos || "";
              salvarConfig(cAt);
            }
            if (j.config.ultimoBoletimEm) {
              var tRem = Date.parse(j.config.ultimoBoletimEm) || 0;
              if (tRem > lerUltimoEnvioMs()) gravarUltimoEnvioIso(j.config.ultimoBoletimEm);
            } else if (!lerUltimoEnvioMs()) {
              gravarUltimoEnvioIso(new Date().toISOString());
            }
            sincronizarCamposIntervalo(cAt.tgIntervaloMin, cAt.tgHorariosFixos);
          }
        })
        .catch(function () {
          if (!lerUltimoEnvioMs()) gravarUltimoEnvioIso(new Date().toISOString());
        });
    }

    // Temporizador ativo no navegador (roda a cada 30 segundos): dispara o boletim automático no intervalo escolhido
    // sem precisar recarregar a página e sem precisar que nenhum limiar de alerta seja ultrapassado!
    async function verificarDisparoPeriodicoNavegador() {
      if (enviandoPeriodico) return;
      var cAt = lerConfig();
      atualizarTextoStatusAgenda(cAt.tgIntervaloMin, cAt.tgHorariosFixos);
      if (cAt.tgIntervaloMin <= 0 && !cAt.tgHorariosFixos) return;

      var agoraMs = Date.now();
      var ultMs = lerUltimoEnvioMs();
      if (!ultMs) {
        gravarUltimoEnvioIso(new Date(agoraMs).toISOString());
        return;
      }
      var decorridoMs = agoraMs - ultMs;
      var deveEnviar = false;

      if (cAt.tgIntervaloMin >= 10 && decorridoMs >= cAt.tgIntervaloMin * 60000) {
        deveEnviar = true;
      }
      if (!deveEnviar && cAt.tgHorariosFixos && decorridoMs >= 45 * 60000) {
        var horaAtualBrt = new Date(agoraMs).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
        var pH = horaAtualBrt.split(":");
        var minDiaAt = (parseInt(pH[0], 10) || 0) * 60 + (parseInt(pH[1], 10) || 0);
        var listaH = cAt.tgHorariosFixos.split(/[,;\s]+/);
        for (var hi = 0; hi < listaH.length; hi++) {
          var mH = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(listaH[hi].trim());
          if (mH) {
            var alvoMin = parseInt(mH[1], 10) * 60 + parseInt(mH[2], 10);
            if (minDiaAt >= alvoMin && minDiaAt <= alvoMin + 5) { deveEnviar = true; break; }
          }
        }
      }
      if (!deveEnviar) return;

      enviandoPeriodico = true;
      try {
        // Confere antes no Worker se o robô em nuvem já não enviou nos últimos minutos
        try {
          var rChk = await fetch(cAt.urlWorker + "/config-alertas", { cache: "no-store" });
          if (rChk.ok) {
            var jChk = await rChk.json();
            var tRem = jChk && jChk.config && jChk.config.ultimoBoletimEm ? Date.parse(jChk.config.ultimoBoletimEm) : 0;
            if (tRem > ultMs) {
              gravarUltimoEnvioIso(jChk.config.ultimoBoletimEm);
              if (cAt.tgIntervaloMin >= 10 && (agoraMs - tRem) < cAt.tgIntervaloMin * 60000) {
                atualizarTextoStatusAgenda(cAt.tgIntervaloMin, cAt.tgHorariosFixos);
                return;
              }
            }
          }
        } catch (eChk) {}

        var textoPer = await montarTextoBoletimOperacional(true, cAt.tgIntervaloMin);
        await enviarAlertaTelegram(textoPer);
        var isoAgora = new Date().toISOString();
        await registrarEnvioNoWorker(cAt.urlWorker, isoAgora);
        atualizarTextoStatusAgenda(cAt.tgIntervaloMin, cAt.tgHorariosFixos);
        if ($("msgTelegramBot")) {
          $("msgTelegramBot").textContent = "✅ Boletim periódico automático enviado às " + formatarHoraCurtaBrt(Date.now()) + "!";
        }
      } catch (eEnv) {
        // Tenta novamente no próximo ciclo
      } finally {
        enviandoPeriodico = false;
      }
    }

    setInterval(verificarDisparoPeriodicoNavegador, 30000);

    if ($("btnSyncAgora")) {
      $("btnSyncAgora").onclick = async function () {
        var b = this;
        var msg = $("msgSyncNuvem");
        salvarDaTela();
        b.disabled = true;
        if (msg) msg.textContent = "☁️ Sincronizando com a nuvem da equipe…";
        try {
          var r = await sincronizarAgora();
          var hora = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
          if (msg) msg.textContent = "✅ Sincronizado às " + hora + " (" + r.ocTotal + " ocorrência(s), " + r.obTotal + " observação(ões)).";
        } catch (e) {
          if (msg) msg.textContent = "❌ " + (e && e.message ? e.message : "Falha ao sincronizar");
        } finally {
          b.disabled = false;
        }
      };
    }

    if ($("btnTestarTelegram")) {
      $("btnTestarTelegram").onclick = async function () {
        var b = this;
        var msg = $("msgTelegramBot");
        var novaCfg = salvarDaTela();
        b.disabled = true;
        if (msg) msg.textContent = "📲 Enviando mensagem para o grupo do Telegram…";
        try {
          var hora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
          var texto = await montarTextoBoletimOperacional(false, novaCfg.tgIntervaloMin);
          await enviarAlertaTelegram(texto);
          var isoAgora = new Date().toISOString();
          await registrarEnvioNoWorker(novaCfg.urlWorker, isoAgora);
          atualizarTextoStatusAgenda(novaCfg.tgIntervaloMin, novaCfg.tgHorariosFixos);
          if (msg) msg.textContent = "✅ Alerta enviado com sucesso para o Telegram às " + hora.slice(-5) + "!";
        } catch (e) {
          if (msg) msg.textContent = "❌ " + (e && e.message ? e.message : "Falha ao enviar para o Telegram");
        } finally {
          b.disabled = false;
        }
      };
    }

    if ($("btnSalvarConfigNuvem")) {
      $("btnSalvarConfigNuvem").onclick = function () {
        salvarDaTela();
        if ($("msgSyncNuvem")) $("msgSyncNuvem").textContent = "✅ Configuração da equipe salva neste aparelho.";
      };
    }

    // Pede ao navegador armazenamento persistente (evita que o navegador apague localStorage/IndexedDB ao fechar)
    if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
      try { navigator.storage.persist().catch(function () {}); } catch (e) {}
    }
    restaurarBancoDoIdbSeVazio().then(function (restaurou) {
      if (restaurou || typeof Estacao === "undefined" || !Estacao.carregarBanco || !Estacao.salvarBanco) return;
      var atual = Estacao.carregarBanco();
      var temAlgumSlotVazio = Object.keys(atual.slots || {}).some(function (id) {
        return !atual.slots[id] || !atual.slots[id].dias || !Object.keys(atual.slots[id].dias).length;
      });
      if (!temAlgumSlotVazio || typeof fetch !== "function") return;
      fetch("./data/estacoes-padrao.json", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (padrao) {
          if (!padrao || !padrao.slots) return;
          var banco = Estacao.carregarBanco();
          var mudou = false;
          Object.keys(padrao.slots).forEach(function (id) {
            var src = padrao.slots[id];
            var dst = banco.slots[id];
            if (!src || !dst || !src.dias) return;
            if (!dst.estacao && src.estacao) { dst.estacao = src.estacao; mudou = true; }
            if (!dst.sn && src.sn) { dst.sn = src.sn; mudou = true; }
            if (!dst.ultimoRegistro && src.ultimoRegistro) { dst.ultimoRegistro = src.ultimoRegistro; mudou = true; }
            Object.keys(src.dias).forEach(function (d) {
              if (!dst.dias[d]) { dst.dias[d] = src.dias[d]; mudou = true; }
            });
          });
          if (mudou) {
            Estacao.salvarBanco(banco);
            try { window.dispatchEvent(new CustomEvent("clima-sync-atualizado", { detail: { fonte: "padrao" } })); } catch (e) {}
          }
        })
        .catch(function () {});
    });

    // Auto-disparo de novos avisos do INMET para o Telegram assim que o painel os identifica (evita duplicatas por id do aviso)
    document.addEventListener("cajamar:avisos", function (ev) {
      try {
        var det = ev && ev.detail;
        if (!det || !det.ok || !Array.isArray(det.lista) || !det.lista.length) return;
        var cAtual = lerConfig();
        if (!cAtual.tgChatId && !cAtual.tgBotToken) return;
        var jaEnviados = {};
        try { jaEnviados = JSON.parse(localStorage.getItem(CHAVE_AVISOS_TG) || "{}") || {}; } catch (e) {}
        var novos = det.lista.filter(function (a) { return a && a.id && !jaEnviados[a.id]; });
        if (!novos.length) return;
        novos.forEach(function (a) { jaEnviados[a.id] = Date.now(); });
        try { localStorage.setItem(CHAVE_AVISOS_TG, JSON.stringify(jaEnviados)); } catch (e) {}
        var horaBrt = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        var linhas = ["🚨 *NOVO AVISO INMET PARA CAJAMAR*", "🕒 *Detectado em:* " + horaBrt + " (BRT)", "━━━━━━━━━━━━━━━━━━━━"];
        novos.forEach(function (a) {
          linhas.push("⚠️ *" + (a.evento || "Aviso") + " — " + (a.severidade || "Ativo") + "*");
          linhas.push("Vigência: " + (a.inicio || "—") + " até " + (a.fim || "—"));
          if (a.risco) linhas.push("Risco: " + a.risco);
          linhas.push("");
        });
        linhas.push("🔗 https://theolindolfo02.github.io/cajamar-ao-vivo/");
        enviarAlertaTelegram(linhas.join("\n")).catch(function () {});
      } catch (e) {}
    });

    // Se autoSync estiver ativo e houver sala configurada, sincroniza ao abrir e a cada 2 minutos
    if (cfg.autoSync && cfg.sala && cfg.sala.length >= 4) {
      setTimeout(function () { sincronizarAgora().catch(function () {}); }, 2500);
      setInterval(function () {
        var cAtual = lerConfig();
        if (cAtual.autoSync && cAtual.sala && !document.hidden) {
          sincronizarAgora().catch(function () {});
        }
      }, 120000);
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarInterface);
    else iniciarInterface();
  }

  w.SyncNuvem = {
    espelharBanco: salvarBancoNoIdb,
    restaurarDoEspelho: restaurarBancoDoIdbSeVazio,
    lerConfig: lerConfig,
    salvarConfig: salvarConfig,
    montarPacoteLocal: montarPacoteLocal,
    aplicarPacoteRecebido: aplicarPacoteRecebido,
    sincronizarAgora: sincronizarAgora,
    enviarAlertaTelegram: enviarAlertaTelegram
  };
})(typeof window !== "undefined" ? window : globalThis);
