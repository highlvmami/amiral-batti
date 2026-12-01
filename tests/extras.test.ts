import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomView, ServerMessage } from "../shared/protocol.js";
import { randomFleet, type Placement } from "../shared/rules.js";
import { Room, type Player } from "../server/room.js";
import { chooseMove, createBot, heatMap } from "../server/bot.js";
import { parseBeacon } from "../server/discovery.js";

const fleet: Placement[] = [
  { type: "carrier", x: 0, y: 0, dir: "h" },
  { type: "battleship", x: 0, y: 2, dir: "h" },
  { type: "submarine", x: 0, y: 4, dir: "h" },
  { type: "patrol", x: 0, y: 6, dir: "h" },
];

function player(name: string): Player {
  const inbox: ServerMessage[] = [];
  return { id: name, token: name, name, send: (m) => inbox.push(m), room: null };
}

function playing(turnMs = 30_000) {
  const room = new Room("ABCDEF", () => {}, 1000, turnMs);
  const a = player("Ali");
  const b = player("Ayşe");
  room.join(a);
  room.join(b);
  room.placeFleet(a, fleet);
  room.placeFleet(b, fleet);
  return { room, a, b };
}

afterEach(() => vi.useRealTimers());

describe("Hamle süresi", () => {
  it("süre dolunca sıra rakibe geçer", () => {
    vi.useFakeTimers();
    const { room, a } = playing(30_000);
    expect(room.viewFor(a).turn).toBe("you");
    expect(room.viewFor(a).turnMsLeft).toBe(30_000);
    vi.advanceTimersByTime(30_001);
    expect(room.viewFor(a).turn).toBe("opponent");
    expect(room.viewFor(a).chat.at(-1)?.text).toContain("süresini doldurdu");
  });

  it("hamle yapılınca süre rakip için baştan başlar", () => {
    vi.useFakeTimers();
    const { room, a, b } = playing(30_000);
    vi.advanceTimersByTime(20_000);
    room.fire(a, 9, 9);
    expect(room.viewFor(b).turnMsLeft).toBe(30_000);
    vi.advanceTimersByTime(20_000);
    expect(room.viewFor(b).turn).toBe("you");
  });

  it("maç bitince süre durur", () => {
    const { room, a } = playing();
    room.leave(a);
    expect(room.viewFor(room["seats"][0].player).turnMsLeft).toBeNull();
  });
});

describe("Zorluk seviyeleri", () => {
  const base = (): RoomView => {
    const { room, a } = playing();
    return room.viewFor(a);
  };

  it("kolay bilgisayar radar ve torpido kullanmaz", () => {
    const v = { ...base(), myShots: [{ x: 9, y: 9, outcome: "miss" as const }, { x: 8, y: 8, outcome: "miss" as const }] };
    for (let i = 0; i < 20; i++) expect(chooseMove(v, "kolay").kind).toBe("fire");
  });

  it("zor bilgisayar isabetten sonra geminin devamına ateş eder", () => {
    const v: RoomView = {
      ...base(),
      you: { ...base().you, weapons: { radar: 0, torpedo: 0 } },
      myShots: [
        { x: 4, y: 4, outcome: "hit" },
        { x: 5, y: 4, outcome: "hit" },
      ],
    };
    const a = chooseMove(v, "zor", () => 0);
    expect(a.kind).toBe("fire");
    expect(a.y).toBe(4);
    expect([3, 6]).toContain(a.x);
  });

  it("ısı haritası karavana kareleri dışlar", () => {
    const v = { ...base(), myShots: [{ x: 0, y: 0, outcome: "miss" as const }] };
    const heat = heatMap(v);
    expect(heat[0][0]).toBe(0);
    expect(heat[5][5]).toBeGreaterThan(heat[0][1]);
  });

  it("zor bilgisayar, orta bilgisayardan daha az atışta kazanır (40 rastgele filo)", () => {
    const shotsToWin = (level: "orta" | "zor", seed: number) => {
      let s = seed;
      const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const room = new Room("X", () => {}, 1000);
      const human = player("Ali");
      room.join(human);
      const bot = createBot(0, rand, level);
      room.join(bot);
      room.placeFleet(human, randomFleet(rand));
      return { room, human, bot };
    };
    // Synchronous play: drive the bot's choices directly.
    const play = (level: "orta" | "zor", seed: number) => {
      const { room, human, bot } = shotsToWin(level, seed);
      // Bot fleet gets placed by its own timer; place it directly instead.
      room.placeFleet(bot, fleet);
      let s = seed;
      const rand = () => ((s = (s * 48271) % 2147483647) / 2147483647);
      let turns = 0;
      const taken = new Set(fleet.flatMap((p) => (p.type === "carrier" ? [0, 1, 2, 3, 4] : p.type === "battleship" ? [0, 1, 2, 3] : p.type === "submarine" ? [0, 1, 2] : [0, 1]).map((x) => `${x},${p.y}`)));
      const humanCells: [number, number][] = [];
      for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (!taken.has(`${x},${y}`)) humanCells.push([x, y]);
      while (room.phase === "playing" && turns < 200) {
        const v = room.viewFor(bot);
        if (v.turn === "you") {
          const m = chooseMove(v, level, rand);
          const err =
            m.kind === "radar" ? room.radar(bot, m.x, m.y) : m.kind === "torpedo" ? room.torpedo(bot, m.x, m.y) : room.fire(bot, m.x, m.y);
          expect(err).toBeNull();
          turns++;
        } else {
          const next = humanCells.shift();
          if (!next) break;
          expect(room.fire(human, next[0], next[1])).toBeNull();
        }
      }
      return turns;
    };
    let orta = 0;
    let zor = 0;
    for (let i = 1; i <= 40; i++) {
      orta += play("orta", i * 7919);
      zor += play("zor", i * 7919);
    }
    expect(zor).toBeLessThan(orta);
  });
});

describe("Ağda oyun bulma", () => {
  it("geçerli duyuruyu okur, yabancı paketleri yok sayar", () => {
    expect(parseBeacon(JSON.stringify({ app: "amiral-batti", id: "x", port: 3000, host: "PC", online: 2 }))).toMatchObject({ port: 3000, host: "PC", online: 2 });
    expect(parseBeacon("merhaba")).toBeNull();
    expect(parseBeacon(JSON.stringify({ app: "baska", id: "x", port: 1 }))).toBeNull();
  });
});
