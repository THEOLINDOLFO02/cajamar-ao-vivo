// Câmeras ao vivo do Destaque Regional: o vídeo só é carregado quando a pessoa pede (poupa dados no celular).
(function (w) {
  "use strict";
  var d = document;
  var caixa = d.getElementById("cameras");
  if (!caixa) return;

  function parar(botao) {
    var quadro = d.getElementById(botao.getAttribute("data-quadro"));
    quadro.textContent = "";
    quadro.hidden = true;
    botao.textContent = "▶ Assistir";
    botao.setAttribute("aria-expanded", "false");
  }

  function abrir(botao) {
    var quadro = d.getElementById(botao.getAttribute("data-quadro"));
    var f = d.createElement("iframe");
    f.src = botao.getAttribute("data-src");
    f.title = "Câmera ao vivo: " + botao.getAttribute("data-nome");
    f.allow = "autoplay; fullscreen";
    f.setAttribute("allowfullscreen", "");
    quadro.appendChild(f);
    quadro.hidden = false;
    botao.textContent = "■ Parar";
    botao.setAttribute("aria-expanded", "true");
  }

  var botoes = Array.prototype.slice.call(caixa.querySelectorAll("button[data-src]"));
  botoes.forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.getAttribute("aria-expanded") === "true") parar(b); else abrir(b);
    });
  });

  // ao sair da aba, os vídeos param de gastar dados
  d.addEventListener("abapainel", function (e) {
    if (e.detail !== "cameras") botoes.forEach(function (b) { if (b.getAttribute("aria-expanded") === "true") parar(b); });
  });
})(window);
