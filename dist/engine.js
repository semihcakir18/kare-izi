import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';

const values = { p:100, n:320, b:330, r:500, q:900, k:0 };
function evaluate(chess) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -10000 : 10000;
  if (chess.isDraw()) return 0;
  return chess.board().reduce((total, rank, row) => total + rank.reduce((sum, piece, file) => {
    if (!piece) return sum;
    const center = (7 - Math.abs(row - 3.5) - Math.abs(file - 3.5)) * 5;
    return sum + (piece.color === 'w' ? 1 : -1) * (values[piece.type] + (piece.type === 'k' ? -center : center));
  }, 0), 0);
}
self.onmessage = ({data: {id, fen}}) => {
  const chess = new Chess(fen);
  const side = chess.turn() === 'w' ? 1 : -1;
  const candidates = chess.moves({verbose:true}).map(move => {
    chess.move(move);
    let score = evaluate(chess);
    const replies = chess.moves({verbose:true});
    if (replies.length) {
      score = side * Math.min(...replies.map(reply => {
        chess.move(reply);
        const value = evaluate(chess);
        chess.undo();
        return side * value;
      }));
    }
    chess.undo();
    return {san:move.san, from:move.from, to:move.to, score};
  }).sort((a,b) => side * (b.score-a.score));
  postMessage({id,candidates});
};
