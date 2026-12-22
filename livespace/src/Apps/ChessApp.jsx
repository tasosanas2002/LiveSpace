// src/Frontend/Apps/ChessApp.jsx
import React, { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import "./ChessApp.css";

const DEFAULT_SIZE = 520;

// Copy a game with its move history (building from FEN alone would lose it)
function cloneGame(g) {
  const next = new Chess();
  next.loadPgn(g.pgn());
  return next;
}

export default function ChessApp() {
  const [game, setGame] = useState(() => new Chess());
  const gameRef = useRef(null);
  const [boardWidth, setBoardWidth] = useState(DEFAULT_SIZE);

  const [mode, setMode] = useState("ai"); // "ai" | "human"
  const modeRef = useRef("ai");

  const [status, setStatus] = useState("White to move");
  const [waitingAi, setWaitingAi] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);

  // Fit the board to its column
  const boardRef = useRef(null);
  useEffect(() => {
    const el = boardRef.current;
    const ro = new ResizeObserver(() => setBoardWidth(Math.floor(Math.min(el.clientWidth, 620))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const refreshStatus = (g) => {
    if (g.isGameOver()) {
      if (g.isCheckmate()) {
        setStatus(`Checkmate — ${g.turn() === "w" ? "Black" : "White"} wins`);
      } else if (g.isStalemate()) {
        setStatus("Draw — stalemate");
      } else if (g.isThreefoldRepetition()) {
        setStatus("Draw — threefold repetition");
      } else if (g.isInsufficientMaterial()) {
        setStatus("Draw — insufficient material");
      } else if (g.isDraw()) {
        setStatus("Draw");
      } else {
        setStatus("Game over");
      }
    } else if (g.inCheck()) {
      setStatus(`${g.turn() === "w" ? "White" : "Black"} to move — check!`);
    } else {
      setStatus(`${g.turn() === "w" ? "White" : "Black"} to move`);
    }
  };

  // Basic AI: random legal move
  const aiMove = () => {
    setWaitingAi(false);
    const g = gameRef.current;
    // The game may have been reset or switched to two players while waiting
    if (!g || g.isGameOver() || g.turn() !== "b" || modeRef.current !== "ai") return;
    const legal = g.moves();
    if (!legal.length) return;

    const next = cloneGame(g);
    next.move(legal[Math.floor(Math.random() * legal.length)]);
    setGame(next);
    refreshStatus(next);
  };

  const undo = () => {
    const next = cloneGame(game);
    next.undo();
    // Against the computer, take back its reply too so it's your turn again
    if (mode === "ai" && next.turn() === "b") next.undo();
    setGame(next);
    refreshStatus(next);
  };

  // Only set promotion when it’s actually a pawn reaching last rank
  const promotionFor = (g, from, to) => {
    const piece = g.get(from);
    if (!piece || piece.type !== "p") return undefined;
    const rank = to[1];
    if ((piece.color === "w" && rank === "8") || (piece.color === "b" && rank === "1")) {
      return "q";
    }
    return undefined;
  };

  const onDrop = (sourceSquare, targetSquare) => {
    // Try the move on a clone; NEVER let exceptions bubble up
    let moved = false;
    let after;
    try {
      const test = cloneGame(game);
      const moveObj = {
        from: sourceSquare,
        to: targetSquare,
        promotion: promotionFor(test, sourceSquare, targetSquare),
      };
      const res = test.move(moveObj);
      if (!res) return false; // illegal -> snap back

      moved = true;
      after = test;
    } catch {
      return false; // illegal or malformed -> snap back
    }

    if (!moved) return false;

    // Commit the valid move
    const g = after;
    setGame(g);
    refreshStatus(g);

    // If vs AI and not over, make AI move shortly
    if (modeRef.current === "ai" && !g.isGameOver()) {
      setWaitingAi(true);
      setTimeout(aiMove, 350);
    }
    return true;
  };

  const resetGame = () => {
    setGame(new Chess());
    setWaitingAi(false);
    setStatus("White to move");
  };

  const moves = game.history();
  const rounds = [];
  for (let i = 0; i < moves.length; i += 2) rounds.push([moves[i], moves[i + 1]]);

  return (
    <div className="page game">
      <header className="game-head">
        <h1 className="page-title">Chess</h1>
        <select
          className="input"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setWaitingAi(false);
          }}
          aria-label="Opponent"
        >
          <option value="ai">Against the computer</option>
          <option value="human">Two players, one screen</option>
        </select>
        <button className="btn btn-primary" onClick={resetGame}>New game</button>
      </header>

      <div className="chess">
        <div ref={boardRef} className="chess-board">
          <Chessboard
            id="livespace-chess"
            position={game.fen()}
            onPieceDrop={onDrop}
            boardWidth={boardWidth}
            customBoardStyle={{ borderRadius: 18 }}
            customLightSquareStyle={{ backgroundColor: "#dff3f1" }}
            customDarkSquareStyle={{ backgroundColor: "#3c8f8c" }}
            animationDuration={200}
            arePiecesDraggable={!waitingAi && !game.isGameOver()}
          />
        </div>

        <aside className="card chess-side">
          <p className="chess-status" role="status">
            {waitingAi ? "The computer is thinking…" : status}
          </p>
          {rounds.length === 0 ? (
            <p className="muted">Drag a white piece to make the first move.</p>
          ) : (
            <ol className="chess-moves">
              {rounds.map(([w, b], i) => (
                <li key={i}><span>{w}</span><span>{b || ""}</span></li>
              ))}
            </ol>
          )}
          <div className="btn-row">
            <button className="btn btn-sm" onClick={undo} disabled={moves.length === 0 || waitingAi}>Undo</button>
            <button
              className="btn btn-sm"
              onClick={() => navigator.clipboard.writeText(game.pgn())}
              disabled={moves.length === 0}
            >
              Copy moves
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
