import { randomBytes } from "node:crypto";
import type { RoomView } from "../shared/protocol.js";
import { BOARD_SIZE, randomFleet, shipCells, torpedoArea, radarArea, type Cell } from "../shared/rules.js";
import type { Player, Room } from "./room.js";

export type BotAction =
  | { kind: "fire"; x: number; y: number }
  | { kind: "radar"; x: number; y: number }
  | { kind: "torpedo"; x: number; y: number };

const key = (x: number, y: number) => `${x},${y}`;
const inBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < BOARD_SIZE && y < BOARD_SIZE;

/**
 * Picks the computer's next move from what it is allowed to see (its own RoomView),
 * so it never peeks at the human's ships.
 *
 * 1. Finish ships it has already hit (neighbours of open hits, along the hit line first).
 *    With a torpedo left and a crowded target area, it torpedoes instead.
 * 2. Shoot ship cells its radar found.
 * 3. With radar left and nothing to chase, scan the largest unknown 4x4 area.
 * 4. Otherwise fire at a random checkerboard cell that is not known to be empty.
 */
export function chooseAction(v: RoomView, rand: () => number = Math.random): BotAction {
  const shot = new Set(v.myShots.map((s) => key(s.x, s.y)));
  const sunk = new Set(v.enemySunk.flatMap((p) => shipCells(p).map(([x, y]) => key(x, y))));
  const openHits = v.myShots.filter((s) => s.outcome !== "miss" && !sunk.has(key(s.x, s.y)));
  const found = new Set<string>();
  const knownEmpty = new Set<string>();
  for (const scan of v.myScans) {
    const ships = new Set(scan.found.map(([x, y]) => key(x, y)));
    for (const [x, y] of scan.area) (ships.has(key(x, y)) ? found : knownEmpty).add(key(x, y));
  }
  const free = (x: number, y: number) => inBoard(x, y) && !shot.has(key(x, y)) && !knownEmpty.has(key(x, y));
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const weapons = v.you.weapons;

  if (openHits.length) {
    const candidates: Cell[] = [];
    for (const h of openHits) {
      const lineH = openHits.some((o) => o.y === h.y && Math.abs(o.x - h.x) === 1);
      const lineV = openHits.some((o) => o.x === h.x && Math.abs(o.y - h.y) === 1);
      const dirs: Cell[] =
        lineH && !lineV ? [[1, 0], [-1, 0]] : lineV && !lineH ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dy] of dirs) if (free(h.x + dx, h.y + dy)) candidates.push([h.x + dx, h.y + dy]);
    }
    const last = openHits.at(-1)!;
    if (weapons.torpedo > 0 && openHits.length === 1) {
      const fresh = torpedoArea(last.x, last.y).filter(([x, y]) => free(x, y)).length;
      if (fresh >= 6) return { kind: "torpedo", x: last.x, y: last.y };
    }
    if (candidates.length) {
      const [x, y] = pick(candidates);
      return { kind: "fire", x, y };
    }
  }

  const targets = [...found].map((k) => k.split(",").map(Number) as Cell).filter(([x, y]) => !shot.has(key(x, y)));
  if (targets.length) {
    const [x, y] = pick(targets);
    return { kind: "fire", x, y };
  }

  if (weapons.radar > 0 && v.myShots.length >= 2) {
    let best: Cell = [0, 0];
    let bestScore = -1;
    for (let y = 0; y <= BOARD_SIZE - 4; y++) {
      for (let x = 0; x <= BOARD_SIZE - 4; x++) {
        const score = radarArea(x, y).filter(([cx, cy]) => free(cx, cy)).length + rand() * 0.5;
        if (score > bestScore) {
          bestScore = score;
          best = [x, y];
        }
      }
    }
    return { kind: "radar", x: best[0], y: best[1] };
  }

  const all: Cell[] = [];
  for (let y = 0; y < BOARD_SIZE; y++) for (let x = 0; x < BOARD_SIZE; x++) if (free(x, y)) all.push([x, y]);
  const parity = all.filter(([x, y]) => (x + y) % 2 === 0);
  const pool = parity.length ? parity : all.length ? all : fallback(shot);
  const [x, y] = pick(pool);
  return { kind: "fire", x, y };
}

function fallback(shot: Set<string>): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < BOARD_SIZE; y++) for (let x = 0; x < BOARD_SIZE; x++) if (!shot.has(key(x, y))) out.push([x, y]);
  return out;
}

/** Creates the computer player. It reacts to room updates after `delayMs`, like a human taking a moment to aim. */
export function createBot(delayMs = 700, rand: () => number = Math.random): Player {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const bot: Player = {
    id: `bot-${randomBytes(4).toString("hex")}`,
    token: `bot-${randomBytes(16).toString("hex")}`,
    name: "Bilgisayar",
    bot: true,
    room: null,
    send: (msg) => {
      if (msg.type !== "room:state") return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const room = bot.room;
        if (room) act(room, bot, room.viewFor(bot), rand);
      }, delayMs);
    },
  };
  return bot;
}

function act(room: Room, bot: Player, v: RoomView, rand: () => number): void {
  if (v.phase === "placing" && !v.you.ready) {
    room.placeFleet(bot, randomFleet(rand));
  } else if (v.phase === "finished" && v.opponent?.wantsRematch && !v.you.wantsRematch) {
    room.requestRematch(bot);
  } else if (v.phase === "playing" && v.turn === "you") {
    const a = chooseAction(v, rand);
    const err =
      a.kind === "radar" ? room.radar(bot, a.x, a.y) : a.kind === "torpedo" ? room.torpedo(bot, a.x, a.y) : room.fire(bot, a.x, a.y);
    if (err) {
      // Never stall the game: fall back to the first untouched cell.
      const shot = new Set(v.myShots.map((s) => key(s.x, s.y)));
      const [x, y] = fallback(shot)[0];
      room.fire(bot, x, y);
    }
  }
}
