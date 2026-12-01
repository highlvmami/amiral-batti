import { randomBytes } from "node:crypto";
import type { BotLevel, RoomView } from "../shared/protocol.js";
import { BOARD_SIZE, FLEET, randomFleet, shipCells, torpedoArea, radarArea, type Cell } from "../shared/rules.js";
import type { Player, Room } from "./room.js";

export type BotAction =
  | { kind: "fire"; x: number; y: number }
  | { kind: "radar"; x: number; y: number }
  | { kind: "torpedo"; x: number; y: number };

const key = (x: number, y: number) => `${x},${y}`;
const inBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < BOARD_SIZE && y < BOARD_SIZE;

export const BOT_NAMES: Record<BotLevel, string> = {
  kolay: "Bilgisayar (Kolay)",
  orta: "Bilgisayar (Orta)",
  zor: "Bilgisayar (Zor)",
};

/**
 * Picks the computer's next move for the given difficulty.
 * - kolay: random shots, follows a hit only half of the time, never uses radar or torpedo.
 * - orta: the hunt/target strategy below.
 * - zor: like orta, but every shot goes to the cell where the remaining ships most likely are
 *   (counts every placement that still fits what it knows).
 */
export function chooseMove(v: RoomView, level: BotLevel, rand: () => number = Math.random): BotAction {
  if (level === "kolay") return easyAction(v, rand);
  if (level === "zor") return hardAction(v, rand);
  return chooseAction(v, rand);
}

interface Knowledge {
  shot: Set<string>;
  misses: Set<string>;
  sunk: Set<string>;
  openHits: Cell[];
  found: Set<string>;
  knownEmpty: Set<string>;
  free: (x: number, y: number) => boolean;
}

function knowledge(v: RoomView): Knowledge {
  const shot = new Set(v.myShots.map((s) => key(s.x, s.y)));
  const misses = new Set(v.myShots.filter((s) => s.outcome === "miss").map((s) => key(s.x, s.y)));
  const sunk = new Set(v.enemySunk.flatMap((p) => shipCells(p).map(([x, y]) => key(x, y))));
  const openHits: Cell[] = v.myShots
    .filter((s) => s.outcome !== "miss" && !sunk.has(key(s.x, s.y)))
    .map((s) => [s.x, s.y]);
  const found = new Set<string>();
  const knownEmpty = new Set<string>();
  for (const scan of v.myScans) {
    const ships = new Set(scan.found.map(([x, y]) => key(x, y)));
    for (const [x, y] of scan.area) (ships.has(key(x, y)) ? found : knownEmpty).add(key(x, y));
  }
  const free = (x: number, y: number) => inBoard(x, y) && !shot.has(key(x, y)) && !knownEmpty.has(key(x, y));
  return { shot, misses, sunk, openHits, found, knownEmpty, free };
}

function easyAction(v: RoomView, rand: () => number): BotAction {
  const k = knowledge(v);
  if (k.openHits.length && rand() < 0.5) {
    const [hx, hy] = k.openHits[Math.floor(rand() * k.openHits.length)];
    const near = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Cell[])
      .map(([dx, dy]) => [hx + dx, hy + dy] as Cell)
      .filter(([x, y]) => inBoard(x, y) && !k.shot.has(key(x, y)));
    if (near.length) {
      const [x, y] = near[Math.floor(rand() * near.length)];
      return { kind: "fire", x, y };
    }
  }
  const [x, y] = pickFrom(fallback(k.shot), rand);
  return { kind: "fire", x, y };
}

/** How many still-possible ship placements cover each cell. With open hits, only placements through a hit count. */
export function heatMap(v: RoomView): number[][] {
  const k = knowledge(v);
  const sunkTypes = new Set(v.enemySunk.map((p) => p.type));
  const remaining = FLEET.filter((s) => !sunkTypes.has(s.type));
  const heat = Array.from({ length: BOARD_SIZE }, () => Array<number>(BOARD_SIZE).fill(0));
  const hitKeys = new Set(k.openHits.map(([x, y]) => key(x, y)));
  for (const ship of remaining) {
    for (const dir of ["h", "v"] as const) {
      for (let y = 0; y < BOARD_SIZE; y++) {
        for (let x = 0; x < BOARD_SIZE; x++) {
          const cells = shipCells({ type: ship.type, x, y, dir });
          if (!cells.every(([cx, cy]) => inBoard(cx, cy))) continue;
          const keys = cells.map(([cx, cy]) => key(cx, cy));
          if (keys.some((c) => k.misses.has(c) || k.sunk.has(c) || k.knownEmpty.has(c))) continue;
          const throughHits = keys.filter((c) => hitKeys.has(c)).length;
          if (hitKeys.size && !throughHits) continue;
          const foundBonus = keys.filter((c) => k.found.has(c)).length;
          const weight = 1 + throughHits * 10 + foundBonus * 5;
          for (const [cx, cy] of cells) if (!k.shot.has(key(cx, cy))) heat[cy][cx] += weight;
        }
      }
    }
  }
  return heat;
}

function hardAction(v: RoomView, rand: () => number): BotAction {
  const k = knowledge(v);
  const weapons = v.you.weapons;
  const heat = heatMap(v);
  if (k.openHits.length === 1 && weapons.torpedo > 0) {
    const [hx, hy] = k.openHits[0];
    const fresh = torpedoArea(hx, hy).filter(([x, y]) => k.free(x, y)).length;
    if (fresh >= 6) return { kind: "torpedo", x: hx, y: hy };
  }
  const unshotFound = [...k.found].filter((c) => !k.shot.has(c));
  if (!k.openHits.length && !unshotFound.length && weapons.radar > 0 && v.myShots.length >= 1) {
    let best: Cell = [0, 0];
    let bestScore = -1;
    for (let y = 0; y <= BOARD_SIZE - 4; y++) {
      for (let x = 0; x <= BOARD_SIZE - 4; x++) {
        const score = radarArea(x, y).reduce((sum, [cx, cy]) => sum + (k.free(cx, cy) ? heat[cy][cx] : 0), 0);
        if (score > bestScore) {
          bestScore = score;
          best = [x, y];
        }
      }
    }
    return { kind: "radar", x: best[0], y: best[1] };
  }
  let top = -1;
  let cells: Cell[] = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (k.shot.has(key(x, y))) continue;
      if (heat[y][x] > top) {
        top = heat[y][x];
        cells = [[x, y]];
      } else if (heat[y][x] === top) cells.push([x, y]);
    }
  }
  const [x, y] = cells.length ? pickFrom(cells, rand) : pickFrom(fallback(k.shot), rand);
  return { kind: "fire", x, y };
}

function pickFrom<T>(list: T[], rand: () => number): T {
  return list[Math.floor(rand() * list.length)];
}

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
export function createBot(delayMs = 700, rand: () => number = Math.random, level: BotLevel = "orta"): Player {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const bot: Player = {
    id: `bot-${randomBytes(4).toString("hex")}`,
    token: `bot-${randomBytes(16).toString("hex")}`,
    name: BOT_NAMES[level],
    bot: true,
    room: null,
    send: (msg) => {
      if (msg.type !== "room:state") return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const room = bot.room;
        if (room) act(room, bot, room.viewFor(bot), rand, level);
      }, delayMs);
    },
  };
  return bot;
}

function act(room: Room, bot: Player, v: RoomView, rand: () => number, level: BotLevel): void {
  if (v.phase === "placing" && !v.you.ready) {
    room.placeFleet(bot, randomFleet(rand));
  } else if (v.phase === "finished" && v.opponent?.wantsRematch && !v.you.wantsRematch) {
    room.requestRematch(bot);
  } else if (v.phase === "playing" && v.turn === "you") {
    const a = chooseMove(v, level, rand);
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
