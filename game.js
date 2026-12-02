/**
 * Motor lógico de Neon 2048.
 * Compatible con navegador clásico (file:// y http://) y con Node.js (CommonJS).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.Neon2048 = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  const BOARD_SIZE = 4;
  const SUPPORTED_SIZES = [3, 4, 5];
  const WIN_VALUE = 2048;

  /**
   * Normaliza el tamaño del tablero a uno de los valores soportados (3, 4 o 5).
   * @param {number} size
   * @returns {number}
   */
  function normalizeBoardSize(size) {
    return SUPPORTED_SIZES.includes(size) ? size : BOARD_SIZE;
  }

  /**
   * Devuelve el valor objetivo según el tamaño de la cuadrícula.
   * @param {number} size
   * @returns {number}
   */
  function getTargetForSize(size) {
    return normalizeBoardSize(size) === 3 ? 512 : WIN_VALUE;
  }

  /**
   * Crea una matriz cuadrada vacía inicializada con ceros.
   * @param {number} size
   * @returns {number[][]}
   */
  function createEmptyBoard(size = BOARD_SIZE) {
    return Array.from({ length: size }, () => Array(size).fill(0));
  }

  /**
   * Devuelve una copia profunda de un tablero 2D.
   * @param {number[][]} board
   * @returns {number[][]}
   */
  function cloneBoard(board) {
    return board.map((row) => [...row]);
  }

  /**
   * Compara si dos tableros tienen exactamente los mismos valores.
   * @param {number[][]} first
   * @param {number[][]} second
   * @returns {boolean}
   */
  function boardsEqual(first, second) {
    for (let r = 0; r < first.length; r += 1) {
      for (let c = 0; c < first[r].length; c += 1) {
        if (first[r][c] !== second[r][c]) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Lista todas las coordenadas vacías (valor 0) del tablero.
   * @param {number[][]} board
   * @returns {Array<{ row: number, col: number }>}
   */
  function getEmptyCells(board) {
    const empty = [];
    for (let row = 0; row < board.length; row += 1) {
      for (let col = 0; col < board[row].length; col += 1) {
        if (board[row][col] === 0) {
          empty.push({ row, col });
        }
      }
    }
    return empty;
  }

  /**
   * Inserta una ficha aleatoria (90% valor 2, 10% valor 4) en una celda libre.
   * @param {number[][]} board
   * @param {() => number} rng
   * @returns {{ board: number[][], spawned: { row: number, col: number, value: number } | null }}
   */
  function addRandomTile(board, rng = Math.random) {
    const emptyCells = getEmptyCells(board);
    if (emptyCells.length === 0) {
      return { board: cloneBoard(board), spawned: null };
    }

    const chosen = emptyCells[Math.floor(rng() * emptyCells.length)];
    const value = rng() < 0.9 ? 2 : 4;
    const nextBoard = cloneBoard(board);
    nextBoard[chosen.row][chosen.col] = value;

    return {
      board: nextBoard,
      spawned: { row: chosen.row, col: chosen.col, value },
    };
  }

  /**
   * Desliza y fusiona una única fila hacia la izquierda.
   * @param {number[]} row
   * @returns {{ row: number[], gainedScore: number, mergedCols: number[] }}
   */
  function slideRowLeft(row) {
    const compact = row.filter((value) => value !== 0);
    const merged = [];
    const mergedCols = [];
    let gainedScore = 0;

    for (let i = 0; i < compact.length; i += 1) {
      if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
        const combined = compact[i] * 2;
        merged.push(combined);
        mergedCols.push(merged.length - 1);
        gainedScore += combined;
        i += 1;
      } else {
        merged.push(compact[i]);
      }
    }

    while (merged.length < row.length) {
      merged.push(0);
    }

    return { row: merged, gainedScore, mergedCols };
  }

  /**
   * Transpone una matriz (intercambia filas por columnas).
   * @param {number[][]} board
   * @returns {number[][]}
   */
  function transposeBoard(board) {
    const size = board.length;
    const result = createEmptyBoard(size);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        result[c][r] = board[r][c];
      }
    }
    return result;
  }

  /**
   * Invierte el orden horizontal de cada fila.
   * @param {number[][]} board
   * @returns {number[][]}
   */
  function reverseRows(board) {
    return board.map((row) => [...row].reverse());
  }

  /**
   * Aplica un movimiento completo en una de las cuatro direcciones válidas.
   * @param {number[][]} board
   * @param {"left" | "right" | "up" | "down"} direction
   */
  function applyMove(board, direction) {
    const size = board.length;
    const isVertical = direction === "up" || direction === "down";
    const isReversed = direction === "right" || direction === "down";

    let working = isVertical ? transposeBoard(board) : cloneBoard(board);
    if (isReversed) {
      working = reverseRows(working);
    }

    let totalGain = 0;
    const rawMerged = [];
    const slid = working.map((row, rowIndex) => {
      const { row: nextRow, gainedScore, mergedCols } = slideRowLeft(row);
      totalGain += gainedScore;
      mergedCols.forEach((colIndex) => {
        rawMerged.push({ row: rowIndex, col: colIndex });
      });
      return nextRow;
    });

    let finalBoard = isReversed ? reverseRows(slid) : slid;
    if (isVertical) {
      finalBoard = transposeBoard(finalBoard);
    }

    const mergedCells = rawMerged.map(({ row, col }) => {
      const mappedCol = isReversed ? size - 1 - col : col;
      return isVertical
        ? { row: mappedCol, col: row }
        : { row, col: mappedCol };
    });

    return {
      board: finalBoard,
      moved: !boardsEqual(board, finalBoard),
      gainedScore: totalGain,
      mergedCells,
    };
  }

  /**
   * Indica si existe al menos una ficha con el valor objetivo.
   * @param {number[][]} board
   * @param {number} target
   * @returns {boolean}
   */
  function hasWon(board, target = WIN_VALUE) {
    return board.some((row) => row.some((value) => value >= target));
  }

  /**
   * Comprueba si todavía existe algún movimiento legal.
   * @param {number[][]} board
   * @returns {boolean}
   */
  function canMove(board) {
    const size = board.length;
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const value = board[r][c];
        if (value === 0) return true;
        if (r + 1 < size && board[r + 1][c] === value) return true;
        if (c + 1 < size && board[r][c + 1] === value) return true;
      }
    }
    return false;
  }

  /**
   * Crea el estado inicial de una nueva partida con dos fichas aleatorias.
   * @param {number} size
   * @param {() => number} rng
   */
  function createInitialState(size = BOARD_SIZE, rng = Math.random) {
    const validSize = normalizeBoardSize(size);
    const first = addRandomTile(createEmptyBoard(validSize), rng);
    const second = addRandomTile(first.board, rng);

    return {
      size: validSize,
      target: getTargetForSize(validSize),
      board: second.board,
      score: 0,
      won: false,
      keepPlaying: false,
      gameOver: false,
      lastSpawned: second.spawned,
      lastMerged: [],
    };
  }

  /**
   * Valida que un estado serializado tenga estructura segura.
   * @param {unknown} candidate
   * @returns {boolean}
   */
  function isValidSavedState(candidate) {
    if (!candidate || typeof candidate !== "object") return false;
    const { board, score, size, target, won, keepPlaying, gameOver } = candidate;
    if (!SUPPORTED_SIZES.includes(size)) return false;
    if (!Array.isArray(board) || board.length !== size) return false;
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0) return false;
    if (typeof target !== "number" || !Number.isFinite(target) || target < 16) return false;
    if (
      typeof won !== "boolean" ||
      typeof keepPlaying !== "boolean" ||
      typeof gameOver !== "boolean"
    ) {
      return false;
    }

    return board.every(
      (row) =>
        Array.isArray(row) &&
        row.length === size &&
        row.every((cell) => Number.isInteger(cell) && cell >= 0)
    );
  }

  /**
   * Ejecuta un turno del juego y devuelve el siguiente estado junto con copia del previo.
   * @param {ReturnType<typeof createInitialState>} state
   * @param {"left" | "right" | "up" | "down"} direction
   * @param {() => number} rng
   */
  function stepGame(state, direction, rng = Math.random) {
    if (state.gameOver || (state.won && !state.keepPlaying)) {
      return { nextState: state, moved: false, previousState: null };
    }

    const moveResult = applyMove(state.board, direction);
    if (!moveResult.moved) {
      return { nextState: state, moved: false, previousState: null };
    }

    const size = normalizeBoardSize(state.size ?? state.board.length);
    const target = state.target ?? getTargetForSize(size);

    const previousState = {
      size,
      target,
      board: cloneBoard(state.board),
      score: state.score,
      won: state.won,
      keepPlaying: state.keepPlaying,
      gameOver: state.gameOver,
      lastSpawned: null,
      lastMerged: [],
    };

    const { board: withTile, spawned } = addRandomTile(moveResult.board, rng);
    const nextScore = state.score + moveResult.gainedScore;
    const reachedTarget = state.won || hasWon(withTile, target);
    const nextGameOver = !canMove(withTile);

    return {
      moved: true,
      previousState,
      nextState: {
        size,
        target,
        board: withTile,
        score: nextScore,
        won: reachedTarget,
        keepPlaying: state.keepPlaying,
        gameOver: nextGameOver,
        lastSpawned: spawned,
        lastMerged: moveResult.mergedCells,
      },
    };
  }

  return {
    BOARD_SIZE,
    SUPPORTED_SIZES,
    WIN_VALUE,
    normalizeBoardSize,
    getTargetForSize,
    createEmptyBoard,
    cloneBoard,
    boardsEqual,
    getEmptyCells,
    addRandomTile,
    slideRowLeft,
    transposeBoard,
    reverseRows,
    applyMove,
    hasWon,
    canMove,
    createInitialState,
    isValidSavedState,
    stepGame,
  };
});
