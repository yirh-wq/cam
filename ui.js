/**
 * Controlador de interfaz de Neon 2048.
 * Compatible con carga directa (file://) y servidor HTTP.
 */
(function (root, factory) {
  const gameApi =
    typeof module === "object" && module.exports
      ? require("./game.js")
      : root.Neon2048;
  const uiApi = factory(gameApi);
  if (typeof module === "object" && module.exports) {
    module.exports = uiApi;
  }
  root.Neon2048UI = uiApi;
})(typeof globalThis !== "undefined" ? globalThis : window, function (Game) {
  const {
    BOARD_SIZE,
    createInitialState,
    isValidSavedState,
    normalizeBoardSize,
    stepGame,
  } = Game;

  const LEGACY_BEST_SCORE_KEY = "neon_2048_best_score";
  const BEST_SCORE_PREFIX = "neon_2048_best_score_";
  const SAVED_GAME_KEY = "neon_2048_saved_game";
  const SOUND_PREF_KEY = "neon_2048_sound_enabled";
  const SWIPE_MIN_DISTANCE = 32;
  const SWIPE_MAX_DURATION_MS = 600;

  const KEY_TO_DIRECTION = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    w: "up",
    W: "up",
    s: "down",
    S: "down",
    a: "left",
    A: "left",
    d: "right",
    D: "right",
  };

  const DIRECTION_LABELS = {
    up: "arriba",
    down: "abajo",
    left: "izquierda",
    right: "derecha",
  };

  /**
   * Lee el récord almacenado en localStorage para un tamaño de tablero.
   * @param {number} size
   * @returns {number}
   */
  function loadBestScore(size = BOARD_SIZE) {
    const validSize = normalizeBoardSize(size);
    try {
      const raw =
        window.localStorage.getItem(`${BEST_SCORE_PREFIX}${validSize}`) ??
        (validSize === 4 ? window.localStorage.getItem(LEGACY_BEST_SCORE_KEY) : null);
      const parsed = Number.parseInt(raw ?? "0", 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Persiste el récord por tamaño de tablero en localStorage.
   * @param {number} size
   * @param {number} score
   */
  function saveBestScore(size, score) {
    const validSize = normalizeBoardSize(size);
    try {
      window.localStorage.setItem(`${BEST_SCORE_PREFIX}${validSize}`, String(score));
    } catch {
      // Sin persistencia disponible en entornos restringidos.
    }
  }

  /**
   * Lee la preferencia de sonido guardada en localStorage (activada por defecto).
   * @returns {boolean}
   */
  function loadSoundPreference() {
    try {
      const raw = window.localStorage.getItem(SOUND_PREF_KEY);
      return raw !== "false";
    } catch {
      return true;
    }
  }

  /**
   * Guarda la preferencia de sonido en localStorage.
   * @param {boolean} enabled
   */
  function saveSoundPreference(enabled) {
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, String(Boolean(enabled)));
    } catch {
      // Ignorar errores de almacenamiento.
    }
  }

  /**
   * Guarda la partida en curso y el paso previo para deshacer tras recargar.
   * @param {object} state
   * @param {object | null} previousState
   */
  function saveGameSnapshot(state, previousState) {
    try {
      window.localStorage.setItem(
        SAVED_GAME_KEY,
        JSON.stringify({ state, previousState })
      );
    } catch {
      // Ignorar errores de cuota o privacidad.
    }
  }

  /**
   * Recupera y valida la partida autoguardada en localStorage.
   * @returns {{ state: object, previousState: object | null } | null}
   */
  function loadSavedGame() {
    try {
      const raw = window.localStorage.getItem(SAVED_GAME_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !isValidSavedState(parsed.state)) {
        return null;
      }

      const previousState =
        parsed.previousState && isValidSavedState(parsed.previousState)
          ? parsed.previousState
          : null;

      return { state: parsed.state, previousState };
    } catch {
      return null;
    }
  }

  /**
   * Motor de audio procedural con Web Audio API (sin archivos externos).
   * @param {boolean} initialEnabled
   */
  function createSoundEngine(initialEnabled = true) {
    let enabled = Boolean(initialEnabled);
    let audioCtx = null;

    const getContext = () => {
      if (!enabled || typeof window === "undefined") return null;
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtx) {
        audioCtx = new AudioCtor();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    };

    const playTone = (frequency, duration, type = "sine", volume = 0.06, delay = 0) => {
      const ctx = getContext();
      if (!ctx) return;

      const startTime = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(frequency, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    };

    const play = (effect, meta = {}) => {
      if (!enabled) return;
      if (effect === "start") {
        playTone(329.63, 0.09, "triangle", 0.055, 0);
        playTone(440.0, 0.09, "triangle", 0.055, 0.07);
        playTone(659.25, 0.14, "triangle", 0.065, 0.14);
      } else if (effect === "move") {
        playTone(200, 0.045, "sine", 0.025);
      } else if (effect === "merge") {
        const peak = Math.max(4, meta.maxMergedValue || 4);
        const baseFreq = Math.min(740, 420 + Math.log2(peak) * 28);
        playTone(baseFreq, 0.08, "sine", 0.06, 0);
        playTone(baseFreq * 1.5, 0.1, "triangle", 0.045, 0.035);
      } else if (effect === "win") {
        playTone(523.25, 0.11, "triangle", 0.065, 0);
        playTone(659.25, 0.11, "triangle", 0.065, 0.08);
        playTone(783.99, 0.11, "triangle", 0.07, 0.16);
        playTone(1046.5, 0.22, "triangle", 0.075, 0.24);
      } else if (effect === "gameover") {
        playTone(311.13, 0.14, "sawtooth", 0.04, 0);
        playTone(246.94, 0.14, "sawtooth", 0.04, 0.12);
        playTone(164.81, 0.24, "sawtooth", 0.045, 0.24);
      }
    };

    return {
      play,
      isEnabled: () => enabled,
      setEnabled: (nextEnabled) => {
        enabled = Boolean(nextEnabled);
      },
    };
  }

  /**
   * Determina la clase CSS correspondiente al valor de la ficha.
   * @param {number} value
   * @returns {string}
   */
  function getTileClass(value) {
    if (value === 0) return "";
    return value <= 2048 ? `tile-${value}` : "tile-super";
  }

  /**
   * Actualiza la capa modal de victoria o fin de partida.
   * @param {object} state
   * @param {number} target
   * @param {object} els
   */
  function renderOverlay(state, target, els) {
    if (state.won && !state.keepPlaying) {
      els.overlayTitle.textContent = `¡Alcanzaste ${target}!`;
      els.overlayMessage.textContent =
        "Puedes seguir jugando para aumentar tu puntuación o iniciar una nueva partida.";
      els.continueButton.hidden = false;
      els.overlay.hidden = false;
      return;
    }

    if (state.gameOver) {
      els.overlayTitle.textContent = "Fin de la partida";
      els.overlayMessage.textContent = `No quedan movimientos disponibles. Puntuación final: ${state.score}.`;
      els.continueButton.hidden = true;
      els.overlay.hidden = false;
      return;
    }

    els.overlay.hidden = true;
  }

  /**
   * Renderiza el estado actual del tablero, puntuación, tamaño y capa de resultado.
   * @param {object} state
   * @param {number} bestScore
   * @param {object | null} previousState
   * @param {boolean} soundEnabled
   * @param {object} els
   */
  function renderGame(state, bestScore, previousState, soundEnabled, els) {
    const size = normalizeBoardSize(state.size ?? state.board.length);
    const target = state.target ?? 2048;

    els.scoreValue.textContent = String(state.score);
    els.bestValue.textContent = String(bestScore);
    els.targetBadge.textContent = String(target);
    els.targetInstruction.textContent = String(target);
    els.undoButton.disabled = previousState === null;

    els.soundButton.setAttribute("aria-pressed", String(soundEnabled));
    els.soundButton.textContent = soundEnabled ? "Sonido: ON" : "Sonido: OFF";

    els.sizeButtons.forEach((button) => {
      const btnSize = Number.parseInt(button.getAttribute("data-size") ?? "4", 10);
      button.setAttribute("aria-pressed", String(btnSize === size));
    });

    els.board.style.setProperty("--board-size", String(size));
    els.board.setAttribute("data-size", String(size));
    els.board.setAttribute("aria-label", `Tablero de Neon 2048 de ${size} por ${size}`);

    const mergedKeys = new Set(
      (state.lastMerged ?? []).map(({ row, col }) => `${row}-${col}`)
    );

    const fragment = document.createDocumentFragment();
    state.board.forEach((rowValues, row) => {
      rowValues.forEach((value, col) => {
        const cell = document.createElement("div");
        cell.className = "tile-cell";
        cell.setAttribute("role", "gridcell");

        if (value > 0) {
          cell.classList.add(getTileClass(value));
          cell.textContent = String(value);
          cell.setAttribute("aria-label", `Ficha ${value}`);

          if (
            state.lastSpawned &&
            state.lastSpawned.row === row &&
            state.lastSpawned.col === col
          ) {
            cell.classList.add("tile-new");
          }
          if (mergedKeys.has(`${row}-${col}`)) {
            cell.classList.add("tile-merged");
          }
        } else {
          cell.setAttribute("aria-label", "Celda vacía");
        }

        fragment.appendChild(cell);
      });
    });

    els.board.replaceChildren(fragment);
    renderOverlay(state, target, els);
  }

  /**
   * Registra detección de gestos táctiles (swipe) en un elemento DOM.
   * @param {HTMLElement} element
   * @param {(direction: "left" | "right" | "up" | "down") => void} onSwipe
   */
  function attachSwipeController(element, onSwipe) {
    let startX = 0;
    let startY = 0;
    let startTime = 0;

    element.addEventListener(
      "touchstart",
      (event) => {
        const touch = event.changedTouches[0];
        if (!touch) return;
        startX = touch.clientX;
        startY = touch.clientY;
        startTime = Date.now();
      },
      { passive: true }
    );

    element.addEventListener(
      "touchend",
      (event) => {
        const touch = event.changedTouches[0];
        if (!touch) return;

        const deltaX = touch.clientX - startX;
        const deltaY = touch.clientY - startY;
        const elapsed = Date.now() - startTime;

        if (elapsed > SWIPE_MAX_DURATION_MS) return;

        const absX = Math.abs(deltaX);
        const absY = Math.abs(deltaY);
        if (Math.max(absX, absY) < SWIPE_MIN_DISTANCE) return;

        if (absX > absY) {
          onSwipe(deltaX > 0 ? "right" : "left");
        } else {
          onSwipe(deltaY > 0 ? "down" : "up");
        }
      },
      { passive: true }
    );
  }

  /**
   * Inicializa la interfaz del juego y enlaza los eventos del usuario.
   */
  function initApp() {
    const els = {
      board: document.getElementById("game-board"),
      scoreValue: document.getElementById("score-value"),
      bestValue: document.getElementById("best-value"),
      targetBadge: document.getElementById("target-badge"),
      targetInstruction: document.getElementById("target-instruction"),
      newGameButton: document.getElementById("btn-new-game"),
      undoButton: document.getElementById("btn-undo"),
      soundButton: document.getElementById("btn-sound"),
      sizeButtons: document.querySelectorAll("[data-size]"),
      overlay: document.getElementById("game-overlay"),
      overlayTitle: document.getElementById("overlay-title"),
      overlayMessage: document.getElementById("overlay-message"),
      continueButton: document.getElementById("btn-continue"),
      retryButton: document.getElementById("btn-retry"),
      statusNote: document.getElementById("status-announcement"),
      dpadButtons: document.querySelectorAll("[data-dir]"),
    };

    if (!els.board) return;

    const restored = loadSavedGame();
    let state = restored ? restored.state : createInitialState(BOARD_SIZE);
    let previousState = restored ? restored.previousState : null;
    let bestScore = loadBestScore(state.size);
    const soundEngine = createSoundEngine(loadSoundPreference());

    const updateView = (announcement, persist = true) => {
      bestScore = Math.max(bestScore, loadBestScore(state.size));
      if (state.score > bestScore) {
        bestScore = state.score;
        saveBestScore(state.size, bestScore);
      }
      if (persist) {
        saveGameSnapshot(state, previousState);
      }
      if (announcement) {
        els.statusNote.textContent = announcement;
      }
      renderGame(state, bestScore, previousState, soundEngine.isEnabled(), els);
    };

    const handleMove = (direction) => {
      const result = stepGame(state, direction);
      if (!result.moved) {
        els.statusNote.textContent = `Sin cambios hacia ${DIRECTION_LABELS[direction]}.`;
        return;
      }

      const wasWon = state.won;
      previousState = result.previousState;
      state = result.nextState;

      if (!wasWon && state.won) {
        soundEngine.play("win");
      } else if (state.gameOver) {
        soundEngine.play("gameover");
      } else if (state.lastMerged.length > 0) {
        const maxMergedValue = state.lastMerged.reduce((max, { row, col }) => {
          const val = state.board[row]?.[col] ?? 0;
          return val > max ? val : max;
        }, 4);
        soundEngine.play("merge", { maxMergedValue });
      } else {
        soundEngine.play("move");
      }

      updateView(`Movimiento hacia ${DIRECTION_LABELS[direction]}. Puntos: ${state.score}.`);
    };

    const startNewGame = (targetSize = state.size) => {
      const nextSize = normalizeBoardSize(targetSize);
      state = createInitialState(nextSize);
      previousState = null;
      bestScore = loadBestScore(nextSize);
      soundEngine.play("start");
      updateView(`Nueva partida ${nextSize}×${nextSize} iniciada.`);
    };

    const handleUndo = () => {
      if (!previousState) return;
      state = previousState;
      previousState = null;
      soundEngine.play("move");
      updateView("Último movimiento deshecho.");
    };

    const handleContinue = () => {
      state = { ...state, keepPlaying: true };
      updateView("Modo infinito activado. ¡Sigue sumando puntos!");
    };

    const handleToggleSound = () => {
      const next = !soundEngine.isEnabled();
      soundEngine.setEnabled(next);
      saveSoundPreference(next);
      if (next) {
        soundEngine.play("merge");
      }
      updateView(next ? "Efectos de sonido activados." : "Efectos de sonido silenciados.", false);
    };

    window.addEventListener("keydown", (event) => {
      const direction = KEY_TO_DIRECTION[event.key];
      if (!direction) return;
      event.preventDefault();
      handleMove(direction);
    });

    els.dpadButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const dir = button.getAttribute("data-dir");
        if (dir) handleMove(dir);
      });
    });

    els.sizeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const chosenSize = Number.parseInt(button.getAttribute("data-size") ?? "4", 10);
        startNewGame(chosenSize);
      });
    });

    attachSwipeController(els.board, handleMove);
    els.newGameButton.addEventListener("click", () => startNewGame(state.size));
    els.retryButton.addEventListener("click", () => startNewGame(state.size));
    els.undoButton.addEventListener("click", handleUndo);
    els.continueButton.addEventListener("click", handleContinue);
    els.soundButton.addEventListener("click", handleToggleSound);

    updateView(
      restored
        ? `Partida ${state.size}×${state.size} restaurada. Puntos: ${state.score}.`
        : "Listo para jugar. Realiza tu primer movimiento.",
      false
    );
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initApp);
    } else {
      initApp();
    }
  }

  return {
    loadBestScore,
    saveBestScore,
    loadSoundPreference,
    saveSoundPreference,
    saveGameSnapshot,
    loadSavedGame,
    createSoundEngine,
    getTileClass,
    renderGame,
    attachSwipeController,
    initApp,
  };
});
