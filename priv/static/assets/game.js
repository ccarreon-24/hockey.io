(() => {
  "use strict";

  const canvas = document.getElementById("rink");
  const ctx = canvas.getContext("2d");
  const ui = {
    blueScore: document.getElementById("blueScore"), redScore: document.getElementById("redScore"),
    clock: document.getElementById("clock"), playerCount: document.getElementById("playerCount"),
    playerList: document.getElementById("playerList"), badge: document.getElementById("connectionBadge"),
    connectionText: document.getElementById("connectionText"), overlay: document.getElementById("overlay"),
    overlayKicker: document.getElementById("overlayKicker"), overlayTitle: document.getElementById("overlayTitle"),
    overlayMessage: document.getElementById("overlayMessage"), waitingDots: document.getElementById("waitingDots"),
    rematch: document.getElementById("rematchButton"), reconnect: document.getElementById("reconnectButton"), identityCard: document.getElementById("identityCard"),
    identityText: document.getElementById("identityText"),
    pauseButton: document.getElementById("pauseButton"), pauseMenu: document.getElementById("pauseMenu"),
    closePause: document.getElementById("closePause"), disconnectButton: document.getElementById("disconnectButton"),
    playerName: document.getElementById("playerName"), avatarFile: document.getElementById("avatarFile"),
    volume: document.getElementById("volume"), volumeValue: document.getElementById("volumeValue"),
    saveOptions: document.getElementById("saveOptions")
  };

  let socket;
  let reconnectTimer;
  let playerId = null;
  let game = null;
  let renderGame = null;
  let connectionAttempts = 0;
  let intentionalDisconnect = false;
  let playerName = localStorage.getItem("neon_rink_name") || "";
  let avatarImage = null;
  const avatarImages = new Map();
  let volume = Number(localStorage.getItem("neon_rink_volume") || 60) / 100;
  let lastGoalScore = null;
  const kickSound = new Audio("/assets/audio/kick.mp3");
  const backgroundMusic = new Audio("/assets/audio/background.mp3");
  const goalSound = new Audio("/assets/audio/goal.mp3");
  [kickSound, backgroundMusic, goalSound].forEach((audio) => {
    audio.preload = "auto";
    audio.volume = volume;
  });
  backgroundMusic.loop = true;

  function startBackgroundMusic() {
    backgroundMusic.volume = volume;
    backgroundMusic.play().catch(() => {});
  }
  window.addEventListener("pointerdown", startBackgroundMusic, { once: true });
  window.addEventListener("keydown", startBackgroundMusic, { once: true });
  const savedAvatar = localStorage.getItem("neon_rink_avatar");
  if (savedAvatar) {
    avatarImage = new Image();
    avatarImage.src = savedAvatar;
  }
  const input = { up: false, down: false, left: false, right: false, kick: false };

  const keyMap = {
    KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
    KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "kick"
  };

  function connect() {
    if (intentionalDisconnect) return;
    clearTimeout(reconnectTimer);
    setConnection("connecting", connectionAttempts ? "Reconectando" : "Conectando");
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const token = sessionStorage.getItem("neon_rink_token") || "";
    socket = new WebSocket(`${protocol}//${location.host}/socket?token=${encodeURIComponent(token)}`);

    socket.addEventListener("open", () => { connectionAttempts = 0; setConnection("online", "En línea"); });
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "welcome") {
        playerId = message.player_id;
        if (!playerName) playerName = (window.prompt("¿Qué nombre quieres mostrar sobre tu bolita?", "Jugador") || "Jugador").trim().slice(0,18) || "Jugador";
        ui.playerName.value = playerName;
        send({ type: "set_name", name: playerName });
        sessionStorage.setItem("neon_rink_token", message.token);
        game = message.state;
        renderGame = structuredClone(game);
        lastGoalScore = `${game.score.blue}-${game.score.red}`;
        cachePlayerAvatars(game.players);
        if (localStorage.getItem("neon_rink_avatar")) sendAvatar(localStorage.getItem("neon_rink_avatar"));
        updateUI();
      } else if (message.type === "state") {
        game = message;
        if (!renderGame) renderGame = structuredClone(game);
        cachePlayerAvatars(game.players);
        const goalScore = `${game.score.blue}-${game.score.red}`;
        if (game.phase === "goal_pause" && goalScore !== lastGoalScore) {
          lastGoalScore = goalScore;
          if (!backgroundMusic.paused) backgroundMusic.pause();
          goalSound.volume = volume;
          goalSound.currentTime = 0;
          goalSound.play().catch(() => {});
          goalSound.onended = () => {
            backgroundMusic.volume = volume;
            backgroundMusic.play().catch(() => {});
          };
        }
        updateUI();
      } else if (message.type === "error" && message.reason === "room_full") {
        showOverlay("SALA COMPLETA", "Partida en curso", "Ya hay cuatro puestos ocupados. Inténtalo cuando quede una plaza.", false);
      }
    });
    socket.addEventListener("close", () => {
      setConnection("offline", "Sin conexión");
      if (intentionalDisconnect) return;
      showOverlay("CONEXIÓN INTERRUMPIDA", "Volviendo a la pista…", "Tu puesto está reservado. La partida permanecerá pausada mientras reconectamos.", false);
      connectionAttempts += 1;
      reconnectTimer = setTimeout(connect, Math.min(1000 * 2 ** connectionAttempts, 8000));
    });
    socket.addEventListener("error", () => socket.close());
  }

  function setConnection(status, text) {
    ui.badge.className = `connection-badge ${status}`;
    ui.connectionText.textContent = text;
  }

  function send(message) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function sendInput() { send({ type: "input", input }); }

  function sendAvatar(dataUrl) {
    if (typeof dataUrl === "string" && dataUrl.length <= 16000) {
      send({ type: "set_avatar", avatar: dataUrl });
    }
  }

  function cachePlayerAvatars(players) {
    Object.values(players || {}).forEach((player) => {
      if (!player.avatar) {
        avatarImages.delete(player.id);
        return;
      }
      if (avatarImages.get(player.id)?.src === player.avatar) return;
      const image = new Image();
      image.onload = () => avatarImages.set(player.id, image);
      image.src = player.avatar;
    });
  }



  function makeCompactAvatar(file) {
    if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) return;
    if (file.size > 2 * 1024 * 1024) {
      alert("La imagen debe pesar como máximo 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 80;
        canvas.height = 80;
        const side = Math.min(image.width, image.height);
        const context = canvas.getContext("2d");
        context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 80, 80);
        let dataUrl = canvas.toDataURL("image/webp", 0.65);
        if (dataUrl.length > 16000) dataUrl = canvas.toDataURL("image/jpeg", 0.45);
        if (dataUrl.length > 16000) {
          alert("La imagen no se pudo reducir lo suficiente. Prueba con otra imagen.");
          return;
        }
        avatarImage = new Image();
        avatarImage.onload = () => {};
        avatarImage.src = dataUrl;
        localStorage.setItem("neon_rink_avatar", dataUrl);
        sendAvatar(dataUrl);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  window.addEventListener("keydown", (event) => {
    const action = keyMap[event.code];
    if (!action) return;
    event.preventDefault();
    if (!input[action]) {
      input[action] = true; sendInput();
      if (action === "kick") {
        kickSound.volume = volume;
        kickSound.currentTime = 0;
        kickSound.play().catch(() => {});
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    const action = keyMap[event.code];
    if (!action) return;
    event.preventDefault();
    if (input[action]) { input[action] = false; sendInput(); }
  });

  window.addEventListener("blur", () => {
    Object.keys(input).forEach((key) => input[key] = false);
    sendInput();
  });

  window.addEventListener("pagehide", () => {
    intentionalDisconnect = true;
    send({ type: "leave" });
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close(1000, "Tab closed");
    }
  });

  ui.rematch.addEventListener("click", () => send({ type: "rematch" }));
  ui.pauseButton.addEventListener("click", () => { ui.pauseMenu.classList.add("visible"); ui.pauseMenu.setAttribute("aria-hidden", "false"); });
  ui.closePause.addEventListener("click", closePause);
  ui.saveOptions.addEventListener("click", () => {
    playerName = ui.playerName.value.trim().slice(0,18) || "Jugador";
    localStorage.setItem("neon_rink_name", playerName);
    send({ type: "set_name", name: playerName });
    localStorage.setItem("neon_rink_volume", ui.volume.value);
    volume = Number(ui.volume.value) / 100;
    closePause();
  });
  ui.volume.value = Math.round(volume * 100);
  ui.volumeValue.textContent = `${ui.volume.value}%`;
  ui.volume.addEventListener("input", () => {
    volume = Number(ui.volume.value) / 100;
    [kickSound, backgroundMusic, goalSound].forEach((audio) => { audio.volume = volume; });
    ui.volumeValue.textContent = `${ui.volume.value}%`;
  });
  

  ui.disconnectButton.addEventListener("click", () => {
    intentionalDisconnect = true;
    clearTimeout(reconnectTimer);
    sessionStorage.removeItem("neon_rink_token");
    playerId = null; game = null; renderGame = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    ui.pauseMenu.classList.remove("visible");
    showOverlay("DESCONECTADO", "Has salido de la partida", "Puedes volver a entrar cuando quieras.", false, true);
  });

  ui.reconnect.addEventListener("click", () => {
    intentionalDisconnect = false;
    connectionAttempts = 0;
    game = null;
    renderGame = null;
    ui.reconnect.classList.add("hidden");
    connect();
  });



  ui.avatarFile.addEventListener("change", () => makeCompactAvatar(ui.avatarFile.files?.[0]));
  function closePause() { ui.pauseMenu.classList.remove("visible"); ui.pauseMenu.setAttribute("aria-hidden", "true"); }

  function updateUI() {
    if (!game) return;
    ui.blueScore.textContent = game.score.blue;
    ui.redScore.textContent = game.score.red;
    const seconds = Math.max(0, Math.ceil(game.time_left));
    ui.clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    ui.playerCount.textContent = `${game.connected_count} / 4`;
    renderPlayerList();

    if (playerId) {
      const me = game.players[String(playerId)];
      ui.identityCard.classList.remove("hidden");
      ui.identityText.textContent = me ? `${me.team === "blue" ? "Equipo azul" : "Equipo rojo"} · jugador ${me.number}` : "Reconectando";
    }



    switch (game.phase) {
      case "waiting":
        showOverlay("", `${game.connected_count} / 4`, "", false);
        break;
      case "paused":
        showOverlay("", "PAUSA", "", false);
        break;
      case "goal_pause":
        showOverlay("", "GOOOL!", "", false);
        break;
      case "finished": {
        const title = game.winner === "draw" ? "EMPATE" : (game.winner === "blue" ? "GANA AZUL" : "GANA ROJO");
        showOverlay("", title, "", true);
        break;
      }
      case "playing":
        hideOverlay();
        break;
    }
  }

  function renderPlayerList() {
    const rows = [];
    for (let id = 1; id <= 4; id += 1) {
      const player = game.players[String(id)];
      if (!player) {
        rows.push(`<div class="player-row empty-slot"><span class="player-icon">${id}</span><span class="player-copy"><strong>Puesto libre</strong><span>Esperando conexión</span></span></div>`);
        continue;
      }
      const classes = ["player-row", player.id === playerId ? "me" : "", player.connected ? "" : "disconnected"].join(" ");
      rows.push(`<div class="${classes}"><span class="player-icon ${player.team}">${player.number}</span><span class="player-copy"><strong>${player.id === playerId ? "Tú" : (player.name || `Jugador ${player.id}`)}</strong><span>Equipo ${player.team === "blue" ? "azul" : "rojo"}</span></span><i class="player-status"></i></div>`);
    }
    ui.playerList.innerHTML = rows.join("");
  }


  function showOverlay(kicker, title, message, rematch, canReconnect = false) {
    ui.overlayKicker.textContent = kicker;
    ui.overlayTitle.textContent = title;
    ui.overlayMessage.textContent = message;
    ui.overlay.classList.add("visible");
    ui.rematch.classList.toggle("hidden", !rematch);
    ui.reconnect.classList.toggle("hidden", !canReconnect);
    ui.waitingDots.classList.toggle("hidden", rematch || canReconnect || title === "GOOOL!");
  }

  function hideOverlay() {
    ui.overlay.classList.remove("visible");
    ui.reconnect.classList.add("hidden");
  }



  function fillWaitingDots(count) {
    [...ui.waitingDots.children].forEach((dot, index) => dot.classList.toggle("filled", index < count));
  }


  function interpolate() {
    if (!game || !renderGame) return;

    for (const id of Object.keys(renderGame.players)) {
      if (!game.players[id]) {
        delete renderGame.players[id];
        avatarImages.delete(Number(id));
      }
    }

    for (const [id, target] of Object.entries(game.players)) {
      if (!renderGame.players[id]) renderGame.players[id] = { ...target };
      renderGame.players[id].x += (target.x - renderGame.players[id].x) * 0.32;
      renderGame.players[id].y += (target.y - renderGame.players[id].y) * 0.32;
    }

    renderGame.puck.x += (game.puck.x - renderGame.puck.x) * 0.38;
    renderGame.puck.y += (game.puck.y - renderGame.puck.y) * 0.38;
  }



  function draw() {
    requestAnimationFrame(draw);
    interpolate();
    drawRink();
    if (!renderGame) return;
    Object.values(renderGame.players).forEach(drawPlayer);
    drawPuck(renderGame.puck);
  }


  function drawRink() {
    ctx.fillStyle = "#0b1e29";
    ctx.fillRect(0, 0, 1000, 600);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(24, 24, 952, 552, 75);
    ctx.clip();

    const g = ctx.createLinearGradient(0, 0, 1000, 600);
    g.addColorStop(0, "#dff5f0");
    g.addColorStop(0.5, "#cce9e7");
    g.addColorStop(1, "#dcf1ec");
    ctx.fillStyle = g;
    ctx.fillRect(24, 24, 952, 552);

    ctx.save();
    ctx.globalAlpha = 0.11;
    ctx.strokeStyle = "#39717d";
    ctx.lineWidth = 1;
    for (let x = -600; x < 1200; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 600, 600);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(13, 110, 149, .55)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(334, 25);
    ctx.lineTo(334, 575);
    ctx.moveTo(666, 25);
    ctx.lineTo(666, 575);
    ctx.stroke();

    ctx.strokeStyle = "rgba(213, 39, 69, .7)";
    ctx.beginPath();
    ctx.moveTo(500, 25);
    ctx.lineTo(500, 575);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(500, 300, 72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(213, 39, 69, .7)";
    ctx.beginPath();
    ctx.arc(500, 300, 6, 0, Math.PI * 2);
    ctx.fill();

    drawFaceoff(250, 180);
    drawFaceoff(250, 420);
    drawFaceoff(750, 180);
    drawFaceoff(750, 420);
    ctx.restore();

    ctx.strokeStyle = "#568b92";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(24, 24, 952, 552, 75);
    ctx.stroke();

    drawGoal(0, 210, false);
    drawGoal(1000, 210, true);
  }




  function drawFaceoff(x, y) {
    ctx.strokeStyle = "rgba(213, 39, 69, .35)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 44, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(213, 39, 69, .45)"; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }

  function drawCrease(x, y, right) {
    const color = right ? "rgba(255, 70, 100, 0.14)" : "rgba(24, 168, 255, 0.14)";
    const border = right ? "rgba(255, 70, 100, 0.45)" : "rgba(24, 168, 255, 0.45)";
    const startAngle = right ? Math.PI * 0.5 : -Math.PI * 0.5;
    const endAngle = right ? Math.PI * 1.5 : Math.PI * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 78, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  function drawGoal(x, y, right) {
    const depth = 22;
    const height = 180;
    const goalLineX = right ? 976 : 24;
    const boxX = right ? goalLineX : goalLineX - depth;
    const teamColor = right ? "#ff4664" : "#18a8ff";
    const radii = right ? [0, 10, 10, 0] : [10, 0, 0, 10];

    ctx.save();

    ctx.beginPath();
    ctx.roundRect(boxX, y, depth, height, radii);
    ctx.fillStyle = "#132936";
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(216, 241, 237, 0.28)";
    ctx.lineWidth = 1.2;
    const step = 9;
    for (let d = -height; d < depth + height; d += step) {
      ctx.beginPath();
      ctx.moveTo(boxX + d, y);
      ctx.lineTo(boxX + d - height, y + height);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(boxX + d - height, y);
      ctx.lineTo(boxX + d, y + height);
      ctx.stroke();
    }

    const shade = ctx.createLinearGradient(
      right ? goalLineX : boxX,
      0,
      right ? boxX + depth : goalLineX,
      0
    );
    shade.addColorStop(right ? 0 : 1, "rgba(0, 0, 0, 0.35)");
    shade.addColorStop(right ? 1 : 0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shade;
    ctx.fillRect(boxX, y, depth, height);
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(boxX, y, depth, height, radii);
    ctx.strokeStyle = "#d8f1ed";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(goalLineX, y + 4);
    ctx.lineTo(goalLineX, y + height - 4);
    ctx.stroke();
    ctx.restore();

    [y, y + height].forEach((postY) => {
      ctx.beginPath();
      ctx.arc(goalLineX, postY, 5, 0, Math.PI * 2);
      ctx.fillStyle = teamColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    });

    ctx.restore();
  }




  function drawPlayer(player) {
    const color = player.team === "blue" ? "#119eef" : "#ef3659";
    ctx.save(); ctx.translate(player.x, player.y);
    if (player.id === playerId) { ctx.strokeStyle = "#b9f227"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, 33, 0, Math.PI * 2); ctx.stroke(); }
    ctx.shadowColor = color; ctx.shadowBlur = 17; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    const selectedAvatar = player.id === playerId ? avatarImage : avatarImages.get(player.id);
    if (selectedAvatar) {
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.clip();
      const side = Math.min(selectedAvatar.width, selectedAvatar.height);
      ctx.drawImage(selectedAvatar, (selectedAvatar.width-side)/2, (selectedAvatar.height-side)/2, side, side, -26, -26, 52, 52);
      ctx.restore();
    }
    ctx.shadowBlur = 0; ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.beginPath(); ctx.arc(-7, -8, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "white"; ctx.font = "900 15px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(player.number, 0, 1);
    ctx.shadowBlur = 0; ctx.font = "800 15px system-ui"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(216,241,237,.95)";
    ctx.strokeText(player.name || `Jugador ${player.id}`, 0, -39);
    ctx.fillStyle = "#07121b"; ctx.fillText(player.name || `Jugador ${player.id}`, 0, -39);
    if (!player.connected) { ctx.fillStyle = "rgba(6,15,21,.62)"; ctx.beginPath(); ctx.arc(0,0,26,0,Math.PI*2); ctx.fill(); }
    ctx.restore();
  }

  
  function drawPuck(puck) {
    ctx.save();
    ctx.translate(puck.x, puck.y);
    ctx.shadowColor = "rgba(0, 0, 0, .45)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    ctx.fillStyle = "#1f2428";
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "#3d454c";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, .14)";
    ctx.beginPath();
    ctx.arc(-4, -5, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }



  connect();
  draw();
})();
